// The help texts of the side menu (PLAN 13.1): every core entry names a key of the shell catalog, and
// buildCoreMenu hands the translated text on, also when one entry stands in for its group.
import type { AdminMenuItem } from '@folio/shared/hooks';
import type { Role } from '@folio/shared/caps';
import { describe, expect, it } from 'vitest';
import shellCatalog from '../../../../locales/admin/shell/en.json';
import { createEnglishTranslate } from '../../src/app/i18n';
import { buildCoreMenu, CORE_MENU, type CoreMenuEntry } from '../../src/app/menu';
import { canOpen } from '../../src/app/session';
import { demoUser } from '../helpers';

const t = createEnglishTranslate();
const catalog: Record<string, unknown> = shellCatalog;

function everyEntry(entries: readonly CoreMenuEntry[] = CORE_MENU): CoreMenuEntry[] {
  return entries.flatMap((entry) => [entry, ...everyEntry(entry.children ?? [])]);
}

function menuFor(role: Role): AdminMenuItem[] {
  const me = demoUser(role);
  return buildCoreMenu(t, (capability) => canOpen(me, capability));
}

describe('menu help texts', () => {
  it('gives every core entry and sub-entry a help key in locales/admin/shell/en.json', () => {
    const entries = everyEntry();
    expect(entries).toHaveLength(41);
    for (const entry of entries) {
      expect(entry.description, entry.id).toBe(`shell.menu_help.${entry.id.replaceAll('-', '_')}`);
      const text = catalog[entry.description as string];
      expect(typeof text, entry.id).toBe('string');
      expect((text as string).trim().length, entry.id).toBeGreaterThan(0);
    }
  });

  it('keeps each text to one short sentence', () => {
    for (const entry of everyEntry()) {
      const text = catalog[entry.description as string] as string;
      expect(text.length, entry.id).toBeLessThanOrEqual(100);
      expect(text, entry.id).toMatch(/^[A-Z].*\.$/);
      expect(text.slice(0, -1), entry.id).not.toMatch(/[.!?]\s/);
      expect(text, entry.id).not.toMatch(/[\u2013\u2014]/);
    }
  });
});

describe('buildCoreMenu and descriptions', () => {
  it('translates the description of every group and sub-entry', () => {
    const menu = menuFor('administrator');
    expect(menu.find((item) => item.id === 'media')?.description).toBe(t('shell.menu_help.media'));
    const tools = menu.find((item) => item.id === 'tools');
    expect(tools?.description).toBe(
      'Import and export content, check site health, and handle privacy requests and webhooks.',
    );
    expect(tools?.children.find((child) => child.id === 'tools-webhooks')?.description).toBe(
      t('shell.menu_help.tools_webhooks'),
    );
    for (const item of menu) {
      expect(item.description, item.id).toBeTruthy();
      for (const child of item.children) expect(child.description, child.id).toBeTruthy();
    }
  });

  it("uses the child's text when one entry stands in for its group", () => {
    const menu = menuFor('subscriber');
    const profile = menu.find((item) => item.id === 'users');
    expect(profile?.label).toBe('Profile');
    expect(profile?.description).toBe(t('shell.menu_help.users_profile'));
    expect(profile?.description).not.toBe(t('shell.menu_help.users'));
  });

  it('leaves the description out when the entry has none, also for a lone child', () => {
    const entries: CoreMenuEntry[] = [
      { id: 'plain', label: 'shell.menu.dashboard', href: '/' },
      {
        id: 'group',
        label: 'shell.menu.tools',
        description: 'shell.menu_help.tools',
        href: '/tools',
        children: [{ id: 'only', label: 'tools.menu.export', href: '/tools/export' }],
      },
    ];
    const menu = buildCoreMenu(t, () => true, entries);
    expect(menu.map((item) => item.id)).toEqual(['plain', 'group']);
    expect(menu[0]).not.toHaveProperty('description');
    expect(menu[1]).not.toHaveProperty('description');
  });
});
