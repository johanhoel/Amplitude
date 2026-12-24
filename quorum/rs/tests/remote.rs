//! Setting up a group over the mailbox server, and relay boxes, on localhost.

use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex};

use quorum::kill::KillOrder;
use quorum::net::{Endpoint, Event, Node};
use quorum::remote::{self, Invite, Status};
use quorum::roster::Role;
use quorum::server::{serve, Store};
use quorum::token::SoftToken;
use quorum::vault::{Kdf, Vault, VaultState};

const PW: &str = "correct horse battery";

fn open(p: &Path) -> Vault {
    Vault::open(p, PW, None, Kdf::FAST).unwrap().0
}

struct World {
    _dir: tempfile::TempDir,
    sticks: Vec<PathBuf>,
    ep: Endpoint,
    store: Arc<Mutex<Store>>,
}

/// Sticks A.. ; the names in `boxes` are relay boxes.
fn world(names: &[&str], boxes: &[&str]) -> World {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let addr = l.local_addr().unwrap().to_string();
    let store = Arc::new(Mutex::new(Store::default()));
    let st = store.clone();
    std::thread::spawn(move || serve(l, st));
    let dir = tempfile::tempdir().unwrap();
    let sticks: Vec<PathBuf> = names.iter().map(|n| dir.path().join(n)).collect();
    for (p, n) in sticks.iter().zip(names) {
        let mut s = VaultState::new(n);
        if boxes.contains(n) {
            s.role = Role::Relay;
        }
        s.settings.insert("drop".into(), addr.clone());
        Vault::create(p, PW, None, Kdf::FAST, s).unwrap();
    }
    World { _dir: dir, sticks, ep: Endpoint::Direct(addr), store }
}

/// The whole remote setup. Returns the group id.
fn remote_setup(w: &World, threshold: usize) -> String {
    let n = w.sticks.len();
    let inv = remote::host(&mut open(&w.sticks[0]), "drop", "Board", n, threshold).unwrap();
    let line = inv.line();
    for p in &w.sticks[1..] {
        remote::accept(&mut open(p), &w.ep, &line).unwrap();
    }
    let g = inv.group.clone();
    let mut host = open(&w.sticks[0]);
    let Status::Review(r) = remote::step(&mut host, &w.ep, &g).unwrap() else { panic!("host should have every card") };
    assert_eq!(r.members.len(), n);
    remote::approve(&mut host, &w.ep, &g).unwrap();
    drop(host);
    for p in &w.sticks[1..] {
        let mut v = open(p);
        let Status::Review(rm) = remote::step(&mut v, &w.ep, &g).unwrap() else { panic!("member should have the roster") };
        assert_eq!(rm.fingerprint(), r.fingerprint(), "everyone sees the same fingerprint");
        remote::approve(&mut v, &w.ep, &g).unwrap();
    }
    assert!(matches!(remote::step(&mut open(&w.sticks[0]), &w.ep, &g).unwrap(), Status::Done(_)));
    for p in &w.sticks[1..] {
        assert!(matches!(remote::step(&mut open(p), &w.ep, &g).unwrap(), Status::Done(_)));
    }
    g
}

fn online_node(w: &World, i: usize) -> Node {
    let mut n = Node::new(w.ep.clone());
    n.skip_warmup();
    n.heartbeat(&open(&w.sticks[i])).unwrap();
    n
}

#[test]
fn invite_line_roundtrip() {
    let inv = Invite::new("abcdefghijklmnop.onion:7000", "board-1234abcd");
    let line = inv.line();
    let code = line.split_whitespace().nth(2).unwrap();
    assert_eq!(code.len(), 8 * 4 + 7);
    assert!(!code.contains(['0', 'O', '1', 'I']));
    assert_eq!(Invite::parse(&line).unwrap().line(), line);
    let typed = format!("abcdefghijklmnop.onion:7000 board-1234abcd {}", code.to_lowercase());
    assert_eq!(Invite::parse(&typed).unwrap().line(), line, "lower case is fine when typed");
    assert!(Invite::parse("abc board-1 AAAA").is_err());
}

#[test]
fn seven_members_set_up_over_the_drop_and_talk() {
    let w = world(&["A", "B", "C", "D", "E", "F", "G"], &[]);
    let g = remote_setup(&w, 5);
    for p in &w.sticks {
        let v = open(p);
        assert_eq!(v.group(&g).unwrap().state.roster.as_ref().unwrap().epoch, 1);
        assert!(v.state.setups.is_empty());
    }
    let mut nodes: Vec<Node> = (0..7).map(|i| online_node(&w, i)).collect();
    for (i, n) in nodes.iter_mut().enumerate() {
        n.sync(&mut open(&w.sticks[i])).unwrap();
    }
    nodes[0].send(&open(&w.sticks[0]), &g, "B", "set up without meeting").unwrap();
    let mut got = vec![];
    for _ in 0..3 {
        for (i, n) in nodes.iter_mut().enumerate() {
            got.extend(n.sync(&mut open(&w.sticks[i])).unwrap());
        }
    }
    assert!(got.iter().any(|e| matches!(e, Event::Message { text, .. } if text == "set up without meeting")));
}

#[test]
fn the_server_cannot_read_or_add_to_a_setup() {
    let w = world(&["A", "B", "C"], &[]);
    let inv = remote::host(&mut open(&w.sticks[0]), "drop", "x", 3, 2).unwrap();
    // someone without the invite secret makes up their own and sends a card
    let fake = Invite::new("drop", &inv.group);
    let mut intruder = open(&w.sticks[2]);
    remote::accept(&mut intruder, &w.ep, &fake.line()).unwrap();
    // what the server holds is noise of one size
    assert!(w.store.lock().unwrap().all_same_size());
    let mut host = open(&w.sticks[0]);
    assert!(matches!(remote::step(&mut host, &w.ep, &inv.group).unwrap(), Status::Waiting { have: 1, want: 3, .. }));
}

#[test]
fn a_second_card_under_a_taken_name_is_ignored() {
    let w = world(&["A", "B", "C", "B2"], &[]);
    let inv = remote::host(&mut open(&w.sticks[0]), "drop", "x", 3, 2).unwrap();
    let line = inv.line();
    remote::accept(&mut open(&w.sticks[1]), &w.ep, &line).unwrap();
    // a thief with the line, using the name B again
    let mut thief = open(&w.sticks[3]);
    thief.state.member = "B".into();
    remote::accept(&mut thief, &w.ep, &line).unwrap();
    let mut host = open(&w.sticks[0]);
    assert!(matches!(remote::step(&mut host, &w.ep, &inv.group).unwrap(), Status::Waiting { have: 2, want: 3, .. }));
}

#[test]
fn relay_boxes_relay_but_cannot_receive_send_kill_or_rekey() {
    let w = world(&["A", "B", "C", "D", "E", "box1", "box2", "box3"], &["box1", "box2", "box3"]);
    let g = remote_setup(&w, 4);
    let r = open(&w.sticks[0]).group(&g).unwrap().state.roster.clone().unwrap();
    assert_eq!(r.members["box1"].role, Role::Relay);

    // C, D, E are away: A writes to B through the three boxes and one more relay
    let mut nodes: Vec<Option<Node>> = (0..8).map(|i| [0, 1, 2, 5, 6, 7].contains(&i).then(|| online_node(&w, i))).collect();
    for (i, n) in nodes.iter_mut().enumerate() {
        if let Some(n) = n {
            n.sync(&mut open(&w.sticks[i])).unwrap();
        }
    }
    let a = open(&w.sticks[0]);
    nodes[0].as_mut().unwrap().send(&a, &g, "B", "boxes kept us going").unwrap();
    assert!(nodes[0].as_mut().unwrap().send(&a, &g, "box1", "hi").is_err(), "a box cannot receive");
    let mut got = vec![];
    for _ in 0..3 {
        for (i, n) in nodes.iter_mut().enumerate() {
            if let Some(n) = n {
                got.extend(n.sync(&mut open(&w.sticks[i])).unwrap());
            }
        }
    }
    assert!(got.iter().any(|e| matches!(e, Event::Message { text, .. } if text == "boxes kept us going")));

    // a box cannot send or kill
    let b1 = open(&w.sticks[5]);
    assert!(nodes[5].as_mut().unwrap().send(&b1, &g, "B", "from a box").is_err());
    let keys = b1.group(&g).unwrap().keys.clone();
    assert!(KillOrder::new(&SoftToken::new(keys), "box1", &r).is_err());

    // boxes do not count towards a new epoch: A, B, C and box1 are four, but only three people,
    // so they cannot rekey a threshold-4 group
    let cards: Vec<_> = [0usize, 1, 2, 5].iter().map(|&i| quorum::setup::make_card(&mut open(&w.sticks[i]), &g).unwrap()).collect();
    let mut r2 = quorum::setup::propose(&cards, 2, Some(&r)).unwrap();
    for &i in &[0usize, 1, 2, 5] {
        quorum::setup::sign(&mut open(&w.sticks[i]), &mut r2).unwrap();
    }
    assert!(r2.verify(Some(&r)).is_err());

    // and there must be fewer boxes than the threshold
    let three_boxes: Vec<_> = [0usize, 1, 2, 5, 6, 7].iter().map(|&i| quorum::setup::make_card(&mut open(&w.sticks[i]), &g).unwrap()).collect();
    assert!(quorum::setup::propose(&three_boxes, 3, Some(&r)).is_err());
}

#[test]
fn a_frozen_group_gets_new_keys_without_meeting() {
    let w = world(&["A", "B", "C", "D", "E", "F", "G"], &[]);
    let g = remote_setup(&w, 5);
    for p in &w.sticks {
        let mut v = open(p);
        v.group_mut(&g).unwrap().state.frozen = true; // as after too few were online
        v.save().unwrap();
    }
    // six of seven take part (G is away), so the threshold drops to 4 to leave enough relays
    let inv = remote::rehost(&mut open(&w.sticks[0]), "drop", &g, 6, 4).unwrap();
    let line = inv.line();
    for p in &w.sticks[1..6] {
        remote::accept(&mut open(p), &w.ep, &line).unwrap();
    }
    let mut host = open(&w.sticks[0]);
    let Status::Review(r) = remote::step(&mut host, &w.ep, &g).unwrap() else { panic!() };
    assert_eq!(r.epoch, 2);
    remote::approve(&mut host, &w.ep, &g).unwrap();
    drop(host);
    for p in &w.sticks[1..6] {
        let mut v = open(p);
        assert!(matches!(remote::step(&mut v, &w.ep, &g).unwrap(), Status::Review(_)));
        remote::approve(&mut v, &w.ep, &g).unwrap();
    }
    assert!(matches!(remote::step(&mut open(&w.sticks[0]), &w.ep, &g).unwrap(), Status::Done(_)));
    for p in &w.sticks[1..6] {
        assert!(matches!(remote::step(&mut open(p), &w.ep, &g).unwrap(), Status::Done(_)));
    }
    for p in &w.sticks[..6] {
        let v = open(p);
        let st = &v.group(&g).unwrap().state;
        assert_eq!(st.roster.as_ref().unwrap().epoch, 2);
        assert!(!st.frozen, "the new epoch is not frozen");
    }
    let mut nodes: Vec<Node> = (0..6).map(|i| online_node(&w, i)).collect();
    for (i, n) in nodes.iter_mut().enumerate() {
        n.sync(&mut open(&w.sticks[i])).unwrap();
    }
    nodes[0].send(&open(&w.sticks[0]), &g, "B", "epoch two").unwrap();
    let mut got = vec![];
    for _ in 0..3 {
        for (i, n) in nodes.iter_mut().enumerate() {
            got.extend(n.sync(&mut open(&w.sticks[i])).unwrap());
        }
    }
    assert!(got.iter().any(|e| matches!(e, Event::Message { text, .. } if text == "epoch two")));
}
