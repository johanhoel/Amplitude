"""The hardware key: a USB stick that holds a device's private keys.

FileToken keeps both private keys in one file on the stick, encrypted with
a PIN (scrypt + AES-256-GCM). Every private-key operation first checks that
the stick is still mounted; pull the stick and the keys are dropped from
memory and every operation raises TokenRemoved.

Two keys per token:
  sign  Ed25519, the device's identity. Kept for the life of the token.
  enc   X25519, what shares are encrypted to. Replaced at every rekey.

FileToken is the stand-in for a smart-card token (YubiKey 5.7+, Nitrokey 3)
where the private keys never leave the chip. The class surface (present,
sign, dh, rotate) is what a PKCS#11 / OpenPGP-card backend has to provide.
"""

import json
import os
import secrets
from pathlib import Path

from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from cryptography.hazmat.primitives.asymmetric.x25519 import X25519PrivateKey, X25519PublicKey
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt

from .crypto import NO_ENC, RAW, RAW_PRIV, RAW_PUB

TOKEN_FILE = "quorum-token.json"


class TokenError(Exception):
    pass


class TokenRemoved(TokenError):
    pass


def _kek(pin: str, salt: bytes) -> bytes:
    return Scrypt(salt=salt, length=32, n=2**14, r=8, p=1).derive(pin.encode())


class FileToken:
    def __init__(self, mount):
        self.mount = Path(mount)
        self._sign = None
        self._enc = None
        self._key = None
        self._meta = None

    @property
    def path(self) -> Path:
        return self.mount / TOKEN_FILE

    # ---- setup -------------------------------------------------------------

    @classmethod
    def init(cls, mount, pin: str, serial: str | None = None) -> "FileToken":
        """Write a new token to an empty stick. Refuses to overwrite one."""
        tok = cls(mount)
        if tok.path.exists():
            raise TokenError(f"{tok.path} already holds a token")
        if len(pin) < 6:
            raise TokenError("PIN must be at least 6 characters")
        tok.mount.mkdir(parents=True, exist_ok=True)
        salt = secrets.token_bytes(16)
        tok._key = _kek(pin, salt)
        tok._sign = Ed25519PrivateKey.generate()
        tok._enc = X25519PrivateKey.generate()
        tok._meta = {"version": 1, "serial": serial or secrets.token_hex(4), "salt": salt.hex()}
        tok._write()
        return tok

    def unlock(self, pin: str) -> None:
        if not self.present():
            raise TokenRemoved(f"no token at {self.mount}")
        meta = json.loads(self.path.read_text())
        key = _kek(pin, bytes.fromhex(meta["salt"]))
        blob = bytes.fromhex(meta["sealed"])
        try:
            raw = AESGCM(key).decrypt(blob[:12], blob[12:], meta["serial"].encode())
        except Exception:
            raise TokenError("wrong PIN") from None
        self._sign = Ed25519PrivateKey.from_private_bytes(raw[:32])
        self._enc = X25519PrivateKey.from_private_bytes(raw[32:])
        self._key = key
        self._meta = meta

    def lock(self) -> None:
        self._sign = self._enc = self._key = None

    def _write(self) -> None:
        raw = self._sign.private_bytes(RAW, RAW_PRIV, NO_ENC) + self._enc.private_bytes(RAW, RAW_PRIV, NO_ENC)
        nonce = secrets.token_bytes(12)
        sealed = nonce + AESGCM(self._key).encrypt(nonce, raw, self._meta["serial"].encode())
        meta = dict(self._meta)
        meta["sealed"] = sealed.hex()
        meta["sign_pub"] = self._sign.public_key().public_bytes(RAW, RAW_PUB).hex()
        meta["enc_pub"] = self._enc.public_key().public_bytes(RAW, RAW_PUB).hex()
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(meta, indent=1))
        os.replace(tmp, self.path)
        self._meta = meta

    # ---- state -------------------------------------------------------------

    def present(self) -> bool:
        return self.path.is_file()

    def _require(self) -> None:
        if not self.present():
            self.lock()
            raise TokenRemoved(f"token {self.serial} was removed")
        if self._sign is None:
            raise TokenError("token is locked: unlock it with the PIN")

    @property
    def serial(self) -> str:
        return self._meta["serial"] if self._meta else "?"

    # ---- key operations ----------------------------------------------------

    def sign_public(self) -> bytes:
        self._require()
        return self._sign.public_key().public_bytes(RAW, RAW_PUB)

    def enc_public(self) -> bytes:
        self._require()
        return self._enc.public_key().public_bytes(RAW, RAW_PUB)

    def sign(self, data: bytes) -> bytes:
        self._require()
        return self._sign.sign(data)

    def dh(self, peer_pub: bytes) -> bytes:
        self._require()
        return self._enc.exchange(X25519PublicKey.from_public_bytes(peer_pub))

    def rotate(self) -> bytes:
        """Replace the encryption key and overwrite the old one on the stick."""
        self._require()
        self._enc = X25519PrivateKey.generate()
        self._write()
        return self.enc_public()
