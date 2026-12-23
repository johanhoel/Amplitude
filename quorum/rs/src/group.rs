//! One member's view of the group: the roster chain, and whether the current
//! epoch is frozen. Plus the two ceremonies that write a roster.

use serde::{Deserialize, Serialize};
use std::collections::BTreeSet;

use crate::roster::{Member, Roster};
use crate::token::Token;
use crate::{Error, Result};

#[derive(Clone, Debug, Default, Serialize, Deserialize)]
pub struct GroupState {
    pub roster: Option<Roster>,
    /// Set when fewer than threshold tokens were seen. Never cleared by tokens
    /// coming back: only a new epoch clears it.
    pub frozen: bool,
}

impl GroupState {
    pub fn current(&self) -> Result<&Roster> {
        self.roster.as_ref().ok_or_else(|| Error::Roster("not in a group yet".into()))
    }

    /// Move to the newest roster in `chain`, checking every step.
    pub fn install(&mut self, chain: &[Roster]) -> Result<()> {
        let mut prev = self.roster.clone();
        let mut moved = false;
        for r in chain {
            if prev.as_ref().is_some_and(|p| r.epoch <= p.epoch) {
                continue;
            }
            r.verify(prev.as_ref())?;
            prev = Some(r.clone());
            moved = true;
        }
        if !moved {
            return Err(Error::Roster("nothing newer to install".into()));
        }
        self.roster = prev;
        self.frozen = false;
        Ok(())
    }

    /// Called on every heartbeat with the set of members whose token is connected.
    /// Returns true if this call froze the epoch.
    pub fn observe(&mut self, online: &BTreeSet<String>) -> bool {
        let Some(r) = &self.roster else { return false };
        if self.frozen {
            return false;
        }
        let seen = r.members.keys().filter(|m| online.contains(*m)).count();
        if seen < r.threshold {
            self.frozen = true;
            return true;
        }
        false
    }

    pub fn check_can_send(&self, me: &str) -> Result<&Roster> {
        let r = self.current()?;
        if !r.members.contains_key(me) {
            return Err(Error::Send(format!("{me} is not in epoch {}: it rejoins at the next rekey", r.epoch)));
        }
        if self.frozen {
            return Err(Error::QuorumLost(format!("epoch {} is frozen: rekey before sending", r.epoch)));
        }
        Ok(r)
    }
}

/// Epoch 1: every device signs. The fingerprint is compared in person, once.
pub fn form_group(group: &str, threshold: usize, tokens: &[(&str, &dyn Token)]) -> Result<Roster> {
    let mut members = Vec::new();
    for (id, t) in tokens {
        members.push(Member { id: id.to_string(), sign_pub: t.sign_public()?, enc_pub: t.enc_public()? });
    }
    let mut r = Roster::new(group, 1, threshold, members);
    let body = r.body();
    for (id, t) in tokens {
        r.add_signature(id, &t.sign(&body)?);
    }
    r.verify(None)?;
    Ok(r)
}

/// Every connected member of `old` (and any returning member) gets new
/// encryption keys and signs epoch N+1. Needs `threshold` members of `old`.
pub fn rekey(old: &Roster, tokens: &mut [(&str, &mut dyn Token)]) -> Result<Roster> {
    let carried = tokens.iter().filter(|(id, t)| t.present() && old.members.contains_key(*id)).count();
    if carried < old.threshold {
        return Err(Error::QuorumLost(format!(
            "rekey needs {} tokens from epoch {}, {carried} connected",
            old.threshold, old.epoch
        )));
    }
    let mut members = Vec::new();
    for (id, t) in tokens.iter_mut() {
        if t.present() {
            let enc_pub = t.rotate()?;
            members.push(Member { id: id.to_string(), sign_pub: t.sign_public()?, enc_pub });
        }
    }
    let mut r = Roster::new(&old.group, old.epoch + 1, old.threshold, members).follows(old);
    let body = r.body();
    for (id, t) in tokens.iter() {
        if t.present() {
            r.add_signature(id, &t.sign(&body)?);
        }
    }
    r.verify(Some(old))?;
    Ok(r)
}
