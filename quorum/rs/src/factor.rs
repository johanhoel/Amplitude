//! The second factor for unlocking a stick: a YubiKey's HMAC-SHA1
//! challenge-response (OTP slot 2).
//!
//! The stick's key is HKDF(Argon2id(password) | YubiKey response), so a copy
//! of `data.bin` is useless without the YubiKey, however many passwords an
//! attacker tries. Reprogramming the YubiKey slot with a new secret makes
//! every old copy of the file, including the ones flash memory keeps after
//! a rewrite, impossible to open: that is what the kill switch and wipe do.
//!
//! Talks to the key through YubiKey Manager (`ykman`), which works on
//! Windows, macOS and Linux without admin rights.
//!   one-time setup:  ykman otp chalresp --generate --touch 2
//! `QUORUM_YKMAN` overrides the program path, `QUORUM_YK_SLOT` the slot.

use std::process::Command;
use zeroize::Zeroizing;

use crate::crypto::hkdf32;
use crate::{Error, Result};

pub trait SecondFactor {
    /// HMAC response to a challenge. May ask the user to touch the key.
    fn respond(&self, challenge: &[u8; 32]) -> Result<Zeroizing<Vec<u8>>>;
    /// Put a new random secret in the key. Every old response is gone.
    fn reprogram(&self) -> Result<()>;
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

    fn reprogram(&self) -> Result<()> {
        let mut args = vec!["otp", "chalresp", "--generate", "--force"];
        if self.touch {
            args.push("--touch");
        }
        args.push(&self.slot);
        // ykman prints the generated secret; it is dropped here and never shown.
        let _ = Zeroizing::new(self.run(&args)?);
        Ok(())
    }
}

/// A software stand-in with the same behaviour, for tests.
pub struct SoftFactor {
    secret: std::cell::RefCell<Zeroizing<[u8; 32]>>,
}

impl SoftFactor {
    pub fn new(seed: &[u8]) -> SoftFactor {
        SoftFactor { secret: std::cell::RefCell::new(hkdf32(seed, b"soft-factor")) }
    }
}

impl SecondFactor for SoftFactor {
    fn respond(&self, challenge: &[u8; 32]) -> Result<Zeroizing<Vec<u8>>> {
        Ok(Zeroizing::new(hkdf32(&[self.secret.borrow().as_slice(), challenge].concat(), b"hmac")[..20].to_vec()))
    }

    fn reprogram(&self) -> Result<()> {
        let mut fresh = [0u8; 32];
        rand::RngCore::fill_bytes(&mut rand::rngs::OsRng, &mut fresh);
        *self.secret.borrow_mut() = Zeroizing::new(fresh);
        Ok(())
    }
}
