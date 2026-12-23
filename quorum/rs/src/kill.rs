//! The kill switch, one per group.
//!
//! Any single member can kill a group: they sign a kill order with their
//! identity key, wipe the group from their own stick, and send the order to
//! everyone. Every member that receives a valid order wipes that group's keys,
//! roster and messages, and keeps a tombstone so the dead group can never be
//! installed again. Other groups on the same stick are untouched, because
//! each group has its own key pair.
//!
//! One member is enough on purpose: a kill only ever destroys, and the person
//! pressing it may be the only one who knows something went wrong.

use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};

use crate::crypto::verify;
use crate::roster::Roster;
use crate::token::Token;
use crate::{Error, Result};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct KillOrder {
    pub group: String,
    pub epoch: u64,
    pub from: String,
    pub nonce: String,
    pub sig: String,
}

impl KillOrder {
    fn body(group: &str, epoch: u64, from: &str, nonce: &str) -> Vec<u8> {
        format!("quorum/kill/v1|{group}|{epoch}|{from}|{nonce}").into_bytes()
    }

    pub fn new(tok: &dyn Token, me: &str, r: &Roster) -> Result<KillOrder> {
        match r.members.get(me) {
            None => return Err(Error::Roster(format!("{me} is not in {} epoch {}", r.group, r.epoch))),
            Some(m) if !m.role.is_person() => return Err(Error::Roster("a relay box cannot kill a group".into())),
            _ => {}
        }
        let mut n = [0u8; 16];
        OsRng.fill_bytes(&mut n);
        let nonce = hex::encode(n);
        let sig = tok.sign(&Self::body(&r.group, r.epoch, me, &nonce))?;
        Ok(KillOrder { group: r.group.clone(), epoch: r.epoch, from: me.into(), nonce, sig: hex::encode(sig) })
    }

    /// Valid only if signed by a member of the newest epoch this stick knows,
    /// for that epoch or a later one. A member who was left out at a rekey,
    /// or whose old keys were seized, can no longer kill the group.
    pub fn verify(&self, history: &[Roster]) -> Result<()> {
        let r = history
            .iter()
            .filter(|r| r.group == self.group)
            .max_by_key(|r| r.epoch)
            .ok_or_else(|| Error::Rejected(format!("kill order for unknown group {}", self.group)))?;
        if self.epoch < r.epoch {
            return Err(Error::Rejected(format!("kill order for old epoch {} (current {})", self.epoch, r.epoch)));
        }
        let m = r
            .members
            .get(&self.from)
            .filter(|m| m.role.is_person())
            .ok_or_else(|| Error::Rejected(format!("kill order from non-member {}", self.from)))?;
        let sig = hex::decode(&self.sig).map_err(|_| Error::Rejected("bad kill signature".into()))?;
        if !verify(&m.sign_pub, &sig, &Self::body(&self.group, self.epoch, &self.from, &self.nonce)) {
            return Err(Error::Rejected("bad kill signature".into()));
        }
        Ok(())
    }
}
