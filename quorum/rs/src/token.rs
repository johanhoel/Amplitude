//! The key holder.
//!
//! `Token` is what the protocol needs from a member's keys. `SoftToken` keeps
//! them in memory, loaded from the encrypted vault on the USB stick. A
//! hardware backend (YubiKey 5.7+ / Nitrokey 3 over PIV or OpenPGP) would keep
//! Ed25519 and X25519 on the chip; no consumer token does ML-KEM yet, so that
//! half stays in the vault either way.

use ed25519_dalek::Signer;
use ml_kem::kem::Decapsulate;
use ml_kem::{EncodedSizeUser, KemCore, MlKem768};
use rand::{rngs::OsRng, RngCore};
use serde::{Deserialize, Serialize};
use std::cell::Cell;
use zeroize::{Zeroize, ZeroizeOnDrop, Zeroizing};

use crate::crypto::{EncPublic, MLKEM_CT};
use crate::{Error, Result};

pub trait Token {
    /// Plugged in and unlocked.
    fn present(&self) -> bool;
    fn sign_public(&self) -> Result<Vec<u8>>;
    fn enc_public(&self) -> Result<EncPublic>;
    fn sign(&self, data: &[u8]) -> Result<Vec<u8>>;
    /// X25519 with `eph`, ML-KEM decapsulation of `ct`: the two secrets, concatenated.
    fn decap(&self, eph: &[u8; 32], ct: &[u8]) -> Result<Zeroizing<Vec<u8>>>;
    /// New encryption keys; the old ones are overwritten.
    fn rotate(&mut self) -> Result<EncPublic>;
}

/// Secret key material, as stored inside the vault.
#[derive(Clone, Serialize, Deserialize, Zeroize, ZeroizeOnDrop)]
pub struct SoftKeys {
    #[serde(with = "hex::serde")]
    sign: Vec<u8>,
    #[serde(with = "hex::serde")]
    x25519: Vec<u8>,
    /// ML-KEM-768 seed (d | z); the key pair is regenerated from it.
    #[serde(with = "hex::serde")]
    mlkem_seed: Vec<u8>,
}

fn random(n: usize) -> Vec<u8> {
    let mut v = vec![0u8; n];
    OsRng.fill_bytes(&mut v);
    v
}

impl SoftKeys {
    pub fn generate() -> Self {
        SoftKeys { sign: random(32), x25519: random(32), mlkem_seed: random(64) }
    }

    /// Same identity key, new encryption keys: what a member brings to the next epoch.
    pub fn with_new_encryption_keys(&self) -> Self {
        SoftKeys { sign: self.sign.clone(), x25519: random(32), mlkem_seed: random(64) }
    }

    fn signing(&self) -> ed25519_dalek::SigningKey {
        ed25519_dalek::SigningKey::from_bytes(self.sign.as_slice().try_into().unwrap())
    }

    fn x(&self) -> x25519_dalek::StaticSecret {
        x25519_dalek::StaticSecret::from(<[u8; 32]>::try_from(self.x25519.as_slice()).unwrap())
    }

    fn mlkem(&self) -> (<MlKem768 as KemCore>::DecapsulationKey, <MlKem768 as KemCore>::EncapsulationKey) {
        let d = ml_kem::B32::try_from(&self.mlkem_seed[..32]).unwrap();
        let z = ml_kem::B32::try_from(&self.mlkem_seed[32..]).unwrap();
        MlKem768::generate_deterministic(&d, &z)
    }
}

pub struct SoftToken {
    keys: SoftKeys,
    connected: Cell<bool>,
}

impl SoftToken {
    pub fn new(keys: SoftKeys) -> Self {
        SoftToken { keys, connected: Cell::new(true) }
    }

    pub fn generate() -> Self {
        Self::new(SoftKeys::generate())
    }

    pub fn keys(&self) -> &SoftKeys {
        &self.keys
    }

    /// For tests and simulations: pull the stick out or put it back.
    pub fn set_connected(&self, on: bool) {
        self.connected.set(on)
    }

    fn require(&self) -> Result<()> {
        if self.connected.get() {
            Ok(())
        } else {
            Err(Error::Token("token is not connected".into()))
        }
    }
}

impl Token for SoftToken {
    fn present(&self) -> bool {
        self.connected.get()
    }

    fn sign_public(&self) -> Result<Vec<u8>> {
        self.require()?;
        Ok(self.keys.signing().verifying_key().to_bytes().to_vec())
    }

    fn enc_public(&self) -> Result<EncPublic> {
        self.require()?;
        let x = x25519_dalek::PublicKey::from(&self.keys.x());
        Ok(EncPublic { x25519: x.as_bytes().to_vec(), mlkem: self.keys.mlkem().1.as_bytes().to_vec() })
    }

    fn sign(&self, data: &[u8]) -> Result<Vec<u8>> {
        self.require()?;
        Ok(self.keys.signing().sign(data).to_bytes().to_vec())
    }

    fn decap(&self, eph: &[u8; 32], ct: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
        self.require()?;
        if ct.len() != MLKEM_CT {
            return Err(Error::Crypto("bad ML-KEM ciphertext length"));
        }
        let ss1 = self.keys.x().diffie_hellman(&x25519_dalek::PublicKey::from(*eph));
        if !ss1.was_contributory() {
            return Err(Error::Crypto("X25519 key of low order"));
        }
        let ct = ml_kem::Ciphertext::<MlKem768>::try_from(ct).map_err(|_| Error::Crypto("bad ML-KEM ciphertext"))?;
        let ss2 = self.keys.mlkem().0.decapsulate(&ct).map_err(|_| Error::Crypto("ML-KEM failed"))?;
        Ok(Zeroizing::new([ss1.as_bytes().as_slice(), ss2.as_slice()].concat()))
    }

    fn rotate(&mut self) -> Result<EncPublic> {
        self.require()?;
        self.keys.x25519.zeroize();
        self.keys.mlkem_seed.zeroize();
        self.keys.x25519 = random(32);
        self.keys.mlkem_seed = random(64);
        self.enc_public()
    }
}
