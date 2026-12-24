//! Setting up a group over the mailbox server, when the members cannot meet.
//!
//! 1. The host runs `invite`: a new group, the host's own card, and an invite
//!    line holding the drop's .onion address, the group id and a random
//!    160-bit secret. The host sends that line to each member over a channel
//!    they already trust (Signal, a letter, in person).
//! 2. Each member runs `accept <line>`: their stick makes a card and sends it
//!    to the host's setup mailbox.
//! 3. When all cards are in, the host's stick turns them into a roster and
//!    sends it to every member.
//! 4. Everyone, the host too, reads the roster fingerprint aloud on a call (or
//!    compares the QR code over video) and signs only if all agree. The
//!    signatures go back to the host.
//! 5. With every signature in, the host's stick joins and sends the signed
//!    roster to everyone, whose sticks check every signature and join.
//!
//! The same steps move an existing group to new keys (`rehost`): cards carry
//! fresh encryption keys for epoch N+1, and the new roster needs signatures
//! from `threshold` people of epoch N, exactly as in person.
//!
//! Every setup frame is encrypted under a key from the invite secret and
//! padded to 16 KiB like all other traffic, so the server cannot read or add
//! to a setup, and its mailboxes cannot be linked to the group's later ones.
//! Someone who steals the invite line could send a card, but the roster lists
//! every name and key, and the fingerprint check by voice catches it. The
//! host could hand members different rosters; then the fingerprints differ,
//! which the same check catches.

use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::time::{SystemTime, UNIX_EPOCH};
use zeroize::Zeroizing;

use crate::crypto::{aead_open, aead_seal, hkdf32, sha256, verify};
use crate::net::{Conn, Endpoint};
use crate::roster::Roster;
use crate::setup::{self, Card};
use crate::token::{SoftToken, Token};
use crate::vault::Vault;
use crate::wire::{Mailbox, MAX_PAYLOAD};
use crate::{Error, Result};

/// An invite is good for this long.
pub const INVITE_FOR: u64 = 7 * 24 * 3600;
const SECRET: usize = 20;
/// Per frame: length (4) | nonce (24) | [ message id (8) | part (1) | parts (1) | data ] | tag (16)
const PART: usize = MAX_PAYLOAD - 4 - crate::crypto::AEAD_OVERHEAD - 10;
const B32: &[u8; 32] = b"ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

fn now() -> u64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0)
}

/// What the host sends to each member, as one line of text.
pub struct Invite {
    pub drop: String,
    pub group: String,
    secret: Zeroizing<[u8; SECRET]>,
}

impl Invite {
    pub fn new(drop: &str, group: &str) -> Invite {
        let mut s = Zeroizing::new([0u8; SECRET]);
        OsRng.fill_bytes(s.as_mut());
        Invite { drop: drop.into(), group: group.into(), secret: s }
    }

    /// `<drop> <group> <secret>`, the secret in 8 groups of 4 letters and digits
    /// (no 0, O, 1 or I, so it can be read aloud or typed from paper).
    pub fn line(&self) -> String {
        let mut bits = 0u32;
        let mut n = 0;
        let mut out = String::new();
        for &b in self.secret.iter() {
            bits = (bits << 8) | b as u32;
            n += 8;
            while n >= 5 {
                n -= 5;
                out.push(B32[((bits >> n) & 31) as usize] as char);
            }
        }
        let groups: Vec<String> = out.as_bytes().chunks(4).map(|c| String::from_utf8_lossy(c).into_owned()).collect();
        format!("{} {} {}", self.drop, self.group, groups.join("-"))
    }

    pub fn parse(line: &str) -> Result<Invite> {
        let bad = || Error::Roster("that is not a Quorum invite (expected: <drop> <group> <code>)".into());
        let w: Vec<&str> = line.split_whitespace().collect();
        let [drop, group, code] = w.as_slice() else { return Err(bad()) };
        let mut bits = 0u32;
        let mut n = 0;
        let mut out = Vec::new();
        for c in code.chars().filter(|c| *c != '-') {
            let v = B32.iter().position(|x| *x as char == c.to_ascii_uppercase()).ok_or_else(bad)? as u32;
            bits = (bits << 5) | v;
            n += 5;
            if n >= 8 {
                n -= 8;
                out.push((bits >> n) as u8);
            }
        }
        let secret: [u8; SECRET] = out.try_into().map_err(|_| bad())?;
        Ok(Invite { drop: drop.to_string(), group: group.to_string(), secret: Zeroizing::new(secret) })
    }

    fn key(&self) -> Zeroizing<[u8; 32]> {
        hkdf32(&Zeroizing::new([self.secret.as_slice(), self.group.as_bytes()].concat()), b"quorum/invite/key/v1")
    }

    fn host_box(&self) -> Mailbox {
        sha256(&[b"quorum/invite/host/v1|".as_slice(), self.secret.as_slice()].concat())
    }

    fn member_box(&self, sign_pub: &[u8]) -> Mailbox {
        sha256(&[b"quorum/invite/member/v1|".as_slice(), self.secret.as_slice(), sign_pub].concat())
    }
}

#[derive(Serialize, Deserialize)]
enum SetupMsg {
    Card(Card),
    Proposal(Roster),
    Signature { member: String, sig: String },
    Final(Roster),
}

/// A setup in progress, kept inside the encrypted vault.
#[derive(Clone, Serialize, Deserialize)]
pub struct PendingSetup {
    /// The invite line; it holds the secret, so it never leaves the vault.
    pub invite: String,
    pub host: bool,
    pub threshold: usize,
    pub expect: usize,
    pub cards: Vec<Card>,
    pub roster: Option<Roster>,
    /// "cards" | "review" | "signatures" (host); "proposal" | "review" | "final" (member)
    pub stage: String,
    pub created: u64,
    /// The epoch being set up: 1 for a new group, N+1 for new keys.
    #[serde(default = "one")]
    pub epoch: u64,
    /// Parts of messages that arrived in several frames: id -> (parts, total).
    #[serde(default)]
    pub parts: BTreeMap<String, (BTreeMap<u8, String>, u8)>,
}

/// Where a setup stands after a `step`.
#[derive(Debug)]
pub enum Status {
    /// Waiting for others: `have` of `want` `what`.
    Waiting { have: usize, want: usize, what: &'static str },
    /// A roster to check by voice, then `approve`.
    Review(Roster),
    /// Joined.
    Done(Roster),
}

fn put(c: &mut Conn, inv: &Invite, mb: &Mailbox, msg: &SetupMsg) -> Result<()> {
    let body = Zeroizing::new(serde_json::to_vec(msg)?);
    let mut id = [0u8; 8];
    OsRng.fill_bytes(&mut id);
    let pieces: Vec<&[u8]> = body.chunks(PART).collect();
    if pieces.len() > 255 {
        return Err(Error::Send("setup message too large".into()));
    }
    for (i, p) in pieces.iter().enumerate() {
        let pt = Zeroizing::new([id.as_slice(), &[i as u8, pieces.len() as u8], p].concat());
        let sealed = aead_seal(&inv.key(), &pt, mb);
        let mut payload = Vec::with_capacity(MAX_PAYLOAD);
        payload.extend_from_slice(&(sealed.len() as u32).to_le_bytes());
        payload.extend_from_slice(&sealed);
        let mut pad = vec![0u8; MAX_PAYLOAD - payload.len()];
        OsRng.fill_bytes(&mut pad);
        payload.extend_from_slice(&pad);
        c.put(mb, &payload)?;
    }
    Ok(())
}

/// Every whole message waiting in `mb`. Partial ones are kept in `p.parts`.
fn fetch(c: &mut Conn, inv: &Invite, mb: &Mailbox, p: &mut PendingSetup) -> Result<Vec<SetupMsg>> {
    let mut out = Vec::new();
    for _ in 0..1000 {
        let Some(f) = c.get(mb)? else { break };
        if f.len() < 4 {
            continue;
        }
        let n = u32::from_le_bytes(f[..4].try_into().unwrap()) as usize;
        let Some(sealed) = f.get(4..4 + n) else { continue };
        let Ok(pt) = aead_open(&inv.key(), sealed, mb) else { continue };
        if pt.len() < 10 || pt[9] == 0 || pt[8] >= pt[9] {
            continue;
        }
        let id = hex::encode(&pt[..8]);
        if !p.parts.contains_key(&id) && p.parts.len() >= 64 {
            continue;
        }
        let e = p.parts.entry(id.clone()).or_insert_with(|| (BTreeMap::new(), pt[9]));
        if e.1 != pt[9] {
            continue;
        }
        e.0.insert(pt[8], hex::encode(&pt[10..]));
        if e.0.len() == e.1 as usize {
            let (parts, _) = p.parts.remove(&id).unwrap();
            let mut body = Zeroizing::new(Vec::new());
            for h in parts.values() {
                body.extend_from_slice(&hex::decode(h).unwrap_or_default());
            }
            if let Ok(m) = serde_json::from_slice(&body) {
                out.push(m);
            }
        }
    }
    Ok(out)
}

fn one() -> u64 {
    1
}

fn my_sign_pub(v: &Vault, group: &str) -> Result<Vec<u8>> {
    SoftToken::new(v.group(group)?.keys.clone()).sign_public()
}

/// Start a group as its host. Returns the invite to send to each member.
pub fn host(v: &mut Vault, drop: &str, name: &str, members: usize, threshold: usize) -> Result<Invite> {
    if !(2..=crate::MAX_MEMBERS).contains(&members) || !(2..=members).contains(&threshold) {
        return Err(Error::Roster(format!("{members} members with threshold {threshold}: need 2 to {} members, threshold 2 to members", crate::MAX_MEMBERS)));
    }
    start_host(v, drop, &setup::group_id(name), members, threshold)
}

/// Move an existing group to new keys over the mailbox server, after a
/// freeze or as routine. Only members of the current epoch can take part;
/// one left out of an earlier epoch needs a new group for now.
pub fn rehost(v: &mut Vault, drop: &str, group: &str, members: usize, threshold: usize) -> Result<Invite> {
    if v.group(group)?.state.roster.is_none() {
        return Err(Error::Roster(format!("{group} has no roster yet; use invite for a new group")));
    }
    if !(2..=crate::MAX_MEMBERS).contains(&members) || !(2..=members).contains(&threshold) {
        return Err(Error::Roster(format!("{members} members with threshold {threshold}")));
    }
    start_host(v, drop, group, members, threshold)
}

fn start_host(v: &mut Vault, drop: &str, group: &str, members: usize, threshold: usize) -> Result<Invite> {
    if v.state.setups.contains_key(group) {
        return Err(Error::Roster(format!("a setup for {group} is already running; 'setup-cancel {group}' first")));
    }
    let group = group.to_string();
    let card = setup::make_card(v, &group)?;
    let epoch = card.epoch;
    let inv = Invite::new(drop, &group);
    v.state.setups.insert(
        group,
        PendingSetup {
            invite: inv.line(),
            host: true,
            threshold,
            expect: members,
            cards: vec![card],
            roster: None,
            stage: "cards".into(),
            created: now(),
            epoch,
            parts: BTreeMap::new(),
        },
    );
    v.save()?;
    Ok(inv)
}

/// Join a group from an invite line: make a card and send it to the host.
pub fn accept(v: &mut Vault, ep: &Endpoint, line: &str) -> Result<String> {
    let inv = Invite::parse(line)?;
    if v.state.setups.contains_key(&inv.group) {
        return Err(Error::Roster(format!("a setup for {} is already running on this stick", inv.group)));
    }
    // a new group, or new keys for one this stick is in (or was left out of)
    let card = setup::make_card(v, &inv.group)?;
    let epoch = card.epoch;
    let mut c = Conn::open(ep)?;
    put(&mut c, &inv, &inv.host_box(), &SetupMsg::Card(card))?;
    c.cover()?;
    v.state.setups.insert(
        inv.group.clone(),
        PendingSetup {
            invite: line.trim().into(),
            host: false,
            threshold: 0,
            expect: 0,
            cards: vec![],
            roster: None,
            stage: "proposal".into(),
            created: now(),
            epoch,
            parts: BTreeMap::new(),
        },
    );
    v.save()?;
    Ok(inv.group)
}

/// Fetch what has arrived for a setup and move it on as far as it can go
/// without a person checking the fingerprint.
pub fn step(v: &mut Vault, ep: &Endpoint, group: &str) -> Result<Status> {
    let mut p = v.state.setups.get(group).cloned().ok_or_else(|| Error::Roster(format!("no setup for {group}")))?;
    if now().saturating_sub(p.created) > INVITE_FOR {
        v.state.setups.remove(group);
        v.save()?;
        return Err(Error::Roster(format!("the invite for {group} has expired; start again")));
    }
    let inv = Invite::parse(&p.invite)?;
    let me = v.state.member.clone();
    let mut c = Conn::open(ep)?;
    let status = if p.host {
        let msgs = fetch(&mut c, &inv, &inv.host_box(), &mut p)?;
        match p.stage.as_str() {
            "cards" => {
                for m in msgs {
                    let SetupMsg::Card(card) = m else { continue };
                    let fresh = !p.cards.iter().any(|x| x.member == card.member || x.sign_pub == card.sign_pub);
                    if card.group == group && card.epoch == p.epoch && fresh && p.cards.len() < p.expect {
                        p.cards.push(card);
                    }
                }
                if p.cards.len() == p.expect {
                    let previous = v.group(group)?.state.roster.clone();
                    p.roster = Some(setup::propose(&p.cards, p.threshold, previous.as_ref())?);
                    p.stage = "review".into();
                    Status::Review(p.roster.clone().unwrap())
                } else {
                    Status::Waiting { have: p.cards.len(), want: p.expect, what: "cards" }
                }
            }
            "review" => Status::Review(p.roster.clone().unwrap()),
            _ => {
                let mut r = p.roster.clone().ok_or_else(|| Error::Roster("no roster".into()))?;
                let body = r.body();
                for m in msgs {
                    let SetupMsg::Signature { member, sig } = m else { continue };
                    let ok = r.members.get(&member).is_some_and(|mm| {
                        hex::decode(&sig).is_ok_and(|s| verify(&mm.sign_pub, &s, &body))
                    });
                    if ok {
                        r.signatures.insert(member, sig);
                    }
                }
                let (have, want) = (r.signatures.len(), r.members.len());
                p.roster = Some(r.clone());
                if have == want {
                    setup::join(v, &r)?;
                    for (id, m) in &r.members {
                        if *id != me {
                            put(&mut c, &inv, &inv.member_box(&m.sign_pub), &SetupMsg::Final(r.clone()))?;
                        }
                    }
                    v.state.setups.remove(group);
                    v.save()?;
                    let _ = c.cover();
                    return Ok(Status::Done(r));
                }
                Status::Waiting { have, want, what: "signatures" }
            }
        }
    } else {
        let mine = my_sign_pub(v, group)?;
        let msgs = fetch(&mut c, &inv, &inv.member_box(&mine), &mut p)?;
        for m in msgs {
            match (p.stage.as_str(), m) {
                ("proposal", SetupMsg::Proposal(r)) if r.group == group && r.epoch == p.epoch => {
                    p.roster = Some(r);
                    p.stage = "review".into();
                }
                ("final", SetupMsg::Final(r)) if r.group == group => {
                    // join checks every signature, this stick's own included
                    setup::join(v, &r)?;
                    v.state.setups.remove(group);
                    v.save()?;
                    let _ = c.cover();
                    return Ok(Status::Done(r));
                }
                _ => {}
            }
        }
        match p.stage.as_str() {
            "review" => Status::Review(p.roster.clone().unwrap()),
            "final" => Status::Waiting { have: 0, want: 1, what: "signed roster from the host" },
            _ => Status::Waiting { have: 0, want: 1, what: "roster from the host" },
        }
    };
    let _ = c.cover();
    v.state.setups.insert(group.into(), p);
    v.save()?;
    Ok(status)
}

/// The person has compared the fingerprint with everyone: sign and send.
pub fn approve(v: &mut Vault, ep: &Endpoint, group: &str) -> Result<()> {
    let mut p = v.state.setups.get(group).cloned().ok_or_else(|| Error::Roster(format!("no setup for {group}")))?;
    if p.stage != "review" {
        return Err(Error::Roster(format!("{group} has no roster to check yet")));
    }
    let inv = Invite::parse(&p.invite)?;
    let mut r = p.roster.clone().ok_or_else(|| Error::Roster("no roster".into()))?;
    setup::sign(v, &mut r)?;
    let me = v.state.member.clone();
    let mut c = Conn::open(ep)?;
    if p.host {
        for (id, m) in &r.members {
            if *id != me {
                put(&mut c, &inv, &inv.member_box(&m.sign_pub), &SetupMsg::Proposal(r.clone()))?;
            }
        }
        p.stage = "signatures".into();
    } else {
        let sig = r.signatures.get(&me).cloned().ok_or_else(|| Error::Roster("not signed".into()))?;
        put(&mut c, &inv, &inv.host_box(), &SetupMsg::Signature { member: me, sig })?;
        p.stage = "final".into();
    }
    let _ = c.cover();
    p.roster = Some(r);
    v.state.setups.insert(group.into(), p);
    v.save()
}

/// Drop a setup that is not wanted any more (or was not checked out right).
pub fn cancel(v: &mut Vault, group: &str) -> Result<()> {
    v.state.setups.remove(group);
    if v.group(group).is_ok_and(|g| g.state.roster.is_none()) {
        v.state.groups.remove(group);
    }
    v.save()
}
