//! The encrypted file on each member's USB stick.
//!
//! Everything the app knows about its member lives here: the member's name,
//! one key pair per group, each group's roster chain and messages, and the
//! tombstones of killed groups. Nothing on the stick is readable without the
//! start password.
//!
//! File layout (`data.bin`), no magic number and no version in the clear:
//!
//!   salt (16) | slot 0 (104) | slot 1 (104) | nonce (24) | body + tag
//!
//! The body is encrypted with a random master key. Slot 0 holds the master
//! key, wrapped under HKDF(Argon2id(start password) | YubiKey response).
//! Slot 1 is the duress slot: it holds only the member's name, wrapped under
//! a key from the duress password, and random bytes when no duress password is
//! set, so nobody can tell whether there is one. The body is padded to 256 KiB.
//!
//! Duress: opening with the duress password shreds the vault and writes an
//! empty one for the same member, which then opens with that password. The
//! duress slot never held the master key, so the duress password opens
//! nothing real, not even in an old copy of the file.
//!
//! Flash memory keeps old copies of rewritten blocks. After a kill or wipe the
//! master key is replaced and the YubiKey reprogrammed, so old copies need a
//! YubiKey secret that no longer exists. Without a YubiKey, an old copy and
//! the start password still open the old contents.

use argon2::{Algorithm, Argon2, Params, Version};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use zeroize::{Zeroize, Zeroizing};

use crate::crypto::{aead_open, aead_seal, hkdf32, sha256};
use crate::factor::SecondFactor;
use crate::group::GroupState;
use crate::kill::KillOrder;
use crate::roster::Roster;
use crate::token::SoftKeys;
use crate::{Error, Result};

pub const FILE: &str = "data.bin";
pub const MIN_PASSWORD: usize = 12;
const PAD: usize = 256 * 1024;
const SLOT_PT: usize = 64;
const SLOT: usize = 24 + SLOT_PT + 16;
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

    fn argon(&self, password: &str, salt: &[u8]) -> Result<Zeroizing<[u8; 32]>> {
        let params = Params::new(self.mem_kib, self.passes, 1, Some(32)).map_err(|e| Error::Vault(e.to_string()))?;
        let mut out = Zeroizing::new([0u8; 32]);
        Argon2::new(Algorithm::Argon2id, Version::V0x13, params)
            .hash_password_into(password.as_bytes(), salt, out.as_mut())
            .map_err(|e| Error::Vault(e.to_string()))?;
        Ok(out)
    }
}

fn challenge(salt: &[u8]) -> [u8; 32] {
    sha256(&[b"quorum/yk-challenge/v1|".as_slice(), salt].concat())
}

fn response(second: Option<&dyn SecondFactor>, salt: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    match second {
        Some(f) => f.respond(&challenge(salt)),
        None => Ok(Zeroizing::new(vec![])),
    }
}

fn k_start(argon: &[u8; 32], resp: &[u8]) -> Zeroizing<[u8; 32]> {
    hkdf32(&Zeroizing::new([argon.as_slice(), resp].concat()), b"quorum/slot0/v3")
}

fn k_duress(argon: &[u8; 32]) -> Zeroizing<[u8; 32]> {
    hkdf32(argon, b"quorum/slot1/v3")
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
    /// Argon2id of the start password, kept while unlocked so a kill can
    /// rewrap the master key after reprogramming the YubiKey.
    argon: Zeroizing<[u8; 32]>,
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
    [b"quorum-vault-v3|slot".as_slice(), salt, &[i]].concat()
}

fn wrap(kek: &[u8; 32], pt: &[u8; SLOT_PT], salt: &[u8], i: u8) -> [u8; SLOT] {
    aead_seal(kek, pt, &slot_aad(salt, i)).try_into().expect("slot size")
}

fn unwrap(kek: &[u8; 32], slot: &[u8], salt: &[u8], i: u8) -> Option<Zeroizing<Vec<u8>>> {
    aead_open(kek, slot, &slot_aad(salt, i)).ok()
}

fn master_slot(master: &[u8; 32]) -> Zeroizing<[u8; SLOT_PT]> {
    let mut pt = Zeroizing::new([0u8; SLOT_PT]);
    pt[..32].copy_from_slice(master);
    pt
}

fn duress_slot(member: &str) -> Result<Zeroizing<[u8; SLOT_PT]>> {
    let name = member.as_bytes();
    if name.len() > SLOT_PT - 2 {
        return Err(Error::Vault("member name too long for the duress slot".into()));
    }
    let mut pt = Zeroizing::new([0u8; SLOT_PT]);
    pt[0] = 0xD0;
    pt[1] = name.len() as u8;
    pt[2..2 + name.len()].copy_from_slice(name);
    Ok(pt)
}

fn body_aad(salt: &[u8]) -> Vec<u8> {
    [b"quorum-vault-v3|body".as_slice(), salt].concat()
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
    pub fn create(stick: &Path, password: &str, second: Option<&dyn SecondFactor>, kdf: Kdf, state: VaultState) -> Result<Vault> {
        check_password(password)?;
        let path = path_on(stick);
        if path.exists() {
            return Err(Error::Vault(format!("{} already holds a vault", stick.display())));
        }
        fs::create_dir_all(stick)?;
        let v = Self::fresh(path, password, second, kdf, state)?;
        v.save()?;
        Ok(v)
    }

    fn fresh(path: PathBuf, password: &str, second: Option<&dyn SecondFactor>, kdf: Kdf, state: VaultState) -> Result<Vault> {
        let salt = random::<16>();
        let master = Zeroizing::new(random::<32>());
        let argon = kdf.argon(password, &salt)?;
        let resp = response(second, &salt)?;
        let slots = [wrap(&k_start(&argon, &resp), &master_slot(&master), &salt, 0), random::<SLOT>()];
        Ok(Vault { path, salt, master, argon, slots, state })
    }

    pub fn open(stick: &Path, password: &str, second: Option<&dyn SecondFactor>, kdf: Kdf) -> Result<(Vault, Opened)> {
        let path = path_on(stick);
        let raw = fs::read(&path).map_err(|_| Error::Vault(format!("no vault on {}", stick.display())))?;
        if raw.len() < HEAD + 24 + 16 {
            return Err(Error::WrongPassword);
        }
        let salt: [u8; 16] = raw[..16].try_into().unwrap();
        let slots: [[u8; SLOT]; 2] = [raw[16..16 + SLOT].try_into().unwrap(), raw[16 + SLOT..HEAD].try_into().unwrap()];
        let argon = kdf.argon(password, &salt)?;
        // Ask the YubiKey either way, so a duress unlock looks and feels the same.
        let resp = response(second, &salt)?;

        if let Some(d) = unwrap(&k_duress(&argon), &slots[1], &salt, 1) {
            let member = String::from_utf8_lossy(&d[2..2 + (d[1] as usize).min(SLOT_PT - 2)]).into_owned();
            shred(&path)?;
            let v = Self::fresh(path, password, second, kdf, VaultState::new(&member))?;
            v.save()?;
            return Ok((v, Opened::Duress));
        }
        let pt = unwrap(&k_start(&argon, &resp), &slots[0], &salt, 0).ok_or(Error::WrongPassword)?;
        let master = Zeroizing::new(<[u8; 32]>::try_from(&pt[..32]).unwrap());
        let body = aead_open(&master, &raw[HEAD..], &body_aad(&salt)).map_err(|_| Error::WrongPassword)?;
        let len = u32::from_le_bytes(body[..4].try_into().unwrap()) as usize;
        if 4 + len > body.len() {
            return Err(Error::WrongPassword);
        }
        let state: VaultState = serde_json::from_slice(&body[4..4 + len])?;
        Ok((Vault { path, salt, master, argon, slots, state }, Opened::Normal))
    }

    /// Encrypt and write atomically: a pulled stick leaves the old file or the new one.
    pub fn save(&self) -> Result<()> {
        let json = Zeroizing::new(serde_json::to_vec(&self.state)?);
        let total = (4 + json.len()).div_ceil(PAD) * PAD;
        let mut pt = Zeroizing::new(Vec::with_capacity(total));
        pt.extend_from_slice(&(json.len() as u32).to_le_bytes());
        pt.extend_from_slice(&json);
        pt.resize(total, 0);
        let body = aead_seal(&self.master, &pt, &body_aad(&self.salt));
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

    pub fn change_password(&mut self, new: &str, second: Option<&dyn SecondFactor>, kdf: Kdf) -> Result<()> {
        check_password(new)?;
        let argon = kdf.argon(new, &self.salt)?;
        if unwrap(&k_duress(&argon), &self.slots[1], &self.salt, 1).is_some() {
            return Err(Error::Vault("the start password must differ from the duress password".into()));
        }
        let resp = response(second, &self.salt)?;
        self.slots[0] = wrap(&k_start(&argon, &resp), &master_slot(&self.master), &self.salt, 0);
        self.argon = argon;
        self.save()
    }

    /// Set (or replace) the duress password. It must differ from the start password.
    pub fn set_duress(&mut self, duress: &str, kdf: Kdf) -> Result<()> {
        check_password(duress)?;
        let argon = kdf.argon(duress, &self.salt)?;
        if *argon == *self.argon {
            return Err(Error::Vault("the duress password must differ from the start password".into()));
        }
        let pt = duress_slot(&self.state.member)?;
        self.slots[1] = wrap(&k_duress(&argon), &pt, &self.salt, 1);
        self.save()
    }

    pub fn clear_duress(&mut self) -> Result<()> {
        self.slots[1] = random();
        self.save()
    }

    /// New master key; with a YubiKey, also a new YubiKey secret. Returns true
    /// when old copies of the file on the flash chip can no longer be opened.
    pub fn rotate(&mut self, second: Option<&dyn SecondFactor>) -> Result<bool> {
        self.master = Zeroizing::new(random());
        let erased = match second {
            Some(f) => {
                f.reprogram()?;
                true
            }
            None => false,
        };
        let resp = response(second, &self.salt)?;
        self.slots[0] = wrap(&k_start(&self.argon, &resp), &master_slot(&self.master), &self.salt, 0);
        self.save()?;
        Ok(erased)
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

    /// Wipe one group: keys, roster, messages. A tombstone stops it coming
    /// back. The master key (and YubiKey secret) is replaced so old copies of
    /// the file do not bring the group back either.
    fn bury(&mut self, id: &str, epoch: u64, by: &str, second: Option<&dyn SecondFactor>) -> Result<bool> {
        self.state.groups.remove(id); // GroupEntry and SoftKeys zeroize on drop
        self.state.tombstones.insert(id.into(), Tombstone { epoch, by: by.into() });
        self.save()?;
        self.rotate(second)
    }

    /// Press the kill switch for a group: sign the order, wipe the group here,
    /// and return the order for the other members.
    pub fn kill_group(&mut self, id: &str, second: Option<&dyn SecondFactor>) -> Result<KillOrder> {
        let me = self.state.member.clone();
        let g = self.group(id)?;
        let r = g.state.current()?;
        let order = KillOrder::new(&crate::token::SoftToken::new(g.keys.clone()), &me, r)?;
        self.bury(id, order.epoch, &me, second)?;
        Ok(order)
    }

    /// A kill order arrived. Returns Ok(true) if it wiped a group here.
    pub fn apply_kill(&mut self, order: &KillOrder, second: Option<&dyn SecondFactor>) -> Result<bool> {
        if self.is_dead(&order.group) {
            return Ok(false);
        }
        let g = self.group(&order.group)?;
        order.verify(&g.history)?;
        self.bury(&order.group, order.epoch, &order.from, second)?;
        Ok(true)
    }

    /// The whole stick: overwrite and delete the vault, and with a YubiKey,
    /// reprogram it so no old copy of the file can ever be opened.
    pub fn wipe(self, second: Option<&dyn SecondFactor>) -> Result<()> {
        let path = self.path.clone();
        drop(self);
        shred(&path)?;
        if let Some(f) = second {
            f.reprogram()?;
        }
        Ok(())
    }
}
