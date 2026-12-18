// Fixtures for the site tests: an installed site whose app has the core blocks (createApp mounts the site router
// where 8.1 step 11 puts it), users of other roles, and small document builders.
import type { Express } from 'express';
import type { Role } from '@folio/shared/caps';
import { registerCoreBlocks } from '@folio/shared/blocks';
import type { User } from '@folio/shared/hooks';
import { BlockRegistry } from '@folio/shared/registry';
import type { Block, FolioDoc } from '@folio/shared/schema';
import { createApp } from '../../src/app.js';
import { createUser } from '../../src/auth/invites.js';
import { savePost, type SaveInput, type SaveResult } from '../../src/content/save.js';
import { initI18n } from '../../src/i18n/catalogs.js';
import { resetPasswordAttempts } from '../../src/site/password.js';
import { installSite, makeSite, type TestSite } from '../support.js';

export const OTHER_PASSWORD = 'a long and quiet harbour evening';

export interface SiteFixture {
  site: TestSite;
  app: Express;
  admin: User;
  user(role: Exclude<Role, 'administrator'>): Promise<User>;
  save(input: Partial<SaveInput> & { title: string }, as?: User): Promise<SaveResult>;
  close(): void;
}

export async function siteFixture(): Promise<SiteFixture> {
  const site = await makeSite();
  initI18n({ db: site.db, log: site.log, dataDir: site.dir });
  const admin = await installSite(site, {
    siteTitle: 'Harbour Notes',
    tagline: 'Notes from the quay',
    login: 'keeper',
    email: 'keeper@site.test',
    displayName: 'Ada Lindqvist',
  });
  const registry = new BlockRegistry();
  registerCoreBlocks(registry);
  const deps = { db: site.db, config: site.config, log: site.log, registry };
  const app = createApp(deps);
  site.app = app;
  resetPasswordAttempts();
  const users = new Map<string, User>();
  return {
    site,
    app,
    admin,
    async user(role) {
      const known = users.get(role);
      if (known) return known;
      const { user } = await createUser(
        { login: `${role}-one`, email: `${role}@site.test`, role, displayName: `Some ${role}`, password: OTHER_PASSWORD },
        null,
        { mail: false },
      );
      users.set(role, user);
      return user;
    },
    save(input, as = admin) {
      return savePost({ type: 'post', lang: 'en', status: 'published', doc: doc(paragraph('Body text.')), ...input }, as);
    },
    close() {
      site.close();
    },
  };
}

let seq = 0;
function blockId(): string {
  seq += 1;
  return `b_${seq.toString(16).padStart(10, '0')}`;
}

export function paragraph(text: string): Block {
  return { id: blockId(), type: 'core/paragraph', attrs: { text: [{ type: 'text', text }] } };
}

export function heading(text: string, level = 2): Block {
  return { id: blockId(), type: 'core/heading', attrs: { level, text: [{ type: 'text', text }] } };
}

export function block(type: string, attrs: Record<string, unknown>): Block {
  return { id: blockId(), type, attrs };
}

export function doc(...blocks: Block[]): FolioDoc {
  return { v: 1, blocks };
}

/** The path of a saved post, from its absolute link. */
export function pathOf(r: SaveResult): string {
  return r.post.link.replace(/^https?:\/\/[^/]+/, '');
}

/** Counts the matches of a pattern in a string. */
export function count(s: string, re: RegExp): number {
  return (s.match(new RegExp(re.source, re.flags.includes('g') ? re.flags : `${re.flags}g`)) ?? []).length;
}
