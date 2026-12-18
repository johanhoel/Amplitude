import { describe, expect, it } from 'vitest';
import { isBuiltinTemplateId, parseTemplateId, resolveTemplate } from '@folio/shared/templates';

const uuid = '3f1c2a9e-6a51-4c1e-9b7a-0c9e8d7f6a5b';

describe('parseTemplateId', () => {
  it('splits every id form of 10.2 and 10.3', () => {
    expect(parseTemplateId('core:privacy-policy')).toEqual({ source: 'core', slug: 'privacy-policy' });
    expect(parseTemplateId('theme:journal:long-read')).toEqual({ source: 'theme', owner: 'journal', slug: 'long-read' });
    expect(parseTemplateId('plugin:extra-blocks:pricing')).toEqual({ source: 'plugin', owner: 'extra-blocks', slug: 'pricing' });
    expect(parseTemplateId(`user:${uuid}`)).toEqual({ source: 'user', uuid });
    expect(parseTemplateId(`synced:${uuid}`)).toEqual({ source: 'synced', group: uuid });
  });

  it('gives null for anything else', () => {
    for (const id of ['', 'core', 'core:', 'core:About', 'theme:journal', 'user:42', 'import:x', 'core:a:b', 'plugin:x:y:z']) {
      expect(parseTemplateId(id), id).toBeNull();
    }
  });

  it('tells built-ins from user templates', () => {
    expect(isBuiltinTemplateId('core:about')).toBe(true);
    expect(isBuiltinTemplateId('theme:studio:case')).toBe(true);
    expect(isBuiltinTemplateId(`user:${uuid}`)).toBe(false);
    expect(isBuiltinTemplateId('nonsense')).toBe(false);
  });
});

describe('resolveTemplate', () => {
  it('is a stub until P1', async () => {
    await expect(
      resolveTemplate([], {
        lang: 'sv', domain: 'templates', mode: 'insert', t: (k) => k, isRegistered: () => true,
        media: async () => 1, timeZone: 'Europe/Stockholm',
      }),
    ).rejects.toThrow('not implemented until P1');
  });
});
