//! The Python model's scenarios, on the Rust core. A tiny in-memory group:
//! ten soft tokens, a set of who is connected, and direct delivery.

use std::collections::{BTreeMap, BTreeSet};

use quorum::group::{form_group, rekey, GroupState};
use quorum::message::{relay, send, Collector, Outgoing};
use quorum::roster::Roster;
use quorum::token::{SoftToken, Token};
use quorum::Error;

const IDS: [&str; 10] = ["A", "B", "C", "D", "E", "F", "G", "H", "I", "J"];

struct Net {
    tokens: BTreeMap<String, SoftToken>,
    state: BTreeMap<String, GroupState>,
    history: Vec<Roster>,
}

impl Net {
    fn new() -> Net {
        let tokens: BTreeMap<String, SoftToken> = IDS.iter().map(|i| (i.to_string(), SoftToken::generate())).collect();
        let list: Vec<(&str, &dyn Token)> = tokens.iter().map(|(i, t)| (i.as_str(), t as &dyn Token)).collect();
        let r = form_group("test", 5, &list).unwrap();
        let state = IDS.iter().map(|i| (i.to_string(), GroupState { roster: Some(r.clone()), frozen: false })).collect();
        Net { tokens, state, history: vec![r] }
    }

    fn online(&self) -> BTreeSet<String> {
        self.tokens.iter().filter(|(_, t)| t.present()).map(|(i, _)| i.clone()).collect()
    }

    fn set(&mut self, ids: &str, on: bool) {
        for c in ids.chars() {
            self.tokens[&c.to_string()].set_connected(on);
        }
        self.heartbeat();
    }

    fn heartbeat(&mut self) {
        let online = self.online();
        let newest = self.history.last().unwrap().clone();
        for (id, st) in self.state.iter_mut() {
            if !online.contains(id) {
                continue;
            }
            if st.roster.as_ref().is_some_and(|r| r.epoch < newest.epoch) {
                let from = st.roster.as_ref().unwrap().epoch;
                let chain: Vec<Roster> = self.history.iter().filter(|r| r.epoch > from).cloned().collect();
                st.install(&chain).unwrap();
            }
            st.observe(&online);
        }
    }

    fn rekey(&mut self) -> Result<Roster, Error> {
        let old = self.history.last().unwrap().clone();
        let mut list: Vec<(&str, &mut dyn Token)> =
            self.tokens.iter_mut().map(|(i, t)| (i.as_str(), t as &mut dyn Token)).collect();
        let r = rekey(&old, &mut list)?;
        self.history.push(r.clone());
        let online = self.online();
        for (id, st) in self.state.iter_mut() {
            if online.contains(id) {
                st.install(std::slice::from_ref(&r)).unwrap();
            }
        }
        Ok(r)
    }

    fn send(&self, a: &str, b: &str, text: &str) -> Result<Outgoing, Error> {
        let st = &self.state[a];
        let r = st.check_can_send(a)?;
        send(&self.tokens[a], a, r, b, &self.online(), text.as_bytes())
    }

    /// Relays forward what they can; B collects. Returns the opened text, if any.
    fn deliver(&self, out: &Outgoing, b: &str) -> Option<String> {
        let tb = &self.tokens[b];
        let sb = &self.state[b];
        let rb = sb.roster.as_ref()?;
        let mut c = Collector::default();
        for s in &out.shares {
            let tr = &self.tokens[&s.relay];
            let sr = &self.state[&s.relay];
            if !tr.present() {
                continue;
            }
            if let Ok(f) = relay(tr, &s.relay, sr.roster.as_ref()?, sr.frozen, s) {
                let _ = c.add_share(tb, b, rb, sb.frozen, &f);
            }
        }
        for ch in &out.chunks {
            if self.tokens[&ch.relay].present() {
                c.add_chunk(ch.index, ch.data.clone());
            }
        }
        c.try_open(tb).ok().flatten().map(|t| String::from_utf8(t.to_vec()).unwrap())
    }
}

#[test]
fn a_to_b() {
    let n = Net::new();
    let out = n.send("A", "B", "hello").unwrap();
    assert_eq!(out.shares.len(), 8);
    assert_eq!(n.deliver(&out, "B").as_deref(), Some("hello"));
}

#[test]
fn nobody_else_opens_it() {
    let n = Net::new();
    let out = n.send("A", "B", "for B").unwrap();
    assert_eq!(n.deliver(&out, "C"), None);
}

#[test]
fn seven_of_ten_still_sends() {
    let mut n = Net::new();
    n.set("HIJ", false);
    let out = n.send("A", "B", "seven").unwrap();
    assert_eq!(n.deliver(&out, "B").as_deref(), Some("seven"));
}

#[test]
fn relays_pulled_in_flight() {
    let n = Net::new();
    let out = n.send("A", "B", "in flight").unwrap();
    for id in ["C", "D", "E"] {
        n.tokens[id].set_connected(false);
    }
    assert_eq!(n.deliver(&out, "B").as_deref(), Some("in flight"));
}

#[test]
fn four_relays_gone_is_not_enough() {
    let n = Net::new();
    let out = n.send("A", "B", "x").unwrap();
    for id in ["C", "D", "E", "F"] {
        n.tokens[id].set_connected(false);
    }
    assert_eq!(n.deliver(&out, "B"), None);
}

#[test]
fn below_threshold_freezes_and_stays_frozen() {
    let mut n = Net::new();
    n.set("EFGHIJ", false);
    assert!(matches!(n.send("A", "B", "x"), Err(Error::QuorumLost(_))));
    n.set("EFGHIJ", true);
    assert!(matches!(n.send("A", "B", "x"), Err(Error::QuorumLost(_))));
    n.rekey().unwrap();
    let out = n.send("A", "B", "after rekey").unwrap();
    assert_eq!(n.deliver(&out, "B").as_deref(), Some("after rekey"));
}

#[test]
fn rekey_needs_threshold() {
    let mut n = Net::new();
    n.set("EFGHIJ", false);
    assert!(matches!(n.rekey(), Err(Error::QuorumLost(_))));
}

#[test]
fn rekey_changes_every_key_and_old_messages_die() {
    let mut n = Net::new();
    let before: Vec<_> = IDS.iter().map(|i| n.tokens[*i].enc_public().unwrap()).collect();
    let old = n.send("A", "B", "old").unwrap();
    n.rekey().unwrap();
    for (i, id) in IDS.iter().enumerate() {
        assert_ne!(n.tokens[*id].enc_public().unwrap(), before[i]);
    }
    assert_eq!(n.deliver(&old, "B"), None);
}

#[test]
fn left_out_member_rejoins() {
    let mut n = Net::new();
    n.set("HIJ", false);
    n.rekey().unwrap();
    n.set("HIJ", true);
    assert_eq!(n.state["H"].roster.as_ref().unwrap().epoch, 2);
    assert!(matches!(n.send("H", "B", "x"), Err(Error::Send(_))));
    n.rekey().unwrap();
    let out = n.send("H", "B", "back").unwrap();
    assert_eq!(n.deliver(&out, "B").as_deref(), Some("back"));
}

#[test]
fn five_relays_together_cannot_read() {
    use quorum::message::Header;
    let n = Net::new();
    let out = n.send("A", "B", "only B").unwrap();
    let h: Header = serde_json::from_slice(&out.shares[0].header).unwrap();
    // five relays open their shares and rebuild the secret
    let mut pool = vec![];
    for s in out.shares.iter().take(5) {
        let blob = quorum::crypto::unseal(&n.tokens[&s.relay], &s.blob, &s.header, b"quorum/share/v2").unwrap();
        pool.push((blob[0], blob[1..].to_vec()));
    }
    let secret = quorum::shamir::combine(&pool).unwrap();
    assert_eq!(secret.len(), 32);
    // ...but they lack the half that needs B's token, so pooling every share and
    // chunk still opens nothing at any relay.
    let _ = h;
    for s in out.shares.iter().take(5) {
        let mut c = Collector::default();
        for o in &out.shares {
            if let Ok(f) = relay(&n.tokens[&o.relay], &o.relay, n.state[&o.relay].roster.as_ref().unwrap(), false, o) {
                let _ = c.add_share(&n.tokens[&s.relay], &s.relay, n.state[&s.relay].roster.as_ref().unwrap(), false, &f);
            }
        }
        for ch in &out.chunks {
            c.add_chunk(ch.index, ch.data.clone());
        }
        assert!(c.try_open(&n.tokens[&s.relay]).unwrap().is_none());
    }
}

#[test]
fn tampered_chunk_is_ignored_and_a_good_copy_wins() {
    let n = Net::new();
    let out = n.send("A", "B", "integrity").unwrap();
    let tb = &n.tokens["B"];
    let rb = n.state["B"].roster.as_ref().unwrap();
    let mut c = Collector::default();
    for s in &out.shares {
        let f = relay(&n.tokens[&s.relay], &s.relay, n.state[&s.relay].roster.as_ref().unwrap(), false, s).unwrap();
        c.add_share(tb, "B", rb, false, &f).unwrap();
    }
    for ch in &out.chunks {
        let mut bad = ch.data.clone();
        bad[0] ^= 1;
        c.add_chunk(ch.index, bad); // forged copy first
        c.add_chunk(ch.index, ch.data.clone());
    }
    assert_eq!(c.try_open(tb).unwrap().unwrap().as_slice(), b"integrity");
}

#[test]
fn forged_roster_rejected() {
    let n = Net::new();
    let old = n.history[0].clone();
    let four: Vec<_> = ["A", "B", "C", "D"].iter().map(|i| old.members[*i].clone()).collect();
    let mut bad = Roster::new("test", 2, 2, four);
    let body = bad.body();
    for i in ["A", "B", "C", "D"] {
        bad.add_signature(i, &n.tokens[i].sign(&body).unwrap());
    }
    assert!(bad.verify(Some(&old)).is_err());
}

#[test]
fn unsigned_member_rejected() {
    let n = Net::new();
    let mut r = n.history[0].clone();
    r.signatures.remove("J");
    assert!(r.verify(None).is_err());
}

#[test]
fn pulled_token_cannot_sign_or_open() {
    let t = SoftToken::generate();
    t.set_connected(false);
    assert!(t.sign(b"x").is_err());
    assert!(t.enc_public().is_err());
}

/// A relay that opens its share honestly, then forwards a doctored one.
fn lying_forward(n: &Net, s: &quorum::message::ShareOut, b: &str, doctor: impl Fn(&mut Vec<u8>)) -> quorum::message::Forwarded {
    let tr = &n.tokens[&s.relay];
    let r = n.state[&s.relay].roster.as_ref().unwrap();
    let mut share = quorum::crypto::unseal(tr, &s.blob, &s.header, b"quorum/share/v2").unwrap().to_vec();
    doctor(&mut share);
    let aad = [s.header.as_slice(), s.relay.as_bytes()].concat();
    let blob = quorum::crypto::seal(&r.members[b].enc_pub, &share, &aad, b"quorum/fwd/v2").unwrap();
    let relay_sig = tr.sign(&[aad.as_slice(), &blob].concat()).unwrap();
    quorum::message::Forwarded { relay: s.relay.clone(), header: s.header.clone(), sig: s.sig.clone(), blob, relay_sig }
}

#[test]
fn lying_relays_cannot_block_a_message() {
    let n = Net::new();
    let out = n.send("A", "B", "still arrives").unwrap();
    let (tb, rb) = (&n.tokens["B"], n.state["B"].roster.as_ref().unwrap());
    let mut c = Collector::default();
    for (i, s) in out.shares.iter().enumerate() {
        let f = match i {
            0 => lying_forward(&n, s, "B", |sh| sh[0] = 0),        // x = 0 used to abort every attempt
            1 => lying_forward(&n, s, "B", |sh| sh[0] = 3),        // a duplicate x
            2 => lying_forward(&n, s, "B", |sh| sh[1] ^= 0xff),    // a wrong y: caught by trying subsets
            _ => relay(&n.tokens[&s.relay], &s.relay, n.state[&s.relay].roster.as_ref().unwrap(), false, s).unwrap(),
        };
        let r = c.add_share(tb, "B", rb, false, &f);
        assert_eq!(r.is_err(), i < 2, "share {i}");
    }
    for ch in &out.chunks {
        c.add_chunk(ch.index, ch.data.clone());
    }
    assert_eq!(c.try_open(tb).unwrap().unwrap().as_slice(), b"still arrives");
}

#[test]
fn crafted_headers_are_refused_without_a_crash() {
    let n = Net::new();
    let r = n.state["C"].roster.as_ref().unwrap();
    let out = n.send("A", "B", "x").unwrap();
    let real: serde_json::Value = serde_json::from_slice(&out.shares[0].header).unwrap();
    let cases = [
        serde_json::json!({"v":2,"group":"test","epoch":99,"id":"","from":"A","to":"B","threshold":5,"relays":[],"pair":"","chunks":[]}),
        serde_json::json!({"v":2,"group":"test","epoch":1,"id":"é","from":"A","to":"B","threshold":5,"relays":[],"pair":"","chunks":[]}),
        { let mut h = real.clone(); h["to"] = "Nobody".into(); h },
        { let mut h = real.clone(); h["relays"] = serde_json::json!(["C","C","C","C","C"]); h },
        { let mut h = real.clone(); h["chunks"] = serde_json::json!([]); h },
    ];
    for h in cases {
        let hb = serde_json::to_vec(&h).unwrap();
        let sig = n.tokens["A"].sign(&hb).unwrap(); // even signed by a real member
        assert!(quorum::message::check_header(r, false, &hb, &sig).is_err(), "{h}");
    }
}

#[test]
fn a_second_header_under_the_same_id_cannot_spoil_the_message() {
    let n = Net::new();
    let real = n.send("A", "B", "the real one").unwrap();
    let rival = n.send("C", "B", "a spoiler").unwrap();
    let (tb, rb) = (&n.tokens["B"], n.state["B"].roster.as_ref().unwrap());
    let mut c = Collector::default();
    // Two signed headers in one collector, as when a member reuses another's id:
    // each is tried on its own, and the rival's shares do not mix with A's.
    for out in [&rival, &real] {
        for s in &out.shares {
            if let Ok(f) = relay(&n.tokens[&s.relay], &s.relay, n.state[&s.relay].roster.as_ref().unwrap(), false, s) {
                let _ = c.add_share(tb, "B", rb, false, &f);
            }
        }
    }
    for ch in &real.chunks {
        c.add_chunk(ch.index, ch.data.clone());
    }
    assert_eq!(c.try_open(tb).unwrap().unwrap().as_slice(), b"the real one");
    assert_eq!(c.sender(), Some("A"));
}
