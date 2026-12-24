//! Setting up a group, and moving it to new keys, in person.
//!
//! 1. Someone picks a group id: `group_id("Board")` gives `board-3f9a2c1e`.
//! 2. Each member makes a card on their own stick. The card holds that
//!    member's public keys for this group only: every group gets its own key
//!    pair, so two groups cannot be linked by their keys and each can be
//!    killed on its own.
//! 3. The cards are gathered (on a shared stick at the meeting) and anyone
//!    runs `propose` to turn them into an unsigned roster.
//! 4. Each member signs the roster on their own stick, after reading its
//!    fingerprint aloud or scanning it as a QR code and agreeing it matches.
//! 5. Each member joins: the stick checks every signature and installs it.
//!
//! The same steps move a group to new keys: cards for epoch N+1 carry fresh
//! encryption keys and the same identity key, and the roster needs
//! `threshold` signatures from members of epoch N.

use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};

use crate::crypto::{sha256_hex, EncPublic};
use crate::roster::{Member, Role, Roster};
use crate::token::{SoftKeys, SoftToken, Token};
use crate::vault::Vault;
use crate::{Error, Result};

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Card {
    pub group: String,
    pub epoch: u64,
    pub member: String,
    #[serde(with = "hex::serde")]
    pub sign_pub: Vec<u8>,
    pub enc_pub: EncPublic,
    #[serde(default, skip_serializing_if = "Role::is_person")]
    pub role: Role,
}

impl Card {
    pub fn fingerprint(&self) -> String {
        sha256_hex(&serde_json::to_vec(self).expect("card serialises"))[..16].to_string()
    }
}

pub fn group_id(name: &str) -> String {
    let slug: String = name
        .to_lowercase()
        .chars()
        .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
        .collect::<String>()
        .split('-')
        .filter(|s| !s.is_empty())
        .collect::<Vec<_>>()
        .join("-");
    let mut r = [0u8; 4];
    OsRng.fill_bytes(&mut r);
    format!("{}-{}", if slug.is_empty() { "group" } else { &slug }, hex::encode(r))
}

/// Make this member's card for `group`: a new key pair for a new group, or
/// fresh encryption keys for the next epoch of a group already on the stick.
pub fn make_card(v: &mut Vault, group: &str) -> Result<Card> {
    if v.is_dead(group) {
        return Err(Error::Vault(format!("{group} was killed and cannot be used again")));
    }
    let member = v.state.member.clone();
    let g = v.state.groups.entry(group.into()).or_default();
    let (epoch, keys) = match g.state.roster.as_ref() {
        None => (1, g.keys.clone()),
        Some(r) => {
            let next = g.next_keys.get_or_insert_with(|| g.keys.with_new_encryption_keys());
            (r.epoch + 1, next.clone())
        }
    };
    let t = SoftToken::new(keys);
    let card = Card { group: group.into(), epoch, member, sign_pub: t.sign_public()?, enc_pub: t.enc_public()?, role: v.state.role };
    v.save()?;
    Ok(card)
}

/// Turn the cards into an unsigned roster. Needs the previous roster for epoch 2 and up.
pub fn propose(cards: &[Card], threshold: usize, previous: Option<&Roster>) -> Result<Roster> {
    let first = cards.first().ok_or_else(|| Error::Roster("no cards".into()))?;
    let epoch = previous.map_or(1, |p| p.epoch + 1);
    for c in cards {
        if c.group != first.group || c.epoch != epoch {
            return Err(Error::Roster(format!("card of {} is for {}/{}, expected {}/{epoch}", c.member, c.group, c.epoch, first.group)));
        }
    }
    if previous.is_some_and(|p| p.group != first.group) {
        return Err(Error::Roster("the previous roster is for another group".into()));
    }
    let mut seen = std::collections::BTreeSet::new();
    for c in cards {
        if !seen.insert(&c.member) {
            return Err(Error::Roster(format!("two cards for {}", c.member)));
        }
    }
    let mut r = Roster::new(
        &first.group,
        epoch,
        threshold,
        cards.iter().map(|c| Member { id: c.member.clone(), sign_pub: c.sign_pub.clone(), enc_pub: c.enc_pub.clone(), role: c.role }),
    );
    if let Some(p) = previous {
        r = r.follows(p);
    }
    let people = r.members.values().filter(|m| m.role.is_person()).count();
    let boxes = r.members.len() - people;
    if boxes >= threshold {
        return Err(Error::Roster(format!(
            "{boxes} relay boxes for threshold {threshold}: boxes alone would keep the group from ever freezing, so use fewer than {threshold}"
        )));
    }
    if people < threshold {
        return Err(Error::Roster(format!("{people} people for threshold {threshold}: relay boxes cannot rekey, so the threshold must not exceed the number of people")));
    }
    if !(1 < threshold && threshold <= r.members.len() && r.members.len() <= crate::MAX_MEMBERS) {
        return Err(Error::Roster(format!("{} members, threshold {threshold}", r.members.len())));
    }
    Ok(r)
}

fn keys_for<'a>(v: &'a Vault, r: &Roster) -> Result<&'a SoftKeys> {
    let g = v.group(&r.group)?;
    Ok(if r.epoch == 1 { &g.keys } else { g.next_keys.as_ref().ok_or_else(|| Error::Vault("make a card first".into()))? })
}

/// Sign the roster with this member's key for the group, after checking that
/// it lists this member with the keys from this stick's card.
/// Sign a proposed roster. A stick signs one roster per epoch: asked to sign
/// a different one for the same epoch, it refuses.
pub fn sign(v: &mut Vault, r: &mut Roster) -> Result<()> {
    if v.is_dead(&r.group) {
        return Err(Error::Vault(format!("{} was killed", r.group)));
    }
    let me = &v.state.member;
    let t = SoftToken::new(keys_for(v, r)?.clone());
    let mine = r.members.get(me).ok_or_else(|| Error::Roster(format!("{me} is not in this roster")))?;
    if mine.sign_pub != t.sign_public()? || mine.enc_pub != t.enc_public()? {
        return Err(Error::Roster(format!("the roster lists other keys for {me} than this stick's card")));
    }
    if let Some(cur) = v.group(&r.group)?.state.roster.as_ref() {
        if r.epoch != cur.epoch + 1 {
            return Err(Error::Roster(format!("roster is epoch {}, this stick is at {}", r.epoch, cur.epoch)));
        }
    }
    let fp = crate::crypto::sha256_hex(&r.body());
    let me = me.clone();
    let g = v.group_mut(&r.group)?;
    match g.signed.get(&r.epoch) {
        Some(done) if *done != fp => {
            return Err(Error::Roster(format!("this stick already signed another roster for epoch {}", r.epoch)));
        }
        Some(_) => {}
        None => {
            g.signed.insert(r.epoch, fp);
            v.save()?;
        }
    }
    let sig = t.sign(&r.body())?;
    r.add_signature(&me, &sig);
    Ok(())
}

/// Check every signature and move this stick to the roster.
pub fn join(v: &mut Vault, r: &Roster) -> Result<()> {
    if v.is_dead(&r.group) {
        return Err(Error::Vault(format!("{} was killed", r.group)));
    }
    let me = v.state.member.clone();
    let g = v.group_mut(&r.group)?;
    r.verify(g.state.roster.as_ref())?;
    let new_keys = if r.members.contains_key(&me) {
        let keys = if r.epoch == 1 { g.keys.clone() } else { g.next_keys.clone().ok_or_else(|| Error::Vault("no card keys".into()))? };
        if r.members[&me].enc_pub != SoftToken::new(keys.clone()).enc_public()? {
            return Err(Error::Roster("the roster lists other keys for this member".into()));
        }
        Some(keys)
    } else {
        None
    };
    g.state.install(std::slice::from_ref(r))?;
    g.history.push(r.clone());
    if let Some(k) = new_keys {
        g.keys = k; // the old encryption keys are dropped and zeroized here
        g.next_keys = None;
        g.ring = crate::vault::Ring::default(); // rotating keys belong to one epoch
    }
    v.save()
}
