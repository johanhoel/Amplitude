//! What travels between members, and how it is packed for the mailbox server.
//!
//! Every packet is one 16 KiB frame: the payload is sealed to the recipient
//! (hybrid X25519 + ML-KEM) and padded with random bytes. The server sees a
//! mailbox id and 16 KiB of noise, the same for a message, a relay share, a
//! heartbeat, a kill order or cover traffic.
//!
//! Mailbox ids are derived from the group, the epoch and the recipient's
//! identity key, so they change at every rekey and mean nothing to the server.
//! They stay put when a member's rotating encryption key changes.

use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};

use crate::crypto::{seal, sha256, unseal, EncPublic};
use crate::kill::KillOrder;
use crate::roster::Roster;
use crate::token::Token;
use crate::{Error, Result};

pub const FRAME: usize = 16 * 1024;
/// Request: op (1) | mailbox (32) | length (4) | payload. Response: status (1) | length (4) | payload.
pub const REQ_HEAD: usize = 1 + 32 + 4;
pub const RESP_HEAD: usize = 1 + 4;
pub const MAX_PAYLOAD: usize = FRAME - REQ_HEAD;
const LABEL_WIRE: &[u8] = b"quorum/wire/v1";

pub const OP_PUT: u8 = 1;
pub const OP_GET: u8 = 2;
pub const OP_COVER: u8 = 3;
pub const ST_OK: u8 = 0;
pub const ST_EMPTY: u8 = 1;
pub const ST_FULL: u8 = 2;
pub const ST_BAD: u8 = 3;

pub type Mailbox = [u8; 32];

#[derive(Clone, Debug, Serialize, Deserialize)]
pub enum Wire {
    /// "I am here", plus the sender's current rotating key and its number.
    Alive { group: String, epoch: u64, from: String, at: u64, seq: u64, key: EncPublic, sig: String },
    Share { relay: String, header: String, sig: String, blob: String },
    Fwd { relay: String, header: String, sig: String, blob: String, relay_sig: String },
    Chunk { id: String, to: String, index: usize, data: String },
    ChunkFwd { id: String, index: usize, data: String },
    Kill(KillOrder),
    /// A frame that means nothing, sent to a message's recipient so the
    /// server sees every online member but the sender receive one.
    Pad,
}

pub fn mailbox(group: &str, epoch: u64, sign_pub: &[u8]) -> Mailbox {
    sha256(&[b"quorum/mailbox/v2|".as_slice(), group.as_bytes(), b"|", &epoch.to_le_bytes(), sign_pub].concat())
}

pub fn mailbox_of(r: &Roster, member: &str) -> Result<Mailbox> {
    let m = r.members.get(member).ok_or_else(|| Error::Send(format!("{member} is not in {} epoch {}", r.group, r.epoch)))?;
    Ok(mailbox(&r.group, r.epoch, &m.sign_pub))
}

/// Seal a Wire message to `to` and pad it to the frame payload size.
pub fn pack(to: &EncPublic, w: &Wire) -> Result<Vec<u8>> {
    let inner = serde_json::to_vec(w)?;
    let sealed = seal(to, &inner, b"", LABEL_WIRE)?;
    if 4 + sealed.len() > MAX_PAYLOAD {
        return Err(Error::Send(format!("packet of {} bytes does not fit a {} KiB frame", sealed.len(), FRAME / 1024)));
    }
    let mut out = Vec::with_capacity(MAX_PAYLOAD);
    out.extend_from_slice(&(sealed.len() as u32).to_le_bytes());
    out.extend_from_slice(&sealed);
    let mut pad = vec![0u8; MAX_PAYLOAD - out.len()];
    OsRng.fill_bytes(&mut pad);
    out.extend_from_slice(&pad);
    Ok(out)
}

pub fn unpack(tok: &dyn Token, payload: &[u8]) -> Result<Wire> {
    if payload.len() < 4 {
        return Err(Error::Rejected("short packet".into()));
    }
    let n = u32::from_le_bytes(payload[..4].try_into().unwrap()) as usize;
    if 4 + n > payload.len() {
        return Err(Error::Rejected("bad packet length".into()));
    }
    let inner = unseal(tok, &payload[4..4 + n], b"", LABEL_WIRE)?;
    Ok(serde_json::from_slice(&inner)?)
}

/// Fixed-size request frame with random padding.
pub fn request(op: u8, mb: &Mailbox, payload: &[u8]) -> Vec<u8> {
    let mut f = vec![0u8; FRAME];
    OsRng.fill_bytes(&mut f);
    f[0] = op;
    f[1..33].copy_from_slice(mb);
    let n = payload.len().min(MAX_PAYLOAD);
    f[33..37].copy_from_slice(&(n as u32).to_le_bytes());
    f[REQ_HEAD..REQ_HEAD + n].copy_from_slice(&payload[..n]);
    f
}

pub fn response(status: u8, payload: &[u8]) -> Vec<u8> {
    let mut f = vec![0u8; FRAME];
    OsRng.fill_bytes(&mut f);
    f[0] = status;
    let n = payload.len().min(FRAME - RESP_HEAD);
    f[1..5].copy_from_slice(&(n as u32).to_le_bytes());
    f[RESP_HEAD..RESP_HEAD + n].copy_from_slice(&payload[..n]);
    f
}

pub fn read_len(f: &[u8], at: usize) -> usize {
    u32::from_le_bytes(f[at..at + 4].try_into().unwrap()) as usize
}
