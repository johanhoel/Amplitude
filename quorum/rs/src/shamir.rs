//! Shamir secret sharing over GF(256) (AES polynomial), one polynomial per byte.
//! Any k of n shares rebuild the secret; fewer give uniformly random bytes.

use rand::{rngs::OsRng, RngCore};

struct Tables {
    exp: [u8; 510],
    log: [u8; 256],
}

const fn tables() -> Tables {
    let mut exp = [0u8; 510];
    let mut log = [0u8; 256];
    let mut x: u16 = 1;
    let mut i = 0;
    while i < 255 {
        exp[i] = x as u8;
        log[x as usize] = i as u8;
        // multiply by the generator 3: x ^ xtime(x)
        let mut t = x << 1;
        if x & 0x80 != 0 {
            t ^= 0x11b;
        }
        x ^= t;
        i += 1;
    }
    while i < 510 {
        exp[i] = exp[i - 255];
        i += 1;
    }
    Tables { exp, log }
}

static T: Tables = tables();

fn mul(a: u8, b: u8) -> u8 {
    if a == 0 || b == 0 {
        return 0;
    }
    T.exp[T.log[a as usize] as usize + T.log[b as usize] as usize]
}

fn div(a: u8, b: u8) -> u8 {
    assert!(b != 0);
    if a == 0 {
        return 0;
    }
    T.exp[(T.log[a as usize] as usize + 255 - T.log[b as usize] as usize) % 255]
}

/// Split into n shares (x = 1..=n), any k of which rebuild the secret.
pub fn split(secret: &[u8], n: usize, k: usize) -> Vec<(u8, Vec<u8>)> {
    assert!(1 < k && k <= n && n <= 255, "need 1 < k <= n <= 255");
    let mut coeffs = vec![0u8; secret.len() * (k - 1)];
    OsRng.fill_bytes(&mut coeffs);
    (1..=n as u8)
        .map(|x| {
            let y = secret
                .iter()
                .enumerate()
                .map(|(b, &s)| {
                    let c = &coeffs[b * (k - 1)..(b + 1) * (k - 1)];
                    let mut acc = 0u8;
                    for &a in c.iter().rev() {
                        acc = mul(acc, x) ^ a;
                    }
                    mul(acc, x) ^ s
                })
                .collect();
            (x, y)
        })
        .collect()
}

/// Rebuild from shares (Lagrange interpolation at 0).
pub fn combine(shares: &[(u8, Vec<u8>)]) -> crate::Result<Vec<u8>> {
    let xs: Vec<u8> = shares.iter().map(|s| s.0).collect();
    let len = shares.first().map(|s| s.1.len()).unwrap_or(0);
    for (i, &x) in xs.iter().enumerate() {
        if x == 0 || xs[..i].contains(&x) {
            return Err(crate::Error::Crypto("share x values must be distinct and non-zero"));
        }
    }
    if shares.iter().any(|s| s.1.len() != len) {
        return Err(crate::Error::Crypto("shares differ in length"));
    }
    let mut out = vec![0u8; len];
    for (i, (xi, yi)) in shares.iter().enumerate() {
        let mut li = 1u8;
        for (j, &xj) in xs.iter().enumerate() {
            if i != j {
                li = mul(li, div(xj, xj ^ xi));
            }
        }
        for b in 0..len {
            out[b] ^= mul(yi[b], li);
        }
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn any_k_rebuild_fewer_do_not() {
        let mut s = [0u8; 32];
        OsRng.fill_bytes(&mut s);
        let sh = split(&s, 8, 5);
        assert_eq!(combine(&sh[..5]).unwrap(), s);
        assert_eq!(combine(&sh[3..]).unwrap(), s);
        assert_eq!(combine(&sh).unwrap(), s);
        assert_ne!(combine(&sh[..4]).unwrap(), s);
    }

    #[test]
    fn field_inverse() {
        for a in 1..=255u8 {
            assert_eq!(mul(div(1, a), a), 1);
        }
    }
}
