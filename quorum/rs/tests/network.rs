//! Six sticks, one mailbox server on localhost, the whole flow over TCP.

use std::net::TcpListener;
use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use quorum::net::{Endpoint, Event, Node};
use quorum::server::{serve, Store};
use quorum::setup::{group_id, join, make_card, propose, sign};
use quorum::vault::{Kdf, Vault, VaultState};

const PW: &str = "correct horse battery";

struct World {
    _dir: tempfile::TempDir,
    sticks: Vec<PathBuf>,
    nodes: Vec<Node>,
    store: Arc<Mutex<Store>>,
    group: String,
}

fn open(p: &std::path::Path) -> Vault {
    Vault::open(p, PW, None, Kdf::FAST).unwrap().0
}

impl World {
    fn new(n: usize, threshold: usize) -> World {
        let l = TcpListener::bind("127.0.0.1:0").unwrap();
        let addr = l.local_addr().unwrap().to_string();
        let store = Arc::new(Mutex::new(Store::default()));
        let st = store.clone();
        std::thread::spawn(move || serve(l, st));

        let dir = tempfile::tempdir().unwrap();
        let sticks: Vec<PathBuf> = (0..n).map(|i| dir.path().join(((b'A' + i as u8) as char).to_string())).collect();
        for (i, p) in sticks.iter().enumerate() {
            Vault::create(p, PW, None, Kdf::FAST, VaultState::new(&((b'A' + i as u8) as char).to_string())).unwrap();
        }
        let group = group_id("net");
        let cards: Vec<_> = sticks.iter().map(|p| make_card(&mut open(p), &group).unwrap()).collect();
        let mut r = propose(&cards, threshold, None).unwrap();
        for p in &sticks {
            sign(&mut open(p), &mut r).unwrap();
        }
        for p in &sticks {
            join(&mut open(p), &r).unwrap();
        }
        let nodes = (0..n)
            .map(|_| {
                let mut nd = Node::new(Endpoint::Direct(addr.clone()));
                nd.skip_warmup();
                nd
            })
            .collect();
        World { _dir: dir, sticks, nodes, store, group }
    }

    fn heartbeats(&mut self, who: &[usize]) {
        for &i in who {
            self.nodes[i].heartbeat(&open(&self.sticks[i])).unwrap();
        }
    }

    fn sync(&mut self, who: &[usize]) -> Vec<(usize, Event)> {
        let mut out = vec![];
        for _ in 0..3 {
            for &i in who {
                let mut v = open(&self.sticks[i]);
                for e in self.nodes[i].sync(&mut v).unwrap() {
                    out.push((i, e));
                }
            }
        }
        out
    }
}

#[test]
fn message_over_the_wire() {
    let mut w = World::new(7, 5);
    let all: Vec<usize> = (0..7).collect();
    w.heartbeats(&all);
    w.sync(&all);
    let g = w.group.clone();
    let a = open(&w.sticks[0]);
    assert_eq!(w.nodes[0].online(&a, &g).len(), 7);
    w.nodes[0].send(&a, &g, "B", "meet at the north gate").unwrap();
    let events = w.sync(&all);
    assert!(events.iter().any(|(i, e)| *i == 1
        && *e == Event::Message { group: g.clone(), from: "A".into(), text: "meet at the north gate".into() }));
    assert_eq!(events.iter().filter(|(_, e)| matches!(e, Event::Relayed { .. })).count(), 5);
    assert_eq!(open(&w.sticks[1]).group(&g).unwrap().inbox.len(), 1);
    // nobody else got it
    for i in [0, 2, 3, 4, 5, 6] {
        assert!(open(&w.sticks[i]).group(&g).unwrap().inbox.is_empty());
    }
}

#[test]
fn too_few_online_freezes_the_group() {
    let mut w = World::new(7, 5);
    w.heartbeats(&[0, 1, 2, 3]); // only four members are here
    let events = w.sync(&[0, 1, 2, 3]);
    assert!(events.iter().any(|(i, e)| *i == 0 && matches!(e, Event::Frozen { .. })));
    let g = w.group.clone();
    assert!(open(&w.sticks[0]).group(&g).unwrap().state.frozen);
    let a = open(&w.sticks[0]);
    assert!(w.nodes[0].send(&a, &g, "B", "x").is_err());
}

#[test]
fn kill_order_over_the_wire() {
    let mut w = World::new(6, 4);
    let g = w.group.clone();
    let mut c = open(&w.sticks[2]);
    let roster = c.group(&g).unwrap().state.roster.clone().unwrap();
    let order = c.kill_group(&g, None).unwrap();
    w.nodes[2].broadcast_kill(&order, &roster, "C").unwrap();
    let events = w.sync(&[0, 1, 3, 4, 5]);
    assert_eq!(events.iter().filter(|(_, e)| matches!(e, Event::Killed { .. })).count(), 5);
    for (i, stick) in w.sticks.iter().enumerate().take(6) {
        let v = open(stick);
        assert!(v.is_dead(&g), "stick {i} still has the group");
        assert!(!v.state.groups.contains_key(&g));
    }
}

#[test]
fn the_server_sees_only_uniform_frames() {
    let mut w = World::new(7, 5);
    let all: Vec<usize> = (0..7).collect();
    w.heartbeats(&all);
    w.sync(&all);
    let g = w.group.clone();
    let a = open(&w.sticks[0]);
    w.nodes[0].send(&a, &g, "B", "short").unwrap();
    w.nodes[0].send(&a, &g, "C", &"a much longer message ".repeat(60)).unwrap();
    // the longest message allowed still fits a frame
    w.nodes[0].send(&a, &g, "D", &"x".repeat(quorum::net::MAX_TEXT)).unwrap();
    assert!(w.store.lock().unwrap().frames_in > 40);
    // every stored payload has the same length, whatever was inside
    assert!(w.store.lock().unwrap().all_same_size());
}

#[test]
fn plain_addresses_are_refused_without_the_lan_switch() {
    std::env::remove_var("QUORUM_ALLOW_DIRECT");
    assert!(Endpoint::parse("192.0.2.10:7000", None).is_err());
    assert!(matches!(Endpoint::parse("abcdefghijklmnopqrstuvwxyz234567abcdefghijklmnopqrstuvwx.onion:7000", None), Ok(Endpoint::Tor { .. })));
}

#[test]
fn a_replayed_message_is_not_shown_twice() {
    let mut w = World::new(7, 5);
    let all: Vec<usize> = (0..7).collect();
    w.heartbeats(&all);
    w.sync(&all);
    let g = w.group.clone();
    let a = open(&w.sticks[0]);
    w.nodes[0].send(&a, &g, "B", "only once").unwrap();
    w.sync(&[2, 3, 4, 5, 6]); // relays forward to B
    let copies = w.store.lock().unwrap().copy_all();
    let first = w.sync(&[1]);
    w.store.lock().unwrap().replay(copies);
    let second = w.sync(&[1]);
    let count = |ev: &[(usize, Event)]| ev.iter().filter(|(_, e)| matches!(e, Event::Message { .. })).count();
    assert_eq!((count(&first), count(&second)), (1, 0));
    assert_eq!(open(&w.sticks[1]).group(&g).unwrap().inbox.len(), 1);
}

fn messages(ev: &[(usize, Event)], who: usize) -> Vec<String> {
    ev.iter()
        .filter_map(|(i, e)| match e {
            Event::Message { text, .. } if *i == who => Some(text.clone()),
            _ => None,
        })
        .collect()
}

#[test]
fn rotated_keys_close_old_recordings() {
    let mut w = World::new(6, 4);
    let all: Vec<usize> = (0..6).collect();
    w.heartbeats(&all);
    w.sync(&all); // everyone makes rotating key 1
    w.heartbeats(&all); // and announces it
    w.sync(&all);
    let g = w.group.clone();
    assert_eq!(open(&w.sticks[1]).group(&g).unwrap().ring.seq, 1);
    let b_key = open(&w.sticks[1]).group(&g).unwrap().token();
    assert_eq!(open(&w.sticks[0]).group(&g).unwrap().ring.peers["B"].0, 1);

    let a = open(&w.sticks[0]);
    w.nodes[0].send(&a, &g, "B", "before the rotation").unwrap();
    w.sync(&[2, 3, 4, 5]);
    // what someone recording B's mailbox would hold
    let recording = w.store.lock().unwrap().copy_all();
    assert!(!recording.is_empty());
    assert!(recording.iter().all(|(_, f)| quorum::wire::unpack(&b_key, f).is_ok()));
    assert_eq!(messages(&w.sync(&[1]), 1), vec!["before the rotation".to_string()]);

    // B rotates with no grace: key 1 and the roster key are destroyed
    w.nodes[1].rotate_every = 0;
    w.nodes[1].key_grace = 0;
    w.sync(&[1]);
    let b = open(&w.sticks[1]);
    assert!(b.group(&g).unwrap().ring.roster_gone);
    let now_key = b.group(&g).unwrap().token();
    // the stick, seized now, opens none of the recorded frames
    assert!(recording.iter().all(|(_, f)| quorum::wire::unpack(&now_key, f).is_err()));
    w.store.lock().unwrap().replay(recording);
    let ev = w.sync(&[1]);
    assert!(messages(&ev, 1).is_empty());
    assert!(ev.iter().any(|(_, e)| matches!(e, Event::Rejected(s) if s.contains("no longer has"))));
}

#[test]
fn a_message_sealed_to_the_previous_key_still_arrives() {
    let mut w = World::new(6, 4);
    let all: Vec<usize> = (0..6).collect();
    w.heartbeats(&all);
    w.sync(&all);
    w.heartbeats(&all);
    w.sync(&all);
    let g = w.group.clone();
    // B moves on to newer keys; nobody has heard about them yet
    w.nodes[1].rotate_every = 0;
    w.sync(&[1]);
    w.nodes[1].rotate_every = quorum::net::ROTATE_EVERY;
    assert!(open(&w.sticks[1]).group(&g).unwrap().ring.seq > 1);
    assert_eq!(open(&w.sticks[0]).group(&g).unwrap().ring.peers["B"].0, 1);

    let a = open(&w.sticks[0]);
    w.nodes[0].send(&a, &g, "B", "to the old key").unwrap();
    assert_eq!(messages(&w.sync(&all), 1), vec!["to the old key".to_string()]);

    // the next heartbeat tells the others about B's newest key
    w.heartbeats(&[1]);
    w.sync(&all);
    let seq = open(&w.sticks[1]).group(&g).unwrap().ring.seq;
    assert_eq!(open(&w.sticks[0]).group(&g).unwrap().ring.peers["B"].0, seq);
}
