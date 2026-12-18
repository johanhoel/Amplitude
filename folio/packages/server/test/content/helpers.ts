// Fixtures for the content tests: a block registry of small test blocks (the core blocks are built by another
// workstream), a site whose app uses it, users of every role, and request helpers that send the CSRF header.
import { z } from 'zod';
import type { Role } from '@folio/shared/caps';
import type { Post, User } from '@folio/shared/hooks';
import { BlockRegistry, type BlockDef } from '@folio/shared/registry';
import { html } from '@folio/shared/render';
import { inlineSchema } from '@folio/shared/richtext';
import type { Block, FolioDoc } from '@folio/shared/schema';
import { createApp } from '../../src/app.js';
import { createUser } from '../../src/auth/invites.js';
import { installSite, makeSite, signIn, type TestSite } from '../support.js';

export const USER_PASSWORD = 'a long and quiet harbour evening';

function def(partial: Partial<BlockDef> & Pick<BlockDef, 'type' | 'attrs'>): BlockDef {
  return {
    title: `blocks.${partial.type}.title`,
    category: 'text',
    icon: 'pilcrow',
    keywords: [],
    version: 1,
    defaults: () => partial.attrs.parse({}) as Record<string, unknown>,
    translatable: [],
    render: () => html``,
    ...partial,
  };
}

/** Test versions of a few core blocks, with the attribute rules the pipeline checks. */
export function testRegistry(): BlockRegistry {
  const registry = new BlockRegistry();
  registry.register(
    def({
      type: 'core/paragraph',
      attrs: z.strictObject({ text: inlineSchema().default([]) }),
      richText: { text: { kind: 'inline', marks: ['bold', 'italic', 'link'], placeholder: 'p' } },
      translatable: ['text'],
    }),
  );
  registry.register(
    def({
      type: 'core/heading',
      attrs: z.strictObject({ text: inlineSchema().default([]), level: z.number().int().min(1).max(6).default(2) }),
      richText: { text: { kind: 'inline', placeholder: 'h' } },
      translatable: ['text'],
      version: 2,
      migrations: [
        {
          from: 1,
          migrate: (attrs) => {
            const a = attrs as Record<string, unknown>;
            if (a['size'] === 'broken') throw new Error('cannot migrate');
            const { size: _size, ...rest } = a;
            return { ...rest, level: typeof a['size'] === 'number' ? a['size'] : 2 };
          },
        },
      ],
    }),
  );
  registry.register(
    def({
      type: 'core/columns',
      category: 'layout',
      attrs: z.strictObject({}),
      container: { orientation: 'horizontal', allowedChildren: ['core/column'] },
    }),
  );
  registry.register(
    def({
      type: 'core/column',
      category: 'layout',
      attrs: z.strictObject({}),
      container: { orientation: 'vertical' },
      allowedParents: ['core/columns'],
    }),
  );
  registry.register(
    def({
      type: 'core/html',
      category: 'advanced',
      attrs: z.strictObject({ html: z.string().max(100_000).default(''), trusted: z.boolean().default(false) }),
    }),
  );
  registry.register(
    def({
      type: 'core/embed',
      category: 'embed',
      attrs: z.strictObject({
        url: z.string().max(2048).default(''),
        provider: z.string().max(40).nullable().default(null),
        embedId: z.string().max(500).default(''),
      }),
    }),
  );
  registry.register(
    def({
      type: 'core/button',
      attrs: z.strictObject({ text: inlineSchema().default([]), href: z.string().max(2048).default('') }),
      richText: { text: { kind: 'inline', marks: ['bold'], placeholder: 'b' } },
      translatable: ['text'],
    }),
  );
  registry.register(
    def({
      type: 'core/image',
      category: 'media',
      attrs: z.strictObject({ mediaId: z.number().int().positive().nullable().default(null), alt: z.string().max(500).default('') }),
      translatable: ['alt'],
    }),
  );
  return registry;
}

let ids = 0;
/** A block id: b_ and ten lowercase letters or digits. */
export function blockId(): string {
  ids++;
  return `b_t${String(ids).padStart(9, '0')}`;
}

export function paragraph(text: string, id = blockId()): Block {
  return { id, type: 'core/paragraph', attrs: { text: text === '' ? [] : [{ type: 'text', text }] } };
}

export function heading(text: string, level = 2, id = blockId()): Block {
  return { id, type: 'core/heading', v: 2, attrs: { text: [{ type: 'text', text }], level } };
}

export function htmlBlock(markup: string, extra: Record<string, unknown> = {}, id = blockId()): Block {
  return { id, type: 'core/html', attrs: { html: markup, ...extra } };
}

export function docOf(...blocks: Block[]): FolioDoc {
  return { v: 1, blocks };
}

export interface Agent {
  agent: Awaited<ReturnType<typeof signIn>>['agent'];
  csrf: string;
}

export interface ContentSite {
  site: TestSite;
  admin: Agent;
  adminUser: User;
  users: Record<Exclude<Role, 'administrator'>, User>;
  as(role: Exclude<Role, 'administrator'>): Promise<Agent>;
}

/** An installed site with the test registry and one user of each role. */
export async function contentSite(): Promise<ContentSite> {
  const site = await makeSite();
  const adminUser = await installSite(site);
  site.app = createApp({ db: site.db, config: site.config, log: site.log, registry: testRegistry() });
  const users = {} as ContentSite['users'];
  for (const role of ['editor', 'author', 'contributor', 'subscriber'] as const) {
    const { user } = await createUser(
      { login: role, email: `${role}@folio.test`, role, displayName: `The ${role}`, password: USER_PASSWORD },
      null,
      { mail: false },
    );
    users[role] = user;
  }
  const admin = await signIn(site);
  return { site, admin, adminUser, users, as: (role) => signIn(site, role, USER_PASSWORD) };
}

export function get(a: Agent, url: string) {
  return a.agent.get(url);
}
export function post(a: Agent, url: string, body: unknown = {}) {
  return a.agent.post(url).set('X-Folio-CSRF', a.csrf).send(body as object);
}
export function put(a: Agent, url: string, body: unknown) {
  return a.agent.put(url).set('X-Folio-CSRF', a.csrf).send(body as object);
}
export function del(a: Agent, url: string) {
  return a.agent.delete(url).set('X-Folio-CSRF', a.csrf);
}
export function patch(a: Agent, id: number, version: number | null, body: unknown) {
  const req = a.agent.patch(`/api/v1/posts/${id}`).set('X-Folio-CSRF', a.csrf);
  if (version !== null) req.set('If-Match', `"${version}"`);
  return req.send(body as object);
}

/** Creates a post (auto-draft) and saves `body` over it; returns the saved post. */
export async function makePost(a: Agent, body: Record<string, unknown> = {}, type = 'post'): Promise<Post> {
  const created = await post(a, '/api/v1/posts', { type });
  if (created.status !== 201) throw new Error(`create failed: ${created.status} ${JSON.stringify(created.body)}`);
  const draft = created.body as Post;
  const saved = await patch(a, draft.id, draft.version, body);
  if (saved.status !== 200) throw new Error(`save failed: ${saved.status} ${JSON.stringify(saved.body)}`);
  return (saved.body as { post: Post }).post;
}
