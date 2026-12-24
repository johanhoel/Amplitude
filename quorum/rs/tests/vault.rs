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
    assert_eq!((raw.len() - 16 - 2 * (64 + 68) - 68) % (256 * 1024), 0);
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
    v.set_duress(DURESS, None, Kdf::FAST).unwrap();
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
    assert!(v.set_duress(PW, None, Kdf::FAST).is_err());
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
            sign(&mut self.v(i), &mut r).unwrap();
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
        sign(&mut s.v(i), &mut r).unwrap();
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
    assert!(sign(&mut s.v(1), &mut r).is_err());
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
    v.set_duress(DURESS, None, Kdf::FAST).unwrap();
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
        fn reprogram(&self, s: &[u8; 20]) -> quorum::Result<()> {
            self.0.reprogram(s)
        }
    }
    let d = tempfile::tempdir().unwrap();
    let stick = d.path().join("stick");
    let yk = Counting(SoftFactor::new(b"k"), std::cell::Cell::new(0));
    let mut v = Vault::create(&stick, PW, Some(&yk), Kdf::FAST, VaultState::new("A")).unwrap();
    v.state.groups.insert("secret".into(), GroupEntry::new());
    v.set_duress(DURESS, Some(&yk), Kdf::FAST).unwrap();
    drop(v);
    copy_file(&stick, &d.path().join("old-image"));
    let before = yk.1.get();
    let (v, how) = Vault::open(&stick, DURESS, Some(&yk), Kdf::FAST).unwrap();
    assert_eq!(how, Opened::Duress);
    assert_eq!(yk.1.get() - before, 1, "one touch, exactly like a normal unlock");
    drop(v);
    // the key was reprogrammed: the old image is dead with the real password too
    assert!(matches!(Vault::open(&d.path().join("old-image"), PW, Some(&yk), Kdf::FAST), Err(Error::WrongPassword)));
    // and the emptied stick opens with the duress password and the same key
    assert_eq!(Vault::open(&stick, DURESS, Some(&yk), Kdf::FAST).unwrap().1, Opened::Normal);
}

#[test]
fn without_the_yubikey_a_copy_does_not_reveal_a_duress_password() {
    let d = tempfile::tempdir().unwrap();
    let yk = SoftFactor::new(b"real");
    let mut v = Vault::create(d.path(), PW, Some(&yk), Kdf::FAST, VaultState::new("A")).unwrap();
    v.set_duress(DURESS, Some(&yk), Kdf::FAST).unwrap();
    drop(v);
    // an attacker guessing with the right duress password but no YubiKey learns nothing
    let other = SoftFactor::new(b"guess");
    assert!(matches!(Vault::open(d.path(), DURESS, Some(&other), Kdf::FAST), Err(Error::WrongPassword)));
    assert!(matches!(Vault::open(d.path(), DURESS, None, Kdf::FAST), Err(Error::WrongPassword)));
}

#[test]
fn a_kill_survives_a_yubikey_pulled_mid_write() {
    let d = tempfile::tempdir().unwrap();
    let stick = d.path().join("stick");
    let yk = SoftFactor::new(b"yk");
    let mut v = Vault::create(&stick, PW, Some(&yk), Kdf::FAST, VaultState::new("A")).unwrap();
    v.state.groups.insert("keep".into(), GroupEntry::new());
    v.save().unwrap();
    yk.fail_next.store(true, std::sync::atomic::Ordering::SeqCst);
    assert!(v.rotate(Some(&yk)).is_err());
    v.state.groups.insert("later".into(), GroupEntry::new());
    v.save().unwrap(); // the app keeps working with the old key
    drop(v);
    let (v, _) = Vault::open(&stick, PW, Some(&yk), Kdf::FAST).unwrap();
    assert!(v.state.groups.contains_key("keep") && v.state.groups.contains_key("later"));
    assert!(!stick.join("data.new").exists());
}

#[test]
fn a_rotation_cut_off_after_the_key_was_reprogrammed_still_opens() {
    let d = tempfile::tempdir().unwrap();
    let stick = d.path().join("stick");
    let yk = SoftFactor::new(b"yk");
    let mut v = Vault::create(&stick, PW, Some(&yk), Kdf::FAST, VaultState::new("A")).unwrap();
    v.state.groups.insert("keep".into(), GroupEntry::new());
    v.save().unwrap();
    let old = std::fs::read(path_on(&stick)).unwrap();
    v.rotate(Some(&yk)).unwrap();
    drop(v);
    // power cut before the rename: old file in place, new file beside it, key already new
    let new = std::fs::read(path_on(&stick)).unwrap();
    std::fs::write(path_on(&stick), old).unwrap();
    std::fs::write(stick.join("data.new"), new).unwrap();
    let (v, how) = Vault::open(&stick, PW, Some(&yk), Kdf::FAST).unwrap();
    assert_eq!(how, Opened::Normal);
    assert!(v.state.groups.contains_key("keep"));
    assert!(!stick.join("data.new").exists(), "the rotation was finished on open");
}

#[test]
fn a_member_left_out_at_a_rekey_cannot_kill_the_group() {
    let s = Sticks::new(6);
    let g = group_id("x");
    s.ceremony(&g, 4, &[0, 1, 2, 3, 4, 5]);
    s.ceremony(&g, 4, &[0, 1, 2, 3, 4]); // F (5) is out of epoch 2
    let mut f = s.v(5);
    let order = f.kill_group(&g, None).unwrap(); // F still has epoch 1 on its stick
    assert_eq!(order.epoch, 1);
    let mut a = s.v(0);
    assert!(a.apply_kill(&order, None).is_err());
    assert!(!a.is_dead(&g));
}

#[test]
fn a_stick_signs_only_one_roster_per_epoch() {
    let s = Sticks::new(5);
    let g = group_id("x");
    let cards: Vec<_> = (0..5).map(|i| make_card(&mut s.v(i), &g).unwrap()).collect();
    let mut r1 = propose(&cards, 3, None).unwrap();
    let mut r2 = propose(&cards, 4, None).unwrap(); // a rival roster for the same epoch
    sign(&mut s.v(0), &mut r1).unwrap();
    sign(&mut s.v(0), &mut r1).unwrap(); // the same one again is fine
    assert!(sign(&mut s.v(0), &mut r2).is_err());
}
