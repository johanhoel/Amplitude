// Content a spec seeds for itself through the REST API (PLAN 7.4, 4.1): block builders with readable, fixed ids,
// and posts created, saved and read back with the CSRF headers. Every test makes its own page, so tests in one
// worker never share a document.
import { expect } from '@playwright/test';
import type { ApiSession } from './api.js';

export interface Mark {
  type: string;
  attrs?: Record<string, unknown>;
}

export interface InlineNode {
  type: 'text' | 'hardBreak';
  text?: string;
  marks?: Mark[];
}

export interface Block {
  id: string;
  type: string;
  attrs: Record<string, unknown>;
  inner?: Block[];
}

export interface FolioDoc {
  v: 1;
  blocks: Block[];
}

/** The parts of a Post (7.3) the specs read. */
export interface Post {
  id: number;
  type: string;
  status: string;
  title: string;
  slug: string;
  link: string;
  version: number;
  doc: FolioDoc;
  autosave?: unknown;
}

/**
 * A block id from a readable name: `bid('intro')` is `b_intro00000`. Ids are /^b_[a-z0-9]{10}$/ (4.1); the name
 * keeps its first ten letters and digits. Names must differ in those ten characters within one document.
 */
export function bid(name: string): string {
  const core = name.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
  if (core.length === 0) throw new Error(`bid("${name}") has no letters or digits`);
  return `b_${core.padEnd(10, '0')}`;
}

/** Plain text as rich text (4.2). */
export function text(value: string, marks?: Mark[]): InlineNode[] {
  return value === '' ? [] : [{ type: 'text', text: value, ...(marks ? { marks } : {}) }];
}

export function paragraph(name: string, value: string | InlineNode[]): Block {
  return { id: bid(name), type: 'core/paragraph', attrs: { text: typeof value === 'string' ? text(value) : value } };
}

export function heading(name: string, level: number, value: string): Block {
  return { id: bid(name), type: 'core/heading', attrs: { level, text: text(value) } };
}

export function column(name: string, inner: Block[] = []): Block {
  return { id: bid(name), type: 'core/column', attrs: {}, inner };
}

/** A columns block; its ratios follow the number of columns (1 each). */
export function columns(name: string, cols: Block[]): Block {
  return { id: bid(name), type: 'core/columns', attrs: { ratios: cols.map(() => 1) }, inner: cols };
}

export function group(name: string, inner: Block[] = [], layout: 'stack' | 'row' | 'grid' = 'stack'): Block {
  return { id: bid(name), type: 'core/group', attrs: layout === 'stack' ? {} : { layout }, inner };
}

export function section(name: string, inner: Block[] = []): Block {
  return { id: bid(name), type: 'core/section', attrs: {}, inner };
}

export function doc(...blocks: Block[]): FolioDoc {
  return { v: 1, blocks };
}

/** `count` paragraphs with ids `b_<prefix><n>` and the text "Paragraph <n> ...". For the long-document specs. */
export function paragraphs(prefix: string, count: number, words = 'of a long page, here to make the document heavy.'): Block[] {
  if (!/^[a-z]{1,4}$/.test(prefix)) throw new Error('paragraphs(): the prefix is 1 to 4 lowercase letters');
  return Array.from({ length: count }, (_, i) => {
    const n = String(i + 1).padStart(10 - prefix.length, '0');
    return { id: `b_${prefix}${n}`, type: 'core/paragraph', attrs: { text: text(`Paragraph ${i + 1} ${words}`) } };
  });
}

async function json<T>(res: { ok(): boolean; status(): number; text(): Promise<string>; json(): Promise<unknown> }, what: string): Promise<T> {
  if (!res.ok()) throw new Error(`${what} answered ${res.status()}: ${await res.text()}`);
  return (await res.json()) as T;
}

export interface NewPost {
  type?: 'page' | 'post';
  title: string;
  doc?: FolioDoc;
  /** Save it as a draft (default) or publish it right away. */
  status?: 'draft' | 'published';
  slug?: string;
}

/** POST /api/v1/posts, then PATCH it to `status` (draft by default) so it is a real post, not an auto-draft. */
export async function createPost(session: ApiSession, input: NewPost): Promise<Post> {
  const created = await json<Post>(
    await session.api.post('/api/v1/posts', {
      headers: session.headers(),
      data: { type: input.type ?? 'page', title: input.title, doc: input.doc ?? doc() },
    }),
    'POST /api/v1/posts',
  );
  return savePost(session, created, {
    title: input.title,
    doc: input.doc ?? doc(),
    status: input.status ?? 'draft',
    ...(input.slug ? { slug: input.slug } : {}),
  });
}

/** PATCH /api/v1/posts/:id with If-Match (12.10). Returns the saved post. */
export async function savePost(
  session: ApiSession,
  post: Pick<Post, 'id' | 'version'>,
  patch: Partial<{ title: string; doc: FolioDoc; status: string; slug: string }>,
): Promise<Post> {
  const res = await session.api.patch(`/api/v1/posts/${post.id}`, {
    headers: { ...session.headers(), 'If-Match': String(post.version) },
    data: patch,
  });
  return (await json<{ post: Post }>(res, `PATCH /api/v1/posts/${post.id}`)).post;
}

/** GET /api/v1/posts/:id?context=edit. */
export async function getPost(session: ApiSession, id: number): Promise<Post> {
  return json<Post>(await session.api.get(`/api/v1/posts/${id}`, { params: { context: 'edit' } }), `GET /api/v1/posts/${id}`);
}

export interface RevisionSummary {
  id: number;
  reason: string;
}

/** GET /api/v1/posts/:id/revisions, newest first. */
export async function listRevisions(session: ApiSession, id: number): Promise<RevisionSummary[]> {
  const body = await json<RevisionSummary[] | { items: RevisionSummary[] }>(
    await session.api.get(`/api/v1/posts/${id}/revisions`),
    `GET /api/v1/posts/${id}/revisions`,
  );
  return Array.isArray(body) ? body : body.items;
}

/** The tree of a saved document as nested `[id, children]`, for comparing structure. */
export type Tree = (string | [string, Tree])[];

export function treeOf(blocks: Block[]): Tree {
  return blocks.map((b) => (b.inner === undefined ? b.id : ([b.id, treeOf(b.inner)] as [string, Tree])));
}

/** Plain text of a rich text attribute. */
export function plain(value: unknown): string {
  if (!Array.isArray(value)) return '';
  return (value as InlineNode[]).map((n) => (n.type === 'text' ? (n.text ?? '') : '\n')).join('');
}

/** Waits until the saved post's document satisfies `check` (an autosave or a save is on its way). */
export async function expectSavedDoc(session: ApiSession, id: number, check: (doc: FolioDoc) => void): Promise<void> {
  await expect(async () => {
    check((await getPost(session, id)).doc);
  }).toPass({ timeout: 10_000 });
}
