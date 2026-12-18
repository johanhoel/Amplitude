import { describe, expect, it } from 'vitest';
import { ipInCidr, ipInList, isIp, isIpOrCidr, isMappedIpv6, parseCidr, parseIp } from '@folio/shared/util';

describe('parseIp', () => {
  it('reads IPv4', () => {
    expect(parseIp('192.168.1.10')).toEqual({ version: 4, value: 0xc0a8010an });
    expect(parseIp('192.168.1.256')).toBeNull();
    expect(parseIp('192.168.01.1')).toBeNull();
    expect(parseIp('192.168.1')).toBeNull();
  });

  it('reads IPv6 with compression and an embedded IPv4 tail', () => {
    expect(parseIp('::1')).toEqual({ version: 6, value: 1n });
    expect(parseIp('fe80::1')?.version).toBe(6);
    expect(parseIp('2001:db8::')?.value).toBe(0x20010db8n << 96n);
    expect(parseIp('64:ff9b::192.168.1.1')?.version).toBe(6);
    expect(parseIp('1:2:3:4:5:6:7:8')?.version).toBe(6);
    expect(parseIp('1:2:3:4:5:6:7:8:9')).toBeNull();
    expect(parseIp('1::2::3')).toBeNull();
    expect(parseIp('fe80::1%eth0')).toBeNull();
    expect(parseIp('12345::')).toBeNull();
  });

  it('folds IPv4-mapped IPv6 to IPv4', () => {
    expect(parseIp('::ffff:192.168.1.10')).toEqual({ version: 4, value: 0xc0a8010an });
    expect(isMappedIpv6('::ffff:192.168.1.10')).toBe(true);
    expect(isMappedIpv6('192.168.1.10')).toBe(false);
  });
});

describe('CIDR', () => {
  it('parses ranges and clears host bits', () => {
    expect(parseCidr('192.168.1.77/24')).toEqual({ version: 4, network: 0xc0a80100n, prefix: 24 });
    expect(parseCidr('10.0.0.1')).toEqual({ version: 4, network: 0x0a000001n, prefix: 32 });
    expect(parseCidr('fc00::/7')?.prefix).toBe(7);
    expect(parseCidr('::ffff:10.0.0.0/104')).toEqual({ version: 4, network: 0x0a000000n, prefix: 8 });
    expect(parseCidr('192.168.1.0/33')).toBeNull();
    expect(parseCidr('192.168.1.0/')).toBeNull();
  });

  it('matches addresses', () => {
    expect(ipInCidr('192.168.1.10', '192.168.1.0/24')).toBe(true);
    expect(ipInCidr('192.168.2.10', '192.168.1.0/24')).toBe(false);
    expect(ipInCidr('169.254.169.254', '169.254.0.0/16')).toBe(true);
    expect(ipInCidr('fe80::abcd', 'fe80::/10')).toBe(true);
    expect(ipInCidr('fd12::1', 'fc00::/7')).toBe(true);
    expect(ipInCidr('192.168.1.10', '::/0')).toBe(false);
    expect(ipInCidr('192.168.1.10', '0.0.0.0/0')).toBe(true);
  });

  it('matches lists, with mapped addresses against IPv4 entries', () => {
    const list = ['192.168.1.0/24', '2001:db8::/32', 'not an entry', '10.0.0.5'];
    expect(ipInList('::ffff:192.168.1.20', list)).toBe(true);
    expect(ipInList('2001:db8::42', list)).toBe(true);
    expect(ipInList('10.0.0.5', list)).toBe(true);
    expect(ipInList('10.0.0.6', list)).toBe(false);
    expect(ipInList('garbage', list)).toBe(false);
  });

  it('checks the ip-or-cidr format', () => {
    expect(isIpOrCidr('192.168.1.0/24')).toBe(true);
    expect(isIpOrCidr('2001:db8::/48')).toBe(true);
    expect(isIpOrCidr('home.example.net')).toBe(false);
    expect(isIp('192.168.1.0/24')).toBe(false);
  });
});
