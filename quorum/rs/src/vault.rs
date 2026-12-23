//! The encrypted file on each member's USB stick.
//!
//! Everything the app knows about its member lives here: the member's name,
//! one key pair per group, each group's roster chain and messages, and the
//! tombstones of killed groups. Nothing on the stick is readable without the
//! start password.
//!
//! File layout (`data.bin`), no magic number and no version in the clear:
//!
//!   salt (16) | slot 0 (72) | slot 1 (72) | nonce (24) | body + tag
//!
//! The body is encrypted with a random master key. Each slot holds the master
//! key wrapped under a key derived from a password: slot 0 for the start
//! password, slot 1 for the duress password (random bytes when there is none,
//! so nobody can tell whether a duress password is set). The body is padded
//! to 256 KiB steps.
//!
//! Password key = HKDF(Argon2id(password, salt, 256 MiB) | second factor).
//!
//! Duress: opening with the duress password silently replaces the vault with
//! an empty one for the same member, which then opens with the duress
//! password. To whoever watches, it looks like a member with no groups.
//!
//! Flash memory keeps old copies of rewritten blocks. Wiping overwrites and
//! deletes the file, but an old copy of slot 0 can survive on the chip, and
//! together with the start password it opens the old contents. The second
//! factor closes that: wipe its secret (a YubiKey slot) and every old copy is dead.

use argon2::{Algorithm, Argon2, Params, Version};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use zeroize::{Zeroize, Zeroizing};

use crate::crypto::{aead_open, aead_seal, hkdf32};
use crate::group::GroupState;
use crate::kill::KillOrder;
use crate::roster::Roster;
use crate::token::SoftKeys;
use crate::{Error, Result};

pub const FILE: &str = "data.bin";
pub const MIN_PASSWORD: usize = 12;
const PAD: usize = 256 * 1024;
const SLOT: usize = 24 + 32 + 16;
const HEAD: usize = 16 + 2 * SLOT;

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
        Ok(hkdf32(&ikm, b"quorum/vault-key/v2"))
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Received {
    pub from: String,
    pub epoch: u64,
    pub text: String,
}

/// One group on this stick: its own key pair, roster chain and messages.
#[derive(Serialize, Deserialize)]
pub struct GroupEntry {
    pub keys: SoftKeys,
    /// Fresh keys handed out on a card for the next epoch, not yet in a roster.
    pub next_keys: Option<SoftKeys>,
    pub state: GroupState,
    pub history: Vec<Roster>,
    pub inbox: Vec<Received>,
}

impl GroupEntry {
    pub fn new() -> Self {
        GroupEntry { keys: SoftKeys::generate(), next_keys: None, state: GroupState::default(), history: vec![], inbox: vec![] }
    }
}

impl Default for GroupEntry {
    fn default() -> Self {
        Self::new()
    }
}

impl Drop for GroupEntry {
    fn drop(&mut self) {
        for m in &mut self.inbox {
            m.text.zeroize();
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Tombstone {
    pub epoch: u64,
    pub by: String,
}

#[derive(Serialize, Deserialize)]
pub struct VaultState {
    pub member: String,
    pub groups: BTreeMap<String, GroupEntry>,
    pub tombstones: BTreeMap<String, Tombstone>,
    /// drop (the mailbox server's .onion:port) and socks (Tor's SOCKS port), kept encrypted with the rest.
    #[serde(default)]
    pub settings: BTreeMap<String, String>,
}

impl VaultState {
    pub fn new(member: &str) -> Self {
        VaultState { member: member.into(), groups: BTreeMap::new(), tombstones: BTreeMap::new(), settings: BTreeMap::new() }
    }
}

/// How the vault was opened. The app treats both the same way on screen.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Opened {
    Normal,
    /// The duress password was used: the vault is now empty.
    Duress,
}

pub struct Vault {
    path: PathBuf,
    salt: [u8; 16],
    master: Zeroizing<[u8; 32]>,
    slots: [[u8; SLOT]; 2],
    pub state: VaultState,
}

pub fn path_on(stick: &Path) -> PathBuf {
    stick.join(FILE)
}

fn check_password(pw: &str) -> Result<()> {
    if pw.chars().count() < MIN_PASSWORD {
        return Err(Error::Vault(format!("passwords need at least {MIN_PASSWORD} characters")));
    }
    Ok(())
}

fn random<const N: usize>() -> [u8; N] {
    let mut b = [0u8; N];
    OsRng.fill_bytes(&mut b);
    b
}

fn slot_aad(salt: &[u8], i: u8) -> Vec<u8> {
    [b"quorum-vault-v2|slot".as_slice(), salt, &[i]].concat()
}

fn wrap(kek: &[u8; 32], master: &[u8; 32], salt: &[u8], i: u8) -> [u8; SLOT] {
    aead_seal(kek, master, &slot_aad(salt, i)).try_into().expect("slot size")
}

fn unwrap(kek: &[u8; 32], slot: &[u8], salt: &[u8], i: u8) -> Option<Zeroizing<[u8; 32]>> {
    let m = aead_open(kek, slot, &slot_aad(salt, i)).ok()?;
    Some(Zeroizing::new(m.as_slice().try_into().ok()?))
}

/// Overwrite with random bytes, flush, delete.
fn shred(path: &Path) -> Result<()> {
    if let Ok(meta) = fs::metadata(path) {
        let mut f = fs::OpenOptions::new().write(true).open(path)?;
        let mut left = meta.len() as usize;
        let mut buf = vec![0u8; 64 * 1024];
        while left > 0 {
            OsRng.fill_bytes(&mut buf);
            let n = left.min(buf.len());
            f.write_all(&buf[..n])?;
            left -= n;
        }
        f.sync_all()?;
        drop(f);
        fs::remove_file(path)?;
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
        let salt = random::<16>();
        let master = Zeroizing::new(random::<32>());
        let kek = kdf.derive(password, &salt, second)?;
        let slots = [wrap(&kek, &master, &salt, 0), random::<SLOT>()];
        let v = Vault { path, salt, master, slots, state };
        v.save()?;
        Ok(v)
    }

    pub fn open(stick: &Path, password: &str, second: Option<&[u8]>, kdf: Kdf) -> Result<(Vault, Opened)> {
        let path = path_on(stick);
        let raw = fs::read(&path).map_err(|_| Error::Vault(format!("no vault on {}", stick.display())))?;
        if raw.len() < HEAD + 24 + 16 {
            return Err(Error::WrongPassword);
        }
        let salt: [u8; 16] = raw[..16].try_into().unwrap();
        let slots: [[u8; SLOT]; 2] = [raw[16..16 + SLOT].try_into().unwrap(), raw[16 + SLOT..HEAD].try_into().unwrap()];
        let kek = kdf.derive(password, &salt, second)?;
        let (master, how) = if let Some(m) = unwrap(&kek, &slots[0], &salt, 0) {
            (m, Opened::Normal)
        } else if let Some(m) = unwrap(&kek, &slots[1], &salt, 1) {
            (m, Opened::Duress)
        } else {
            return Err(Error::WrongPassword);
        };
        let pt = aead_open(&master, &raw[HEAD..], &[b"quorum-vault-v2|body".as_slice(), &salt].concat())
            .map_err(|_| Error::WrongPassword)?;
        let len = u32::from_le_bytes(pt[..4].try_into().unwrap()) as usize;
        if 4 + len > pt.len() {
            return Err(Error::WrongPassword);
        }
        let state: VaultState = serde_json::from_slice(&pt[4..4 + len])?;
        let mut v = Vault { path, salt, master, slots, state };
        if how == Opened::Duress {
            // Replace everything with an empty vault that opens with this password.
            let member = v.state.member.clone();
            shred(&v.path)?;
            v.salt = random();
            v.master = Zeroizing::new(random());
            let kek = kdf.derive(password, &v.salt, second)?;
            v.slots = [wrap(&kek, &v.master, &v.salt, 0), random()];
            v.state = VaultState::new(&member);
            v.save()?;
        }
        Ok((v, how))
    }

    /// Encrypt and write atomically: a pulled stick leaves the old file or the new one.
    pub fn save(&self) -> Result<()> {
        let json = Zeroizing::new(serde_json::to_vec(&self.state)?);
        let total = (4 + json.len()).div_ceil(PAD) * PAD;
        let mut pt = Zeroizing::new(Vec::with_capacity(total));
        pt.extend_from_slice(&(json.len() as u32).to_le_bytes());
        pt.extend_from_slice(&json);
        pt.resize(total, 0);
        let body = aead_seal(&self.master, &pt, &[b"quorum-vault-v2|body".as_slice(), &self.salt].concat());
        let tmp = self.path.with_extension("tmp");
        {
            let mut f = fs::File::create(&tmp)?;
            f.write_all(&self.salt)?;
            f.write_all(&self.slots[0])?;
            f.write_all(&self.slots[1])?;
            f.write_all(&body)?;
            f.sync_all()?;
        }
        fs::rename(&tmp, &self.path)?;
        Ok(())
    }

    /// Rewrap the master key; the body does not change.
    pub fn change_password(&mut self, new: &str, second: Option<&[u8]>, kdf: Kdf) -> Result<()> {
        check_password(new)?;
        let kek = kdf.derive(new, &self.salt, second)?;
        if unwrap(&kek, &self.slots[1], &self.salt, 1).is_some() {
            return Err(Error::Vault("the start password must differ from the duress password".into()));
        }
        self.slots[0] = wrap(&kek, &self.master, &self.salt, 0);
        self.save()
    }

    /// Set (or replace) the duress password. It must differ from the start password.
    pub fn set_duress(&mut self, duress: &str, second: Option<&[u8]>, kdf: Kdf) -> Result<()> {
        check_password(duress)?;
        let kek = kdf.derive(duress, &self.salt, second)?;
        if unwrap(&kek, &self.slots[0], &self.salt, 0).is_some() {
            return Err(Error::Vault("the duress password must differ from the start password".into()));
        }
        self.slots[1] = wrap(&kek, &self.master, &self.salt, 1);
        self.save()
    }

    pub fn clear_duress(&mut self) -> Result<()> {
        self.slots[1] = random();
        self.save()
    }

    // ---- groups and the kill switch ------------------------------------------

    pub fn group(&self, id: &str) -> Result<&GroupEntry> {
        self.state.groups.get(id).ok_or_else(|| Error::Vault(format!("no group {id} on this stick")))
    }

    pub fn group_mut(&mut self, id: &str) -> Result<&mut GroupEntry> {
        self.state.groups.get_mut(id).ok_or_else(|| Error::Vault(format!("no group {id} on this stick")))
    }

    pub fn is_dead(&self, id: &str) -> bool {
        self.state.tombstones.contains_key(id)
    }

    /// Wipe one group: keys, roster, messages. A tombstone stops it coming back.
    fn bury(&mut self, id: &str, epoch: u64, by: &str) -> Result<()> {
        self.state.groups.remove(id); // GroupEntry and SoftKeys zeroize on drop
        self.state.tombstones.insert(id.into(), Tombstone { epoch, by: by.into() });
        self.save()
    }

    /// Press the kill switch for a group: sign the order, wipe the group here,
    /// and return the order for the other members.
    pub fn kill_group(&mut self, id: &str) -> Result<KillOrder> {
        let me = self.state.member.clone();
        let g = self.group(id)?;
        let r = g.state.current()?;
        let order = KillOrder::new(&crate::token::SoftToken::new(g.keys.clone()), &me, r)?;
        self.bury(id, order.epoch, &me)?;
        Ok(order)
    }

    /// A kill order arrived. Returns Ok(true) if it wiped a group here.
    pub fn apply_kill(&mut self, order: &KillOrder) -> Result<bool> {
        if self.is_dead(&order.group) {
            return Ok(false);
        }
        let g = self.group(&order.group)?;
        order.verify(&g.history)?;
        self.bury(&order.group, order.epoch, &order.from)?;
        Ok(true)
    }

    /// The whole stick: overwrite and delete the vault. The app is useless after this.
    pub fn wipe(self) -> Result<()> {
        let path = self.path.clone();
        drop(self);
        shred(&path)
    }
}
