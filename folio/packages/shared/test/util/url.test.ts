import { describe, expect, it } from 'vitest';
import { checkUrl, cleanUrl, isAllowedUrl, parseInternalLink } from '@folio/shared/util';

const GROUP = '0f8c1a2b-3c4d-4e5f-8a9b-0c1d2e3f4a5b';

describe('checkUrl', () => {
  it('accepts the link values of PLAN 4.6', () => {
    expect(checkUrl('https://example.com/page')?.kind).toBe('http');
    expect(checkUrl('http://home.example.net:8080/x?y=1')?.kind).toBe('http');
    expect(checkUrl('mailto:info@example.com')?.kind).toBe('mailto');
    expect(checkUrl('tel:+46 8 123 456')?.kind).toBe('tel');
    expect(checkUrl('/about/')?.kind).toBe('path');
    expect(checkUrl('#contact')?.kind).toBe('fragment');
    expect(checkUrl(`folio:post/${GROUP}`)?.kind).toBe('internal');
    expect(checkUrl('folio:term/12')?.kind).toBe('internal');
    expect(checkUrl('folio:media/7')?.kind).toBe('internal');
  });

  it('refuses scripts, data URLs, protocol-relative and bare relative values', () => {
    for (const bad of [
      'javascript:alert(1)',
      'JavaScript:alert(1)',
      ' java\nscript:alert(1)',
      'java\tscript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      'vbscript:msgbox',
      '//evil.example.com/',
      '/\\evil.example.com',
      'page.html',
      '?q=1',
      'https:',
      'https:/example.com',
      'folio:post/not-a-uuid',
      'folio:user/1',
      '',
      '   ',
    ]) {
      expect(checkUrl(bad), bad).toBeNull();
    }
  });

  it('strips control characters and trims', () => {
    expect(cleanUrl('  https://example.com/\u0000a\n ')).toBe('https://example.com/a');
    expect(checkUrl('\u0001/path')?.url).toBe('/path');
    expect(isAllowedUrl(' /x ')).toBe(true);
  });

  it('parses internal links', () => {
    expect(parseInternalLink(`folio:post/${GROUP}#intro`)).toEqual({ kind: 'post', group: GROUP, fragment: '#intro' });
    expect(parseInternalLink('folio:term/3')).toEqual({ kind: 'term', id: 3, fragment: '' });
    expect(parseInternalLink('folio:media/0')).toBeNull();
  });
});
