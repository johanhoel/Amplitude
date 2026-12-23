//! Who is in the group, at which epoch, with which public keys.
//!
//! A roster is valid when every member in it has signed it. Epoch N+1 must
//! also be signed by at least `threshold` members of epoch N, with the same
//! identity keys, so nobody can write an epoch of their own. Each roster
//! names the hash of the one before it, and a stick signs only one roster per
//! epoch, so a signature cannot be reused on a rival epoch N+1.

use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

use crate::crypto::{sha256_hex, verify, EncPublic};
use crate::{Error, Result, MAX_MEMBERS};

/// A person, or a relay box: an always-on machine with its own stick that
/// relays shares and keeps the group online. A box cannot send, receive or
/// kill, and its signature does not count towards a new epoch.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Role {
    #[default]
    Person,
    Relay,
}

impl Role {
    pub fn is_person(&self) -> bool {
        *self == Role::Person
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Member {
    pub id: String,
    #[serde(with = "hex::serde")]
    pub sign_pub: Vec<u8>,
    pub enc_pub: EncPublic,
    #[serde(default, skip_serializing_if = "Role::is_person")]
    pub role: Role,
}

impl Member {
    pub fn person(id: &str, sign_pub: Vec<u8>, enc_pub: EncPublic) -> Member {
        Member { id: id.into(), sign_pub, enc_pub, role: Role::Person }
    }
}

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Roster {
    pub group: String,
    pub epoch: u64,
    pub threshold: usize,
    pub members: BTreeMap<String, Member>,
    /// SHA-256 of the previous epoch's body; empty for epoch 1.
    #[serde(default)]
    pub previous: String,
    #[serde(default)]
    pub signatures: BTreeMap<String, String>,
}

#[derive(Serialize)]
struct Body<'a> {
    group: &'a str,
    epoch: u64,
    threshold: usize,
    members: &'a BTreeMap<String, Member>,
    previous: &'a str,
}

impl Roster {
    pub fn new(group: &str, epoch: u64, threshold: usize, members: impl IntoIterator<Item = Member>) -> Self {
        Roster {
            group: group.into(),
            epoch,
            threshold,
            members: members.into_iter().map(|m| (m.id.clone(), m)).collect(),
            previous: String::new(),
            signatures: BTreeMap::new(),
        }
    }

    /// Chain this roster to the epoch before it.
    pub fn follows(mut self, prev: &Roster) -> Self {
        self.previous = sha256_hex(&prev.body());
        self
    }

    /// The signed bytes: everything but the signatures, in a fixed order.
    pub fn body(&self) -> Vec<u8> {
        serde_json::to_vec(&Body { group: &self.group, epoch: self.epoch, threshold: self.threshold, members: &self.members, previous: &self.previous })
            .expect("roster serialises")
    }

    /// Short form to compare by voice or QR code at the setup meeting.
    pub fn fingerprint(&self) -> String {
        sha256_hex(&self.body())[..16].to_string()
    }

    pub fn add_signature(&mut self, id: &str, sig: &[u8]) {
        self.signatures.insert(id.into(), hex::encode(sig));
    }

    pub fn verify(&self, previous: Option<&Roster>) -> Result<()> {
        let n = self.members.len();
        if !(1 < self.threshold && self.threshold <= n && n <= MAX_MEMBERS) {
            return Err(Error::Roster(format!(
                "epoch {}: {n} members, threshold {}, max {MAX_MEMBERS}",
                self.epoch, self.threshold
            )));
        }
        let body = self.body();
        for (id, m) in &self.members {
            let ok = self
                .signatures
                .get(id)
                .and_then(|s| hex::decode(s).ok())
                .is_some_and(|sig| verify(&m.sign_pub, &sig, &body));
            if !ok {
                return Err(Error::Roster(format!("epoch {}: {id} has not signed", self.epoch)));
            }
        }
        let Some(prev) = previous else { return Ok(()) };
        if self.group != prev.group || self.epoch != prev.epoch + 1 {
            return Err(Error::Roster(format!("epoch {} does not follow {}/{}", self.epoch, prev.group, prev.epoch)));
        }
        if self.previous != sha256_hex(&prev.body()) {
            return Err(Error::Roster(format!("epoch {} names another epoch {} than this stick's", self.epoch, prev.epoch)));
        }
        let carried = self
            .members
            .iter()
            .filter(|(id, m)| m.role.is_person() && prev.members.get(*id).is_some_and(|p| p.sign_pub == m.sign_pub && p.role.is_person()))
            .count();
        if carried < prev.threshold {
            return Err(Error::Roster(format!(
                "epoch {} is signed by {carried} people of epoch {} (relay boxes do not count), needs {}",
                self.epoch, prev.epoch, prev.threshold
            )));
        }
        Ok(())
    }
}
