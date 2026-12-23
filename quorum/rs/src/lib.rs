//! Quorum: group messaging where every message needs 5 of N hardware keys,
//! and everything on a member's USB stick is encrypted behind a start password.
//!
//! Modules, bottom up:
//!   shamir   k-of-n secret sharing over GF(256)
//!   crypto   HKDF, XChaCha20-Poly1305, and the hybrid X25519 + ML-KEM-768 seal
//!   token    the key holder: signs, decapsulates, rotates
//!   roster   members, epoch, threshold, and the rule for a valid next epoch
//!   group    freeze below threshold, rekey
//!   message  send, relay, collect and open one message
//!   kill     the per-group kill switch
//!   setup    group setup and new keys, in person, with cards
//!   vault    the encrypted file on the USB stick
//!   factor   the YubiKey second factor (via ykman)
//!   wire     packets and 16 KiB frames
//!   server   the mailbox server ("drop"), run behind a Tor onion service
//!   net      Tor SOCKS client and the node: send, relay, collect, heartbeats, freeze, kill

pub mod crypto;
pub mod factor;
pub mod group;
pub mod kill;
pub mod message;
pub mod net;
pub mod remote;
pub mod roster;
pub mod server;
pub mod setup;
pub mod shamir;
pub mod token;
pub mod vault;
pub mod wire;

pub const MAX_MEMBERS: usize = 10;
pub const DEFAULT_THRESHOLD: usize = 5;

#[derive(Debug, thiserror::Error)]
pub enum Error {
    #[error("{0}")]
    Crypto(&'static str),
    #[error("token: {0}")]
    Token(String),
    #[error("roster: {0}")]
    Roster(String),
    #[error("quorum lost: {0}")]
    QuorumLost(String),
    #[error("cannot send: {0}")]
    Send(String),
    #[error("rejected: {0}")]
    Rejected(String),
    #[error("wrong start password, or the stick's data is damaged")]
    WrongPassword,
    #[error("vault: {0}")]
    Vault(String),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error(transparent)]
    Json(#[from] serde_json::Error),
}

pub type Result<T> = std::result::Result<T, Error>;
