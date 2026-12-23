//! The encrypted file on each member's USB stick.
//!
//! Everything the app knows about its member lives here: the member's name,
//! private keys, the group roster, and received messages. Nothing on the stick
//! is readable without the start password.
//!
//! File layout (`data.bin`): salt (16) | nonce (24) | ciphertext + tag.
//! No magic number, no version, no length field in the clear: the file looks
//! like random bytes. The plaintext is padded to a multiple of 256 KiB, so the
//! file size says little about how many messages it holds.
//!
//! Key = HKDF(Argon2id(password, salt) | second factor). Argon2id at 256 MiB
//! makes each guess cost a quarter of a gigabyte of memory and about a second;
//! a stolen stick can still be attacked offline without limit, so a strong
//! password matters. The second factor (e.g. a YubiKey HMAC challenge, not
//! wired up yet) is what stops that attack outright.

use argon2::{Algorithm, Argon2, Params, Version};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use zeroize::{Zeroize, Zeroizing};

use crate::crypto::{aead_open, aead_seal, hkdf32};
use crate::group::GroupState;
use crate::roster::Roster;
use crate::token::SoftKeys;
use crate::{Error, Result};

pub const FILE: &str = "data.bin";
pub const MIN_PASSWORD: usize = 12;
const PAD: usize = 256 * 1024;
const AAD: &[u8] = b"quorum-vault-v1";

/// Argon2id cost. `STRONG` is what the app uses; tests use `FAST`.
#[derive(Clone, Copy, Debug)]
pub struct Kdf {
    pub mem_kib: u32,
    pub passes: u32,
}

impl Kdf {
    pub const STRONG: Kdf = Kdf { mem_kib: 256 * 1024, passes: 3 };
    pub const FAST: Kdf = Kdf { mem_kib: 1024, passes: 1 };

    fn derive(&self, password: &str, salt: &[u8], second: Option<&[u8]>) -> Result<Zeroizing<[u8; 32]>> {
        let params = Params::new(self.mem_kib, self.passes, 1, Some(32)).map_err(|e| Error::Vault(e.to_string()))?;
        let mut out = Zeroizing::new([0u8; 32]);
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into(password.as_bytes(), salt, out.as_mut())
            .map_err(|e| Error::Vault(e.to_string()))?;
        let ikm = Zeroizing::new([out.as_slice(), second.unwrap_or_default()].concat());
        Ok(hkdf32(&ikm, b"quorum/vault-key/v1"))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Received {
    pub from: String,
    pub epoch: u64,
    pub text: String,
}

#[derive(Serialize, Deserialize)]
pub struct VaultState {
    pub member: String,
    pub keys: SoftKeys,
    pub group: GroupState,
    pub history: Vec<Roster>,
    pub inbox: Vec<Received>,
}

impl Drop for VaultState {
    fn drop(&mut self) {
        for m in &mut self.inbox {
            m.text.zeroize();
        }
    }
}

impl VaultState {
    pub fn new(member: &str) -> Self {
        VaultState {
            member: member.into(),
            keys: SoftKeys::generate(),
            group: GroupState::default(),
            history: vec![],
            inbox: vec![],
        }
    }
}

pub struct Vault {
    path: PathBuf,
    salt: [u8; 16],
    key: Zeroizing<[u8; 32]>,
    pub state: VaultState,
}

pub fn path_on(stick: &Path) -> PathBuf {
    stick.join(FILE)
}

fn check_password(pw: &str) -> Result<()> {
    if pw.chars().count() < MIN_PASSWORD {
        return Err(Error::Vault(format!("the start password needs at least {MIN_PASSWORD} characters")));
    }
    Ok(())
}

impl Vault {
    /// Write a new vault to an empty stick. Refuses to overwrite one.
    pub fn create(stick: &Path, password: &str, second: Option<&[u8]>, kdf: Kdf, state: VaultState) -> Result<Vault> {
        check_password(password)?;
        let path = path_on(stick);
        if path.exists() {
            return Err(Error::Vault(format!("{} already holds a vault", stick.display())));
        }
        fs::create_dir_all(stick)?;
        let mut salt = [0u8; 16];
        OsRng.fill_bytes(&mut salt);
        let key = kdf.derive(password, &salt, second)?;
        let v = Vault { path, salt, key, state };
        v.save()?;
        Ok(v)
    }

    pub fn open(stick: &Path, password: &str, second: Option<&[u8]>, kdf: Kdf) -> Result<Vault> {
        let path = path_on(stick);
        let raw = fs::read(&path).map_err(|_| Error::Vault(format!("no vault on {}", stick.display())))?;
        if raw.len() < 16 + 24 + 16 {
            return Err(Error::WrongPassword);
        }
        let salt: [u8; 16] = raw[..16].try_into().unwrap();
        let key = kdf.derive(password, &salt, second)?;
        let pt = aead_open(&key, &raw[16..], &[AAD, &salt].concat()).map_err(|_| Error::WrongPassword)?;
        let len = u32::from_le_bytes(pt[..4].try_into().unwrap()) as usize;
        if 4 + len > pt.len() {
            return Err(Error::WrongPassword);
        }
        let state: VaultState = serde_json::from_slice(&pt[4..4 + len])?;
        Ok(Vault { path, salt, key, state })
    }

    /// Encrypt and write atomically: a pulled stick leaves the old file or the new one.
    pub fn save(&self) -> Result<()> {
        let json = Zeroizing::new(serde_json::to_vec(&self.state)?);
        let total = (4 + json.len()).div_ceil(PAD) * PAD;
        let mut pt = Zeroizing::new(Vec::with_capacity(total));
        pt.extend_from_slice(&(json.len() as u32).to_le_bytes());
        pt.extend_from_slice(&json);
        pt.resize(total, 0);
        let blob = aead_seal(&self.key, &pt, &[AAD, &self.salt].concat());
        let tmp = self.path.with_extension("tmp");
        {
            let mut f = fs::File::create(&tmp)?;
            f.write_all(&self.salt)?;
            f.write_all(&blob)?;
            f.sync_all()?;
        }
        fs::rename(&tmp, &self.path)?;
        Ok(())
    }

    /// New salt, new key, same contents.
    pub fn change_password(&mut self, new: &str, second: Option<&[u8]>, kdf: Kdf) -> Result<()> {
        check_password(new)?;
        OsRng.fill_bytes(&mut self.salt);
        self.key = kdf.derive(new, &self.salt, second)?;
        self.save()
    }
}
