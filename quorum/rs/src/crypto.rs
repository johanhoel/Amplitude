//! HKDF-SHA256, XChaCha20-Poly1305, and the hybrid seal.
//!
//! The seal encrypts to one member's encryption key with both X25519 and
//! ML-KEM-768 and feeds both shared secrets into HKDF. Reading it needs both
//! private keys, so it holds as long as either X25519 or ML-KEM holds: a
//! recording made today stays closed when quantum computers break X25519.

use chacha20poly1305::{
    aead::{Aead, KeyInit, Payload},
    XChaCha20Poly1305, XNonce,
};
use hkdf::Hkdf;
use ml_kem::kem::Encapsulate;
use ml_kem::{EncodedSizeUser, KemCore, MlKem768};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use zeroize::Zeroizing;

use crate::token::Token;
use crate::{Error, Result};

pub type MlKemEk = <MlKem768 as KemCore>::EncapsulationKey;
pub const MLKEM_CT: usize = 1088;
pub const SEAL_OVERHEAD: usize = 32 + MLKEM_CT + 24 + 16;

pub fn hkdf32(ikm: &[u8], info: &[u8]) -> Zeroizing<[u8; 32]> {
    let mut out = Zeroizing::new([0u8; 32]);
    Hkdf::<Sha256>::new(None, ikm).expand(info, out.as_mut()).expect("32 bytes is a valid length");
    out
}

pub fn sha256(data: &[u8]) -> [u8; 32] {
    Sha256::digest(data).into()
}

pub fn sha256_hex(data: &[u8]) -> String {
    hex::encode(sha256(data))
}

/// nonce (24) | ciphertext+tag
pub fn aead_seal(key: &[u8; 32], pt: &[u8], aad: &[u8]) -> Vec<u8> {
    let mut nonce = [0u8; 24];
    OsRng.fill_bytes(&mut nonce);
    let ct = XChaCha20Poly1305::new(key.into())
        .encrypt(XNonce::from_slice(&nonce), Payload { msg: pt, aad })
        .expect("encryption does not fail");
    [nonce.as_slice(), &ct].concat()
}

pub fn aead_open(key: &[u8; 32], blob: &[u8], aad: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    if blob.len() < 24 + 16 {
        return Err(Error::Crypto("ciphertext too short"));
    }
    XChaCha20Poly1305::new(key.into())
        .decrypt(XNonce::from_slice(&blob[..24]), Payload { msg: &blob[24..], aad })
        .map(Zeroizing::new)
        .map_err(|_| Error::Crypto("decryption failed"))
}

/// A member's public encryption key: both halves of the hybrid.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct EncPublic {
    #[serde(with = "hex::serde")]
    pub x25519: Vec<u8>,
    #[serde(with = "hex::serde")]
    pub mlkem: Vec<u8>,
}

impl EncPublic {
    fn x(&self) -> Result<x25519_dalek::PublicKey> {
        let b: [u8; 32] = self.x25519.as_slice().try_into().map_err(|_| Error::Crypto("bad X25519 key"))?;
        Ok(x25519_dalek::PublicKey::from(b))
    }

    fn ek(&self) -> Result<MlKemEk> {
        let enc = ml_kem::Encoded::<MlKemEk>::try_from(self.mlkem.as_slice())
            .map_err(|_| Error::Crypto("bad ML-KEM key"))?;
        Ok(MlKemEk::from_bytes(&enc))
    }

    fn binding(&self) -> Vec<u8> {
        [self.x25519.as_slice(), &sha256(&self.mlkem)].concat()
    }
}

/// Hybrid key encapsulation to `to`. Returns (eph_pub | mlkem_ct, combined secret).
pub fn encap(to: &EncPublic, label: &[u8]) -> Result<(Vec<u8>, Zeroizing<[u8; 32]>)> {
    let eph = x25519_dalek::EphemeralSecret::random_from_rng(OsRng);
    let eph_pub = x25519_dalek::PublicKey::from(&eph);
    let ss1 = eph.diffie_hellman(&to.x()?);
    if !ss1.was_contributory() {
        return Err(Error::Crypto("X25519 key of low order"));
    }
    let (ct, ss2) = to.ek()?.encapsulate(&mut OsRng).map_err(|_| Error::Crypto("ML-KEM failed"))?;
    let header = [eph_pub.as_bytes().as_slice(), ct.as_slice()].concat();
    let ikm = Zeroizing::new([ss1.as_bytes().as_slice(), ss2.as_slice()].concat());
    let key = hkdf32(&ikm, &[label, &header, &to.binding()].concat());
    Ok((header, key))
}

/// The other side of `encap`, run on the token.
pub fn decap(tok: &dyn Token, header: &[u8], label: &[u8]) -> Result<Zeroizing<[u8; 32]>> {
    if header.len() != 32 + MLKEM_CT {
        return Err(Error::Crypto("bad encapsulation length"));
    }
    let ikm = tok.decap(header[..32].try_into().unwrap(), &header[32..])?;
    Ok(hkdf32(&ikm, &[label, header, &tok.enc_public()?.binding()].concat()))
}

pub fn seal(to: &EncPublic, pt: &[u8], aad: &[u8], label: &[u8]) -> Result<Vec<u8>> {
    let (header, key) = encap(to, label)?;
    Ok([header, aead_seal(&key, pt, aad)].concat())
}

pub fn unseal(tok: &dyn Token, blob: &[u8], aad: &[u8], label: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    if blob.len() < SEAL_OVERHEAD {
        return Err(Error::Crypto("sealed blob too short"));
    }
    let (header, body) = blob.split_at(32 + MLKEM_CT);
    let key = decap(tok, header, label)?;
    aead_open(&key, body, aad)
}

pub fn verify(sign_pub: &[u8], sig: &[u8], data: &[u8]) -> bool {
    let (Ok(pk), Ok(sig)) = (<[u8; 32]>::try_from(sign_pub), <[u8; 64]>::try_from(sig)) else {
        return false;
    };
    match ed25519_dalek::VerifyingKey::from_bytes(&pk) {
        Ok(vk) => vk.verify_strict(data, &ed25519_dalek::Signature::from_bytes(&sig)).is_ok(),
        Err(_) => false,
    }
}
