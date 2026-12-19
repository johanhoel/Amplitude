// Accept-Language matching: the install wizard's language (13.2) and the optional browser redirect (11.9).

import { baseLanguage } from './codes.js';

interface Range { tag: string; q: number; order: number }

function parseAcceptLanguage(header: string): Range[] {
  const ranges: Range[] = [];
  header.split(',').forEach((part, order) => {
    const [rawTag = '', ...params] = part.trim().split(';');
    const tag = rawTag.trim().toLowerCase();
    if (!/^[a-z]{1,8}(-[a-z0-9]{1,8})*$/.test(tag)) return;
    let q = 1;
    for (const p of params) {
      const m = /^\s*q\s*=\s*([0-9.]+)\s*$/i.exec(p);
      if (m?.[1] !== undefined) q = Number(m[1]);
    }
    if (Number.isFinite(q) && q > 0 && q <= 1) ranges.push({ tag, q, order });
  });
  return ranges.sort((a, b) => b.q - a.q || a.order - b.order);
}

/**
 * The first of `available` (language codes) that the header asks for, by its q values, or null. A range
 * matches a code exactly, then by base language both ways: 'sv-SE' matches 'sv', and 'pt' matches 'pt-br'.
 * The wildcard '*' matches nothing, so the caller's default applies.
 */
export function matchAcceptLanguage(header: string | null | undefined, available: readonly string[]): string | null {
  if (!header) return null;
  for (const { tag } of parseAcceptLanguage(header)) {
    if (available.includes(tag)) return tag;
    const base = baseLanguage(tag);
    if (base !== null && available.includes(base)) return base;
    const child = available.find((code) => baseLanguage(code) === (base ?? tag));
    if (child !== undefined) return child;
  }
  return null;
}
