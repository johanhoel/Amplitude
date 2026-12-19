// IP addresses and CIDR ranges (PLAN 3.1, 9.6 `api.net`). An IPv4-mapped IPv6 address (::ffff:192.168.1.10) is
// read as the IPv4 address, so lists written with IPv4 entries match clients behind a dual-stack socket.

export interface ParsedIp {
  version: 4 | 6;
  value: bigint;
}

export interface ParsedCidr {
  version: 4 | 6;
  /** The network address with the host bits cleared. */
  network: bigint;
  prefix: number;
}

const MAPPED_PREFIX = 0xffffn << 32n;

function parseIpv4(s: string): bigint | null {
  const parts = s.split('.');
  if (parts.length !== 4) return null;
  let value = 0n;
  for (const p of parts) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    value = (value << 8n) | BigInt(n);
  }
  return value;
}

function parseIpv6(s: string): bigint | null {
  if (s.includes('%') || s.length > 45) return null;
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const toGroups = (part: string): number[] | null => {
    if (part === '') return [];
    const out: number[] = [];
    const pieces = part.split(':');
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i] ?? '';
      if (i === pieces.length - 1 && piece.includes('.')) {
        const v4 = parseIpv4(piece);
        if (v4 === null) return null;
        out.push(Number(v4 >> 16n), Number(v4 & 0xffffn));
        continue;
      }
      if (!/^[0-9a-fA-F]{1,4}$/.test(piece)) return null;
      out.push(parseInt(piece, 16));
    }
    return out;
  };
  const head = toGroups(halves[0] ?? '');
  const tail = halves.length === 2 ? toGroups(halves[1] ?? '') : [];
  if (head === null || tail === null) return null;
  // A dotted quad may only end the address.
  if (halves.length === 2 && (halves[0] ?? '').includes('.')) return null;
  let groups: number[];
  if (halves.length === 2) {
    const missing = 8 - head.length - tail.length;
    if (missing < 1) return null;
    groups = [...head, ...new Array<number>(missing).fill(0), ...tail];
  } else {
    if (head.length !== 8) return null;
    groups = head;
  }
  let value = 0n;
  for (const g of groups) value = (value << 16n) | BigInt(g);
  return value;
}

/** Parses an IPv4 or IPv6 address. IPv4-mapped IPv6 addresses come back as version 4. Zone ids are refused. */
export function parseIp(s: string): ParsedIp | null {
  const text = s.trim();
  if (text.includes(':')) {
    const v6 = parseIpv6(text);
    if (v6 === null) return null;
    if (v6 >> 32n === 0xffffn) return { version: 4, value: v6 & 0xffffffffn };
    return { version: 6, value: v6 };
  }
  const v4 = parseIpv4(text);
  return v4 === null ? null : { version: 4, value: v4 };
}

/** Parses `address/prefix`, or a single address as a full-length prefix. Host bits are cleared. */
export function parseCidr(s: string): ParsedCidr | null {
  const text = s.trim();
  const slash = text.indexOf('/');
  const addrText = slash === -1 ? text : text.slice(0, slash);
  const prefixText = slash === -1 ? null : text.slice(slash + 1);
  let version: 4 | 6;
  let value: bigint;
  if (addrText.includes(':')) {
    const v6 = parseIpv6(addrText);
    if (v6 === null) return null;
    version = 6;
    value = v6;
  } else {
    const v4 = parseIpv4(addrText);
    if (v4 === null) return null;
    version = 4;
    value = v4;
  }
  const bits = version === 4 ? 32 : 128;
  let prefix = bits;
  if (prefixText !== null) {
    if (!/^(0|[1-9][0-9]{0,2})$/.test(prefixText)) return null;
    prefix = Number(prefixText);
    if (prefix > bits) return null;
  }
  // ::ffff:a.b.c.d/96+ is an IPv4 range.
  if (version === 6 && prefix >= 96 && value >> 32n === 0xffffn) {
    version = 4;
    value &= 0xffffffffn;
    prefix -= 96;
  }
  const width = BigInt((version === 4 ? 32 : 128) - prefix);
  const network = (value >> width) << width;
  return { version, network, prefix };
}

/** True for one IPv4 or IPv6 address. */
export function isIp(s: string): boolean {
  return parseIp(s) !== null;
}

/** True for an address or a CIDR range (the field format `ip-or-cidr`, PLAN 9.5). */
export function isIpOrCidr(s: string): boolean {
  return parseCidr(s) !== null;
}

/** True when the address lies in the range. Different IP versions never match. */
export function ipInCidr(ip: string | ParsedIp, cidr: string | ParsedCidr): boolean {
  const a = typeof ip === 'string' ? parseIp(ip) : ip;
  const c = typeof cidr === 'string' ? parseCidr(cidr) : cidr;
  if (a === null || c === null || a.version !== c.version) return false;
  const width = BigInt((c.version === 4 ? 32 : 128) - c.prefix);
  return (a.value >> width) << width === c.network;
}

/** True when the address matches any entry; entries are IPv4, IPv6 or CIDR, and malformed ones are skipped. */
export function ipInList(ip: string, list: readonly string[]): boolean {
  const a = parseIp(ip);
  if (a === null) return false;
  return list.some((entry) => ipInCidr(a, entry));
}

/** True when the value is the IPv4-mapped form of an IPv6 address, before parseIp folds it to IPv4. */
export function isMappedIpv6(s: string): boolean {
  const v6 = s.includes(':') ? parseIpv6(s.trim()) : null;
  return v6 !== null && (v6 & ~0xffffffffn) === MAPPED_PREFIX;
}
