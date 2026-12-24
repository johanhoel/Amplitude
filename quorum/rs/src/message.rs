//! One message from A to B.
//!
//! 1. A draws a 32-byte secret S and runs the hybrid encapsulation to B's key,
//!    giving P. The message key is HKDF(S | P).
//! 2. The ciphertext is cut into pieces of random length. Each piece goes
//!    through `relays - threshold + 1` relays; the signed header carries a
//!    SHA-256 of every piece.
//! 3. S is split with Shamir, one share per online relay, `threshold` needed.
//!    Each share is sealed to that relay's key.
//! 4. A relay checks the header, opens its share with its token, re-seals it
//!    to B and signs what it forwards.
//! 5. B rebuilds S from `threshold` shares and P with its own token.
//!
//! No relay, and no group of relays, can read the message: P needs B's token.

use rand::seq::SliceRandom;
use rand::{rngs::OsRng, Rng, RngCore};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, BTreeSet};

use crate::crypto::{aead_open, aead_seal, decap, encap, hkdf32, seal, sha256_hex, unseal, verify};
use crate::roster::Roster;
use crate::shamir;
use crate::token::Token;
use crate::{Error, Result};

const LABEL_PAIR: &[u8] = b"quorum/pair/v2";
const LABEL_SHARE: &[u8] = b"quorum/share/v2";
const LABEL_FWD: &[u8] = b"quorum/fwd/v2";
const LABEL_MSG: &[u8] = b"quorum/msg/v2";

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct Header {
    pub v: u32,
    pub group: String,
    pub epoch: u64,
    pub id: String,
    pub from: String,
    pub to: String,
    pub threshold: usize,
    pub relays: Vec<String>,
    /// hybrid encapsulation to B: eph X25519 | ML-KEM ciphertext
    pub pair: String,
    pub chunks: Vec<String>,
}

#[derive(Clone, Debug)]
pub struct ShareOut {
    pub relay: String,
    pub header: Vec<u8>,
    pub sig: Vec<u8>,
    pub blob: Vec<u8>,
}

#[derive(Clone, Debug)]
pub struct ChunkOut {
    pub relay: String,
    pub id: String,
    pub to: String,
    pub index: usize,
    pub data: Vec<u8>,
}

#[derive(Clone, Debug)]
pub struct Forwarded {
    pub relay: String,
    pub header: Vec<u8>,
    pub sig: Vec<u8>,
    pub blob: Vec<u8>,
    pub relay_sig: Vec<u8>,
}

pub struct Outgoing {
    pub id: String,
    pub shares: Vec<ShareOut>,
    pub chunks: Vec<ChunkOut>,
}

fn message_key(secret: &[u8], pair: &[u8; 32], id: &str) -> zeroize::Zeroizing<[u8; 32]> {
    hkdf32(&[secret, pair.as_slice()].concat(), &[LABEL_MSG, id.as_bytes()].concat())
}

fn message_aad(h: &Header) -> Vec<u8> {
    format!("{}|{}|{}|{}|{}", h.group, h.epoch, h.id, h.from, h.to).into_bytes()
}

fn random_cut(data: &[u8], max_pieces: usize) -> Vec<Vec<u8>> {
    let mut rng = OsRng;
    let pieces = rng.gen_range(3..=8).min(max_pieces).min(data.len() / 4).max(2);
    let mut cuts: Vec<usize> = rand::seq::index::sample(&mut rng, data.len() - 1, pieces - 1)
        .into_iter()
        .map(|c| c + 1)
        .collect();
    cuts.sort();
    let mut out = Vec::new();
    let mut start = 0;
    for c in cuts.into_iter().chain([data.len()]) {
        out.push(data[start..c].to_vec());
        start = c;
    }
    out
}

pub fn send(tok: &dyn Token, me: &str, r: &Roster, to: &str, online: &BTreeSet<String>, text: &[u8]) -> Result<Outgoing> {
    let connected = r.members.keys().filter(|m| online.contains(*m)).count();
    if connected < r.threshold {
        return Err(Error::QuorumLost(format!("only {connected} of {} tokens connected", r.threshold)));
    }
    let recipient = r.members.get(to).ok_or_else(|| Error::Send(format!("{to} is not in epoch {}", r.epoch)))?;
    if !recipient.role.is_person() {
        return Err(Error::Send(format!("{to} is a relay box and cannot receive messages")));
    }
    if !r.members.get(me).is_some_and(|m| m.role.is_person()) {
        return Err(Error::Send("a relay box cannot send messages".into()));
    }
    let mut relays: Vec<String> =
        r.members.keys().filter(|m| *m != me && *m != to && online.contains(*m)).cloned().collect();
    if relays.len() < r.threshold {
        return Err(Error::Send(format!("{} relays online, a message needs {}", relays.len(), r.threshold)));
    }
    relays.shuffle(&mut OsRng);

    let mut idb = [0u8; 12];
    OsRng.fill_bytes(&mut idb);
    let id = hex::encode(idb);
    let mut secret = zeroize::Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(secret.as_mut());
    let (pair_hdr, pair) = encap(&recipient.enc_pub, LABEL_PAIR)?;
    let key = message_key(secret.as_ref(), &pair, &id);

    let mut h = Header {
        v: 2,
        group: r.group.clone(),
        epoch: r.epoch,
        id: id.clone(),
        from: me.into(),
        to: to.into(),
        threshold: r.threshold,
        relays: relays.clone(),
        pair: hex::encode(&pair_hdr),
        chunks: vec![],
    };
    let ct = aead_seal(&key, text, &message_aad(&h));
    let pieces = random_cut(&ct, relays.len());
    h.chunks = pieces.iter().map(|c| sha256_hex(c)).collect();
    let hb = serde_json::to_vec(&h)?;
    let sig = tok.sign(&hb)?;

    let mut shares = Vec::new();
    for (relay, (x, y)) in relays.iter().zip(shamir::split(secret.as_ref(), relays.len(), r.threshold)) {
        let pt = [vec![x], y].concat();
        shares.push(ShareOut {
            relay: relay.clone(),
            header: hb.clone(),
            sig: sig.clone(),
            blob: seal(&r.members[relay].enc_pub, &pt, &hb, LABEL_SHARE)?,
        });
    }
    let copies = relays.len() - r.threshold + 1;
    let mut chunks = Vec::new();
    for (index, data) in pieces.into_iter().enumerate() {
        for relay in relays.choose_multiple(&mut OsRng, copies) {
            chunks.push(ChunkOut { relay: relay.clone(), id: id.clone(), to: to.into(), index, data: data.clone() });
        }
    }
    Ok(Outgoing { id, shares, chunks })
}

/// The first characters of a message id, for error text. Never panics.
fn tag(id: &str) -> &str {
    id.get(..8).unwrap_or("?")
}

/// Check the sender's signature and the epoch. Shared by relays and recipients.
/// Everything here runs on data from the network, so nothing may panic.
pub fn check_header(r: &Roster, frozen: bool, hb: &[u8], sig: &[u8]) -> Result<Header> {
    let h: Header = serde_json::from_slice(hb).map_err(|_| Error::Rejected("unreadable header".into()))?;
    if h.group != r.group || h.epoch != r.epoch {
        return Err(Error::Rejected(format!("msg {}: epoch {}, current is {}", tag(&h.id), h.epoch, r.epoch)));
    }
    if frozen {
        return Err(Error::Rejected(format!("msg {}: epoch {} is frozen", tag(&h.id), r.epoch)));
    }
    let sender = r.members.get(&h.from).ok_or_else(|| Error::Rejected("unknown sender".into()))?;
    if !verify(&sender.sign_pub, sig, hb) {
        return Err(Error::Rejected(format!("msg {}: bad sender signature", tag(&h.id))));
    }
    // Signed by a member, but that member could still be lying: check the shape.
    let distinct: BTreeSet<&String> = h.relays.iter().collect();
    let shape_ok = h.threshold == r.threshold
        && h.id.len() == 24
        && h.id.bytes().all(|b| b.is_ascii_hexdigit())
        && r.members.get(&h.to).is_some_and(|m| m.role.is_person())
        && sender.role.is_person()
        && h.to != h.from
        && distinct.len() == h.relays.len()
        && h.relays.len() >= h.threshold
        && h.relays.len() < 255
        && h.relays.iter().all(|x| r.members.contains_key(x) && *x != h.from && *x != h.to)
        && (2..=16).contains(&h.chunks.len());
    if !shape_ok {
        return Err(Error::Rejected(format!("msg {}: malformed header", tag(&h.id))));
    }
    Ok(h)
}

pub fn relay(tok: &dyn Token, me: &str, r: &Roster, frozen: bool, s: &ShareOut) -> Result<Forwarded> {
    let h = check_header(r, frozen, &s.header, &s.sig)?;
    if !h.relays.iter().any(|x| x == me) {
        return Err(Error::Rejected("not a relay for this message".into()));
    }
    let share = unseal(tok, &s.blob, &s.header, LABEL_SHARE)?;
    let to = r.members.get(&h.to).ok_or_else(|| Error::Rejected("recipient not in roster".into()))?;
    let aad = [s.header.as_slice(), me.as_bytes()].concat();
    let blob = seal(&to.enc_pub, &share, &aad, LABEL_FWD)?;
    let relay_sig = tok.sign(&[aad.as_slice(), &blob].concat())?;
    Ok(Forwarded { relay: me.into(), header: s.header.clone(), sig: s.sig.clone(), blob, relay_sig })
}

/// Different signed headers seen under one message id (a member may reuse
/// someone else's id to spoil it); each is tried on its own.
const MAX_HEADERS: usize = 4;
/// Chunks waiting for their header. Real messages have at most 16 pieces,
/// each sent through at most 9 relays.
const MAX_LOOSE: usize = 160;

struct Candidate {
    header: Header,
    shares: BTreeMap<String, (u8, Vec<u8>)>,
}

/// What B holds for one message id until it can open it.
#[derive(Default)]
pub struct Collector {
    cands: BTreeMap<String, Candidate>,
    loose: Vec<(usize, Vec<u8>)>,
    opened_from: Option<String>,
}

impl Collector {
    pub fn add_share(&mut self, tok: &dyn Token, me: &str, r: &Roster, frozen: bool, f: &Forwarded) -> Result<()> {
        let h = check_header(r, frozen, &f.header, &f.sig)?;
        if h.to != me {
            return Err(Error::Rejected("not addressed to me".into()));
        }
        let m = r.members.get(&f.relay).ok_or_else(|| Error::Rejected("unknown relay".into()))?;
        let aad = [f.header.as_slice(), f.relay.as_bytes()].concat();
        let pos = h.relays.iter().position(|x| *x == f.relay);
        let Some(pos) = pos.filter(|_| verify(&m.sign_pub, &f.relay_sig, &[aad.as_slice(), &f.blob].concat())) else {
            return Err(Error::Rejected(format!("a share claiming to be from {}", f.relay)));
        };
        let share = unseal(tok, &f.blob, &aad, LABEL_FWD)?;
        // The x of each share is fixed by the relay's place in the signed header,
        // so a relay cannot pick a duplicate or zero x to block the others.
        if share.len() != 33 || share[0] as usize != pos + 1 {
            return Err(Error::Rejected(format!("a bad share from {}", f.relay)));
        }
        let key = sha256_hex(&f.header);
        if !self.cands.contains_key(&key) && self.cands.len() >= MAX_HEADERS {
            return Err(Error::Rejected(format!("msg {}: too many headers", tag(&h.id))));
        }
        let c = self.cands.entry(key).or_insert_with(|| Candidate { header: h, shares: BTreeMap::new() });
        c.shares.insert(f.relay.clone(), (share[0], share[1..].to_vec()));
        Ok(())
    }

    /// The sender: of the header that opened, else of the first header seen.
    pub fn sender(&self) -> Option<&str> {
        self.opened_from.as_deref().or_else(|| self.cands.values().next().map(|c| c.header.from.as_str()))
    }

    pub fn add_chunk(&mut self, index: usize, data: Vec<u8>) {
        if self.loose.len() < MAX_LOOSE {
            self.loose.push((index, data));
        }
    }

    /// Ok(None): not enough yet. Ok(Some(text)): opened.
    pub fn try_open(&mut self, tok: &dyn Token) -> Result<Option<zeroize::Zeroizing<Vec<u8>>>> {
        for c in self.cands.values() {
            let h = &c.header;
            if c.shares.len() < h.threshold {
                continue;
            }
            let mut chunks: BTreeMap<usize, &[u8]> = BTreeMap::new();
            for (i, data) in &self.loose {
                if h.chunks.get(*i).is_some_and(|want| *want == sha256_hex(data)) {
                    chunks.insert(*i, data);
                }
            }
            if chunks.len() < h.chunks.len() {
                continue;
            }
            let ct: Vec<u8> = chunks.values().flat_map(|d| d.iter().copied()).collect();
            let Ok(pair_hdr) = hex::decode(&h.pair) else { continue };
            let Ok(pair) = decap(tok, &pair_hdr, LABEL_PAIR) else { continue };
            let shares: Vec<(u8, Vec<u8>)> = c.shares.values().cloned().collect();
            // Every threshold-sized subset, so lying relays cannot block the message.
            for subset in combinations(shares.len(), h.threshold) {
                let pick: Vec<(u8, Vec<u8>)> = subset.iter().map(|&i| shares[i].clone()).collect();
                let Ok(secret) = shamir::combine(&pick).map(zeroize::Zeroizing::new) else { continue };
                if let Ok(text) = aead_open(&message_key(&secret, &pair, &h.id), &ct, &message_aad(h)) {
                    self.opened_from = Some(h.from.clone());
                    return Ok(Some(text));
                }
            }
        }
        Ok(None)
    }
}

fn combinations(n: usize, k: usize) -> Vec<Vec<usize>> {
    let mut out = Vec::new();
    let mut idx: Vec<usize> = (0..k).collect();
    loop {
        out.push(idx.clone());
        let mut i = k;
        while i > 0 && idx[i - 1] == n - k + i - 1 {
            i -= 1;
        }
        if i == 0 {
            return out;
        }
        idx[i - 1] += 1;
        for j in i..k {
            idx[j] = idx[j - 1] + 1;
        }
    }
}
