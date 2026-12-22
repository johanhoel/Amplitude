"""Shamir secret sharing over GF(256), one polynomial per byte.

Any k of the n shares rebuild the secret. Fewer than k give a value that
is uniformly random and says nothing about the secret.
"""

import secrets

_EXP = [0] * 510
_LOG = [0] * 256
_x = 1
for _i in range(255):
    _EXP[_i] = _x
    _LOG[_x] = _i
    # multiply by the generator 3: x ^ xtime(x), reduced by the AES polynomial
    _x ^= (_x << 1) ^ (0x11B if _x & 0x80 else 0)
for _i in range(255, 510):
    _EXP[_i] = _EXP[_i - 255]


def _mul(a: int, b: int) -> int:
    if a == 0 or b == 0:
        return 0
    return _EXP[_LOG[a] + _LOG[b]]


def _div(a: int, b: int) -> int:
    if b == 0:
        raise ZeroDivisionError
    if a == 0:
        return 0
    return _EXP[(_LOG[a] - _LOG[b]) % 255]


def split(secret: bytes, n: int, k: int) -> list[tuple[int, bytes]]:
    """Split secret into n shares, any k of which rebuild it. x runs 1..n."""
    if not 1 < k <= n <= 255:
        raise ValueError(f"need 1 < k <= n <= 255, got k={k} n={n}")
    coeffs = [bytes([b]) + secrets.token_bytes(k - 1) for b in secret]
    shares = []
    for x in range(1, n + 1):
        out = bytearray()
        for c in coeffs:
            y = 0
            for a in reversed(c):  # Horner
                y = _mul(y, x) ^ a
            out.append(y)
        shares.append((x, bytes(out)))
    return shares


def combine(shares: list[tuple[int, bytes]]) -> bytes:
    """Rebuild the secret from shares (Lagrange interpolation at x = 0)."""
    xs = [x for x, _ in shares]
    if len(set(xs)) != len(xs) or 0 in xs:
        raise ValueError("share x values must be distinct and non-zero")
    length = len(shares[0][1])
    if any(len(y) != length for _, y in shares):
        raise ValueError("shares differ in length")
    out = bytearray(length)
    for i, (xi, yi) in enumerate(shares):
        li = 1
        for j, xj in enumerate(xs):
            if i != j:
                li = _mul(li, _div(xj, xj ^ xi))
        for b in range(length):
            out[b] ^= _mul(yi[b], li)
    return bytes(out)
