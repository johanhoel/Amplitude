use quorum::factor::{SecondFactor, SoftFactor};
use quorum::setup::{group_id, join, make_card, propose, sign};
use quorum::vault::{path_on, GroupEntry, Kdf, Opened, Received, Vault, VaultState};
use quorum::Error;
use std::path::PathBuf;

const PW: &str = "correct horse battery";
const DURESS: &str = "blue kettle morning";

fn open(d: &std::path::Path, pw: &str) -> Result<(Vault, Opened), Error> {
    Vault::open(d, pw, None, Kdf::FAST)
}

#[test]
fn create_open_roundtrip() {
    let d = tempfile::tempdir().unwrap();
    let mut v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("Member-A")).unwrap();
    let mut g = GroupEntry::new();
    g.inbox.push(Received { from: "B".into(), epoch: 1, text: "meet at noon".into() });
    v.state.groups.insert("g1".into(), g);
    v.save().unwrap();
    let (v2, how) = open(d.path(), PW).unwrap();
    assert_eq!(how, Opened::Normal);
    assert_eq!(v2.state.member, "Member-A");
    assert_eq!(v2.state.groups["g1"].inbox[0].text, "meet at noon");
}

#[test]
fn wrong_password_and_wrong_second_factor() {
    let d = tempfile::tempdir().unwrap();
    let yk = SoftFactor::new(b"hw");
    let other = SoftFactor::new(b"another key");
    Vault::create(d.path(), PW, Some(&yk), Kdf::FAST, VaultState::new("A")).unwrap();
    assert!(matches!(Vault::open(d.path(), "wrong password!!", Some(&yk), Kdf::FAST), Err(Error::WrongPassword)));
    assert!(matches!(Vault::open(d.path(), PW, None, Kdf::FAST), Err(Error::WrongPassword)));
    assert!(matches!(Vault::open(d.path(), PW, Some(&other), Kdf::FAST), Err(Error::WrongPassword)));
    assert!(Vault::open(d.path(), PW, Some(&yk), Kdf::FAST).is_ok());
}

#[test]
fn short_password_refused_and_no_overwrite() {
    let d = tempfile::tempdir().unwrap();
    assert!(Vault::create(d.path(), "short", None, Kdf::FAST, VaultState::new("A")).is_err());
    Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    assert!(Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).is_err());
}

#[test]
fn nothing_readable_on_the_stick() {
    let d = tempfile::tempdir().unwrap();
    let mut v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("Member-Alpha")).unwrap();
    let mut g = GroupEntry::new();
    g.inbox.push(Received { from: "Bravo".into(), epoch: 1, text: "secret-plan-xyz".into() });
    v.state.groups.insert("board-1234".into(), g);
    v.save().unwrap();
    let raw = std::fs::read(path_on(d.path())).unwrap();
    for needle in ["Member-Alpha", "Bravo", "secret-plan-xyz", "board-1234", "x25519", "\"inbox\""] {
        assert!(!raw.windows(needle.len()).any(|w| w == needle.as_bytes()), "found {needle}");
    }
    assert_eq!((raw.len() - 16 - 2 * 104 - 24 - 16) % (256 * 1024), 0);
    let names: Vec<_> = std::fs::read_dir(d.path()).unwrap().map(|e| e.unwrap().file_name()).collect();
    assert_eq!(names, vec![std::ffi::OsString::from("data.bin")]);
}

#[test]
fn tampered_file_refused() {
    let d = tempfile::tempdir().unwrap();
    Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    let p = path_on(d.path());
    let mut raw = std::fs::read(&p).unwrap();
    let n = raw.len();
    raw[n / 2] ^= 1;
    std::fs::write(&p, raw).unwrap();
    assert!(matches!(open(d.path(), PW), Err(Error::WrongPassword)));
}

#[test]
fn password_change_keeps_contents() {
    let d = tempfile::tempdir().unwrap();
    let mut v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    v.state.groups.insert("g".into(), GroupEntry::new());
    v.change_password("a different long password", None, Kdf::FAST).unwrap();
    assert!(open(d.path(), PW).is_err());
    assert!(open(d.path(), "a different long password").unwrap().0.state.groups.contains_key("g"));
}

#[test]
fn duress_password_empties_the_stick_and_looks_normal() {
    let d = tempfile::tempdir().unwrap();
    let mut v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    v.state.groups.insert("secret-group".into(), GroupEntry::new());
    v.set_duress(DURESS, Kdf::FAST).unwrap();
    let size_before = std::fs::metadata(path_on(d.path())).unwrap().len();
    drop(v);
    let (v, how) = open(d.path(), DURESS).unwrap();
    assert_eq!(how, Opened::Duress);
    assert_eq!(v.state.member, "A");
    assert!(v.state.groups.is_empty());
    drop(v);
    // the real password is dead, the duress one now opens the empty vault as normal
    assert!(matches!(open(d.path(), PW), Err(Error::WrongPassword)));
    let (_, how) = open(d.path(), DURESS).unwrap();
    assert_eq!(how, Opened::Normal);
    assert_eq!(std::fs::metadata(path_on(d.path())).unwrap().len(), size_before);
}

#[test]
fn duress_must_differ_from_start_password() {
    let d = tempfile::tempdir().unwrap();
    let mut v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    assert!(v.set_duress(PW, Kdf::FAST).is_err());
}

#[test]
fn wipe_leaves_nothing() {
    let d = tempfile::tempdir().unwrap();
    let v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    v.wipe(None).unwrap();
    assert!(!path_on(d.path()).exists());
    assert_eq!(std::fs::read_dir(d.path()).unwrap().count(), 0);
}

// ---- in-person setup and the kill switch, across six sticks ------------------

struct Sticks {
    _dir: tempfile::TempDir,
    paths: Vec<PathBuf>,
    names: Vec<String>,
}

impl Sticks {
    fn new(n: usize) -> Sticks {
        let dir = tempfile::tempdir().unwrap();
        let names: Vec<String> = (0..n).map(|i| ((b'A' + i as u8) as char).to_string()).collect();
        let paths: Vec<PathBuf> = names.iter().map(|m| dir.path().join(m)).collect();
        for (p, m) in paths.iter().zip(&names) {
            Vault::create(p, PW, None, Kdf::FAST, VaultState::new(m)).unwrap();
        }
        Sticks { _dir: dir, paths, names }
    }

    fn v(&self, i: usize) -> Vault {
        open(&self.paths[i], PW).unwrap().0
    }

    /// Cards, propose, everyone signs, everyone joins. Returns the roster.
    fn ceremony(&self, group: &str, threshold: usize, who: &[usize]) -> quorum::roster::Roster {
        let cards: Vec<_> = who.iter().map(|&i| make_card(&mut self.v(i), group).unwrap()).collect();
        let prev = self.v(who[0]).state.groups[group].state.roster.clone();
        let mut r = propose(&cards, threshold, prev.as_ref()).unwrap();
        for &i in who {
            sign(&self.v(i), &mut r).unwrap();
        }
        for &i in who {
            join(&mut self.v(i), &r).unwrap();
        }
        r
    }
}

#[test]
fn setup_in_person() {
    let s = Sticks::new(6);
    let g = group_id("Board Room");
    assert!(g.starts_with("board-room-"));
    let r = s.ceremony(&g, 4, &[0, 1, 2, 3, 4, 5]);
    assert_eq!(r.epoch, 1);
    for i in 0..6 {
        assert_eq!(s.v(i).state.groups[&g].state.roster.as_ref().unwrap().fingerprint(), r.fingerprint());
    }
    let _ = &s.names;
}

#[test]
fn new_keys_in_person() {
    let s = Sticks::new(6);
    let g = group_id("x");
    s.ceremony(&g, 4, &[0, 1, 2, 3, 4, 5]);
    let before = s.v(0).state.groups[&g].keys.clone();
    let r2 = s.ceremony(&g, 4, &[0, 1, 2, 3, 4]); // F was away
    assert_eq!(r2.epoch, 2);
    let after = s.v(0).state.groups[&g].keys.clone();
    use quorum::token::{SoftToken, Token};
    assert_eq!(SoftToken::new(before.clone()).sign_public().unwrap(), SoftToken::new(after.clone()).sign_public().unwrap());
    assert_ne!(SoftToken::new(before).enc_public().unwrap(), SoftToken::new(after).enc_public().unwrap());
}

#[test]
fn a_roster_with_a_missing_signature_is_refused() {
    let s = Sticks::new(5);
    let g = group_id("x");
    let cards: Vec<_> = (0..5).map(|i| make_card(&mut s.v(i), &g).unwrap()).collect();
    let mut r = propose(&cards, 3, None).unwrap();
    for i in 0..4 {
        sign(&s.v(i), &mut r).unwrap();
    }
    assert!(join(&mut s.v(0), &r).is_err());
}

#[test]
fn a_swapped_card_is_caught_when_signing() {
    let s = Sticks::new(5);
    let g = group_id("x");
    let mut cards: Vec<_> = (0..5).map(|i| make_card(&mut s.v(i), &g).unwrap()).collect();
    cards[1].enc_pub = cards[2].enc_pub.clone(); // someone tampered with B's card
    let mut r = propose(&cards, 3, None).unwrap();
    assert!(sign(&s.v(1), &mut r).is_err());
}

#[test]
fn kill_switch_wipes_one_group_everywhere_and_spares_the_other() {
    let s = Sticks::new(6);
    let g1 = group_id("one");
    let g2 = group_id("two");
    s.ceremony(&g1, 4, &[0, 1, 2, 3, 4, 5]);
    s.ceremony(&g2, 3, &[0, 1, 2, 3]);
    let order = s.v(2).kill_group(&g1, None).unwrap(); // C presses the switch
    assert!(s.v(2).is_dead(&g1));
    for i in [0, 1, 3, 4, 5] {
        assert!(s.v(i).apply_kill(&order, None).unwrap());
        let v = s.v(i);
        assert!(v.is_dead(&g1));
        assert!(!v.state.groups.contains_key(&g1));
    }
    for i in 0..4 {
        assert!(s.v(i).state.groups.contains_key(&g2), "group two must survive");
    }
    // a killed group cannot come back
    assert!(make_card(&mut s.v(0), &g1).is_err());
}

#[test]
fn forged_kill_order_is_refused() {
    let s = Sticks::new(5);
    let g = group_id("x");
    s.ceremony(&g, 3, &[0, 1, 2, 3, 4]);
    let mut order = s.v(1).kill_group(&g, None).unwrap();
    order.from = "A".into(); // B's signature, claimed as A's
    assert!(s.v(2).apply_kill(&order, None).is_err());
    // an outsider's group cannot kill this one
    let other = Sticks::new(5);
    let g2 = group_id("y");
    other.ceremony(&g2, 3, &[0, 1, 2, 3, 4]);
    let mut foreign = other.v(0).kill_group(&g2, None).unwrap();
    foreign.group = g.clone();
    assert!(s.v(3).apply_kill(&foreign, None).is_err());
    assert!(s.v(3).state.groups.contains_key(&g));
}

// ---- what is left on the flash chip -----------------------------------------

fn copy_file(from: &std::path::Path, to: &std::path::Path) {
    std::fs::create_dir_all(to).unwrap();
    std::fs::copy(path_on(from), path_on(to)).unwrap();
}

#[test]
fn with_a_yubikey_a_kill_makes_old_copies_useless() {
    let d = tempfile::tempdir().unwrap();
    let stick = d.path().join("stick");
    let yk = SoftFactor::new(b"yk");
    let mut v = Vault::create(&stick, PW, Some(&yk), Kdf::FAST, VaultState::new("A")).unwrap();
    v.state.groups.insert("doomed".into(), GroupEntry::new());
    v.save().unwrap();
    copy_file(&stick, &d.path().join("old-image")); // what wear levelling might leave behind
    assert!(v.rotate(Some(&yk)).unwrap()); // what a kill does after wiping the group
    drop(v);
    assert!(Vault::open(&stick, PW, Some(&yk), Kdf::FAST).is_ok(), "the live stick still opens");
    assert!(matches!(Vault::open(&d.path().join("old-image"), PW, Some(&yk), Kdf::FAST), Err(Error::WrongPassword)));
}

#[test]
fn without_a_yubikey_an_old_copy_still_opens() {
    // The documented limit: password-only sticks cannot erase flash remnants.
    let d = tempfile::tempdir().unwrap();
    let stick = d.path().join("stick");
    let mut v = Vault::create(&stick, PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    copy_file(&stick, &d.path().join("old-image"));
    assert!(!v.rotate(None).unwrap());
    assert!(open(&d.path().join("old-image"), PW).is_ok());
}

#[test]
fn the_duress_password_opens_nothing_even_in_an_old_copy() {
    let d = tempfile::tempdir().unwrap();
    let stick = d.path().join("stick");
    let mut v = Vault::create(&stick, PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    v.state.groups.insert("secret".into(), GroupEntry::new());
    v.set_duress(DURESS, Kdf::FAST).unwrap();
    copy_file(&stick, &d.path().join("old-image"));
    let raw = std::fs::read(path_on(&d.path().join("old-image"))).unwrap();
    let (v2, how) = open(&d.path().join("old-image"), DURESS).unwrap();
    assert_eq!(how, Opened::Duress);
    assert!(v2.state.groups.is_empty());
    // and the bytes the duress slot can unlock never included the master key:
    // the same old image, restored, still needs the real password
    std::fs::write(path_on(&d.path().join("old-image")), raw).unwrap();
    assert!(open(&d.path().join("old-image"), PW).unwrap().0.state.groups.contains_key("secret"));
}

#[test]
fn duress_with_a_yubikey_still_asks_the_key() {
    struct Counting(SoftFactor, std::cell::Cell<u32>);
    impl SecondFactor for Counting {
        fn respond(&self, c: &[u8; 32]) -> quorum::Result<zeroize::Zeroizing<Vec<u8>>> {
            self.1.set(self.1.get() + 1);
            self.0.respond(c)
        }
        fn reprogram(&self) -> quorum::Result<()> {
            self.0.reprogram()
        }
    }
    let d = tempfile::tempdir().unwrap();
    let yk = Counting(SoftFactor::new(b"k"), std::cell::Cell::new(0));
    let mut v = Vault::create(d.path(), PW, Some(&yk), Kdf::FAST, VaultState::new("A")).unwrap();
    v.set_duress(DURESS, Kdf::FAST).unwrap();
    let before = yk.1.get();
    let (_, how) = Vault::open(d.path(), DURESS, Some(&yk), Kdf::FAST).unwrap();
    assert_eq!(how, Opened::Duress);
    assert!(yk.1.get() > before, "the key must be touched on a duress unlock too");
}
