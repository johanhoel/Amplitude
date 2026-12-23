use quorum::vault::{path_on, Kdf, Vault, VaultState, Received};
use quorum::Error;

const PW: &str = "correct horse battery";

#[test]
fn create_open_roundtrip() {
    let d = tempfile::tempdir().unwrap();
    let mut v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("Member-A")).unwrap();
    v.state.inbox.push(Received { from: "B".into(), epoch: 1, text: "meet at noon".into() });
    v.save().unwrap();
    let v2 = Vault::open(d.path(), PW, None, Kdf::FAST).unwrap();
    assert_eq!(v2.state.member, "Member-A");
    assert_eq!(v2.state.inbox[0].text, "meet at noon");
}

#[test]
fn wrong_password_and_wrong_second_factor() {
    let d = tempfile::tempdir().unwrap();
    Vault::create(d.path(), PW, Some(b"hw-secret"), Kdf::FAST, VaultState::new("A")).unwrap();
    assert!(matches!(Vault::open(d.path(), "wrong password!!", Some(b"hw-secret"), Kdf::FAST), Err(Error::WrongPassword)));
    assert!(matches!(Vault::open(d.path(), PW, None, Kdf::FAST), Err(Error::WrongPassword)));
    assert!(Vault::open(d.path(), PW, Some(b"hw-secret"), Kdf::FAST).is_ok());
}

#[test]
fn short_password_refused() {
    let d = tempfile::tempdir().unwrap();
    assert!(Vault::create(d.path(), "short", None, Kdf::FAST, VaultState::new("A")).is_err());
}

#[test]
fn refuses_to_overwrite() {
    let d = tempfile::tempdir().unwrap();
    Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    assert!(Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).is_err());
}

#[test]
fn nothing_readable_on_the_stick() {
    let d = tempfile::tempdir().unwrap();
    let mut v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("Member-Alpha")).unwrap();
    v.state.inbox.push(Received { from: "Bravo".into(), epoch: 1, text: "secret-plan-xyz".into() });
    v.save().unwrap();
    let raw = std::fs::read(path_on(d.path())).unwrap();
    for needle in ["Member-Alpha", "Bravo", "secret-plan-xyz", "x25519", "member", "\"inbox\""] {
        assert!(!raw.windows(needle.len()).any(|w| w == needle.as_bytes()), "found {needle}");
    }
    // padded: size is a whole number of 256 KiB blocks plus fixed overhead
    assert_eq!((raw.len() - 16 - 24 - 16) % (256 * 1024), 0);
    // only the vault file, nothing else, is left on the stick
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
    assert!(matches!(Vault::open(d.path(), PW, None, Kdf::FAST), Err(Error::WrongPassword)));
}

#[test]
fn password_change() {
    let d = tempfile::tempdir().unwrap();
    let mut v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    v.change_password("a different long password", None, Kdf::FAST).unwrap();
    assert!(Vault::open(d.path(), PW, None, Kdf::FAST).is_err());
    assert!(Vault::open(d.path(), "a different long password", None, Kdf::FAST).is_ok());
}

#[test]
fn keys_survive_the_vault() {
    use quorum::token::{SoftToken, Token};
    let d = tempfile::tempdir().unwrap();
    let v = Vault::create(d.path(), PW, None, Kdf::FAST, VaultState::new("A")).unwrap();
    let before = SoftToken::new(v.state.keys.clone()).enc_public().unwrap();
    let v2 = Vault::open(d.path(), PW, None, Kdf::FAST).unwrap();
    assert_eq!(SoftToken::new(v2.state.keys.clone()).enc_public().unwrap(), before);
}
