//! The ykman wrapper against a fake ykman script (Unix only).
#![cfg(unix)]

use quorum::factor::{SecondFactor, Ykman};
use std::os::unix::fs::PermissionsExt;

#[test]
fn calls_ykman_parses_the_response_and_reports_a_missing_ykman() {
    let d = tempfile::tempdir().unwrap();
    let log = d.path().join("log");
    let exe = d.path().join("ykman");
    std::fs::write(
        &exe,
        format!(
            "#!/bin/sh\necho \"$@\" >> {log}\ncase \"$2\" in\n  calculate) echo 0123456789abcdef0123456789abcdef01234567 ;;\n  chalresp) echo 'Using a randomly generated key: 00112233' ;;\nesac\n",
            log = log.display()
        ),
    )
    .unwrap();
    std::fs::set_permissions(&exe, std::fs::Permissions::from_mode(0o755)).unwrap();
    std::env::set_var("QUORUM_YKMAN", &exe);
    let yk = Ykman::from_env();
    let r = yk.respond(&[7u8; 32]).unwrap();
    assert_eq!(hex::encode(&*r), "0123456789abcdef0123456789abcdef01234567");
    yk.reprogram().unwrap();
    let calls = std::fs::read_to_string(&log).unwrap();
    assert!(calls.contains(&format!("otp calculate 2 {}", hex::encode([7u8; 32]))));
    assert!(calls.contains("otp chalresp --generate --force --touch 2"));

    // one test, not two: both set QUORUM_YKMAN and tests run in parallel
    std::env::set_var("QUORUM_YKMAN", "/nonexistent/ykman");
    let e = Ykman::from_env().respond(&[0u8; 32]).unwrap_err().to_string();
    assert!(e.contains("Install YubiKey Manager"), "{e}");
}
