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
        if !r.members.contains_key(me) {
            return Err(Error::Roster(format!("{me} is not in {} epoch {}", r.group, r.epoch)));
        }
        let mut n = [0u8; 16];
        OsRng.fill_bytes(&mut n);
        let nonce = hex::encode(n);
        let sig = tok.sign(&Self::body(&r.group, r.epoch, me, &nonce))?;
        Ok(KillOrder { group: r.group.clone(), epoch: r.epoch, from: me.into(), nonce, sig: hex::encode(sig) })
    }

    /// Valid if signed by a member of that epoch, or, when the receiver has not
    /// seen that epoch yet, by a member of its newest one with the same identity key.
    pub fn verify(&self, history: &[Roster]) -> Result<()> {
        let r = history
            .iter()
            .find(|r| r.group == self.group && r.epoch == self.epoch)
            .or_else(|| history.iter().filter(|r| r.group == self.group).max_by_key(|r| r.epoch))
            .ok_or_else(|| Error::Rejected(format!("kill order for unknown group {}", self.group)))?;
        let m = r
            .members
            .get(&self.from)
            .ok_or_else(|| Error::Rejected(format!("kill order from non-member {}", self.from)))?;
        let sig = hex::decode(&self.sig).map_err(|_| Error::Rejected("bad kill signature".into()))?;
        if !verify(&m.sign_pub, &sig, &Self::body(&self.group, self.epoch, &self.from, &self.nonce)) {
            return Err(Error::Rejected("bad kill signature".into()));
        }
        Ok(())
    }
}
