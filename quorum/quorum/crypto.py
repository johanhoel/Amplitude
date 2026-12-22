"""The primitives: X25519, HKDF-SHA256, AES-256-GCM, Ed25519 (via the token)."""

import hashlib
import json
import os

from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

RAW = serialization.Encoding.Raw
RAW_PUB = serialization.PublicFormat.Raw
RAW_PRIV = serialization.PrivateFormat.Raw
NO_ENC = serialization.NoEncryption()


def hkdf(ikm: bytes, info: bytes, length: int = 32) -> bytes:
    return HKDF(hashes.SHA256(), length, salt=None, info=info).derive(ikm)


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def canonical(obj) -> bytes:
    return json.dumps(obj, sort_keys=True, separators=(",", ":")).encode()


def x25519_pub(priv: X25519PrivateKey) -> bytes:
    return priv.public_key().public_bytes(RAW, RAW_PUB)


def verify(sign_pub: bytes, sig: bytes, data: bytes) -> bool:
    try:
        Ed25519PublicKey.from_public_bytes(sign_pub).verify(sig, data)
        return True
    except Exception:
        return False


def seal(recipient_pub: bytes, plaintext: bytes, aad: bytes, label: bytes) -> bytes:
    """Encrypt to one X25519 public key (ephemeral-static ECDH). Output: eph_pub | nonce | ct."""
    eph = X25519PrivateKey.generate()
    eph_pub = x25519_pub(eph)
    shared = eph.exchange(X25519PublicKey.from_public_bytes(recipient_pub))
    key = hkdf(shared, label + eph_pub + recipient_pub)
    nonce = os.urandom(12)
    return eph_pub + nonce + AESGCM(key).encrypt(nonce, plaintext, aad)


def unseal(token, blob: bytes, aad: bytes, label: bytes) -> bytes:
    """Open a seal() blob. The ECDH runs on the token, so the token must be plugged in."""
    eph_pub, nonce, ct = blob[:32], blob[32:44], blob[44:]
    shared = token.dh(eph_pub)
    key = hkdf(shared, label + eph_pub + token.enc_public())
    return AESGCM(key).decrypt(nonce, ct, aad)
