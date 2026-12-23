//! The second factor for unlocking a stick: a YubiKey's HMAC-SHA1
//! challenge-response (OTP slot 2).
//!
//! The stick's key is HKDF(Argon2id(password) | YubiKey response), so a copy
//! of `data.bin` is useless without the YubiKey, however many passwords an
//! attacker tries. Reprogramming the YubiKey slot with a new secret makes
//! every old copy of the file, including the ones flash memory keeps after
//! a rewrite, impossible to open: that is what the kill switch and wipe do.
//!
//! Quorum chooses every secret it programs into the key, so it can work out
//! the key's answer to a challenge on its own. A kill then writes the new
//! vault first and reprograms the key second, with no touch needed in
//! between, and a crash at any point leaves one file that opens. `init`
//! checks once, with a touch, that the key answers what Quorum computed.
//!
//! Talks to the key through YubiKey Manager (`ykman`), which works on
//! Windows, macOS and Linux without admin rights.
//! `QUORUM_YKMAN` overrides the program path, `QUORUM_YK_SLOT` the slot.

use std::process::Command;
use zeroize::Zeroizing;

use hmac::{Hmac, Mac};
use rand::{rngs::OsRng, RngCore};

use crate::{Error, Result};

/// A YubiKey slot secret (HMAC-SHA1 keys are 20 bytes).
pub type Secret = Zeroizing<[u8; 20]>;

pub fn new_secret() -> Secret {
    let mut s = Zeroizing::new([0u8; 20]);
    OsRng.fill_bytes(s.as_mut());
    s
}

/// What the key answers to `challenge` once it holds `secret`.
pub fn expected(secret: &[u8; 20], challenge: &[u8; 32]) -> Zeroizing<Vec<u8>> {
    let mut m = <Hmac<sha1::Sha1> as Mac>::new_from_slice(secret).expect("any key length");
    m.update(challenge);
    Zeroizing::new(m.finalize().into_bytes().to_vec())
}

pub trait SecondFactor {
    /// HMAC response to a challenge. May ask the user to touch the key.
    fn respond(&self, challenge: &[u8; 32]) -> Result<Zeroizing<Vec<u8>>>;
    /// Put `secret` in the key. Every old response is gone.
    fn reprogram(&self, secret: &[u8; 20]) -> Result<()>;
}

pub struct Ykman {
    exe: String,
    slot: String,
    touch: bool,
}

impl Ykman {
    pub fn from_env() -> Ykman {
        Ykman {
            exe: std::env::var("QUORUM_YKMAN").unwrap_or_else(|_| "ykman".into()),
            slot: std::env::var("QUORUM_YK_SLOT").unwrap_or_else(|_| "2".into()),
            touch: std::env::var("QUORUM_YK_NO_TOUCH").as_deref() != Ok("1"),
        }
    }

    fn run(&self, args: &[&str]) -> Result<String> {
        let out = Command::new(&self.exe)
            .args(args)
            .output()
            .map_err(|e| Error::Token(format!("cannot run {} ({e}). Install YubiKey Manager", self.exe)))?;
        if !out.status.success() {
            let err = String::from_utf8_lossy(&out.stderr);
            return Err(Error::Token(format!("YubiKey: {}", err.lines().last().unwrap_or("failed").trim())));
        }
        Ok(String::from_utf8_lossy(&out.stdout).into_owned())
    }
}

impl SecondFactor for Ykman {
    fn respond(&self, challenge: &[u8; 32]) -> Result<Zeroizing<Vec<u8>>> {
        let out = Zeroizing::new(self.run(&["otp", "calculate", &self.slot, &hex::encode(challenge)])?);
        let line = out.split_whitespace().last().unwrap_or("");
        let r = hex::decode(line).map_err(|_| Error::Token("YubiKey gave no hex response".into()))?;
        if r.len() != 20 {
            return Err(Error::Token(format!("YubiKey response of {} bytes, expected 20", r.len())));
        }
        Ok(Zeroizing::new(r))
    }

    fn reprogram(&self, secret: &[u8; 20]) -> Result<()> {
        let key = Zeroizing::new(hex::encode(secret));
        let mut args = vec!["otp", "chalresp", "--force"];
        if self.touch {
            args.push("--touch");
        }
        args.push(&self.slot);
        args.push(key.as_str());
        let _ = Zeroizing::new(self.run(&args)?);
        Ok(())
    }
}

/// A software stand-in with the same behaviour, for tests. `fail_next`
/// makes the next reprogram fail, like a key pulled out mid-write.
pub struct SoftFactor {
    secret: std::sync::Mutex<Secret>,
    pub fail_next: std::sync::atomic::AtomicBool,
}

impl SoftFactor {
    pub fn new(seed: &[u8]) -> SoftFactor {
        let s = crate::crypto::hkdf32(seed, b"soft-factor");
        let mut k = Zeroizing::new([0u8; 20]);
        k.copy_from_slice(&s[..20]);
        SoftFactor { secret: std::sync::Mutex::new(k), fail_next: Default::default() }
    }
}

impl SecondFactor for SoftFactor {
    fn respond(&self, challenge: &[u8; 32]) -> Result<Zeroizing<Vec<u8>>> {
        Ok(expected(&self.secret.lock().unwrap(), challenge))
    }

    fn reprogram(&self, secret: &[u8; 20]) -> Result<()> {
        if self.fail_next.swap(false, std::sync::atomic::Ordering::SeqCst) {
            return Err(Error::Token("YubiKey removed while writing".into()));
        }
        *self.secret.lock().unwrap() = Zeroizing::new(*secret);
        Ok(())
    }
}
