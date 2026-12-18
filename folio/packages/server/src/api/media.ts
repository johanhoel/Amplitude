// Media library, uploads, image edits and bulk actions (PLAN 7.4, 13.6). Owner: W5.
// P1: list, get, upload, update and delete to the trash. Image edits, the focal point, bulk actions and
// regeneration answer 501 until P2.
import { randomBytes } from 'node:crypto';
import { rm } from 'node:fs/promises';
import type { Request, Response, Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type { CapPost } from '@folio/shared/caps';
import type { User } from '@folio/shared/hooks';
import type { AppDeps } from '../app.js';
import { requireCap } from '../auth/guard.js';
import { can } from '../auth/users.js';
import { getPostType } from '../content/post-types.js';
import { requestLanguage, sessionUser } from '../i18n/admin-language.js';
import { t } from '../i18n/catalogs.js';
import {
  MEDIA_KINDS,
  liveMediaRow,
  listMedia,
  toMedia,
  trashMediaRow,
  updateMediaRow,
  type MediaPatch,
  type MediaRow,
} from '../media/library.js';
import { configureMedia, mediaSettings } from '../media/settings.js';
import { checkFreeSpace, fileTooLarge, storeFile } from '../media/upload.js';
import { mediaUsageFor } from '../media/usage.js';
import { HttpError, notImplementedError, parseWith } from '../runtime/errors.js';
import { doAction } from '../runtime/hooks.js';
import { notImplemented } from './index.js';

const ID_RE = /^[1-9]\d{0,15}$/;
const PER_PAGE_DEFAULT = 20;

const csvOf = <T extends z.ZodType<unknown, string>>(item: T, max: number) =>
  z
    .union([z.string(), z.array(z.string())])
    .transform((v) => (Array.isArray(v) ? v : [v]).flatMap((s) => s.split(',')).map((s) => s.trim()).filter((s) => s !== ''))
    .pipe(z.array(item).max(max));

const intString = (min: number, max: number) =>
  z
    .string()
    .regex(/^\d{1,16}$/)
    .transform(Number)
    .pipe(z.number().int().min(min).max(max));

const listQuery = z
  .object({
    kind: csvOf(z.enum(MEDIA_KINDS), 5).optional(),
    month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/).optional(),
    search: z.string().max(200).optional(),
    attachedTo: intString(0, Number.MAX_SAFE_INTEGER).optional(),
    ids: csvOf(intString(1, Number.MAX_SAFE_INTEGER), 200).optional(),
    order: z.enum(['asc', 'desc']).optional(),
    page: intString(1, 100_000).optional(),
    perPage: intString(1, 100).optional(),
  })
  .strict();

const uploadFields = z
  .object({
    title: z.string().max(200).optional(),
    alt: z.string().max(500).optional(),
    attachTo: intString(1, Number.MAX_SAFE_INTEGER).optional(),
  })
  .strict();

const patchBody = z
  .object({
    title: z.string().max(200).optional(),
    alt: z.string().max(500).optional(),
    caption: z.string().max(2000).optional(),
    description: z.string().max(10_000).optional(),
    attachedPostId: z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable().optional(),
    focal: z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) }).strict().optional(),
  })
  .strict();

const deleteQuery = z.object({ force: z.enum(['0', '1', 'true', 'false']).optional() }).strict();

/** Control characters out of a one-line text; captions and descriptions keep their line breaks. */
function plainText(value: string, multiline: boolean): string {
  const cleaned = multiline
    ? value.replace(/\r\n?/g, '\n').replace(/[\u0000-\u0009\u000b-\u001f\u007f]/g, '')
    : value.replace(/[\u0000-\u001f\u007f]/g, ' ');
  return cleaned.trim();
}

function mediaId(req: Request): number {
  const raw = String(req.params['id'] ?? '');
  if (!ID_RE.test(raw)) throw new HttpError(404, 'not_found');
  return Number(raw);
}

function liveRow(deps: AppDeps, id: number): MediaRow {
  const row = liveMediaRow(deps.db, id);
  if (!row) throw new HttpError(404, 'not_found');
  return row;
}

/** `upload_files` first, so people who may not use the library learn nothing about which ids exist. */
async function requireLibrary(res: Response): Promise<User> {
  return requireCap(res, 'upload_files');
}

interface PostCapRow {
  id: number;
  type: string;
  status: CapPost['status'];
  author_id: number | null;
}

function capabilityTypeOf(type: string): 'post' | 'page' | undefined {
  try {
    return getPostType(type)?.capabilityType;
  } catch (_e) {
    return undefined;
  }
}

/** The post an item is attached to must exist, not be in the trash, and be one the user may edit (6.3). */
async function checkAttachTarget(deps: AppDeps, user: User, postId: number, path: string): Promise<void> {
  const post = deps.db.prepare('SELECT id, type, status, author_id FROM posts WHERE id = ?').get(postId) as PostCapRow | undefined;
  if (!post || post.status === 'trash') {
    // i18n-keys: media.errors.post_not_found
    throw new HttpError(422, 'validation_failed', undefined, {}, { details: [{ path, key: 'media.errors.post_not_found' }] });
  }
  const capPost: CapPost = { type: post.type, status: post.status, authorId: post.author_id };
  const capabilityType = capabilityTypeOf(post.type);
  if (capabilityType) capPost.capabilityType = capabilityType;
  if (!(await can(user, 'edit_post', capPost))) throw new HttpError(403, 'forbidden');
}

/** Receives the multipart body with multer into `<data>/tmp`; multer's limit errors become 413 and 400. */
function receive(req: Request, res: Response): Promise<void> {
  const settings = mediaSettings();
  const upload = multer({
    storage: multer.diskStorage({
      destination: settings.tmpDir,
      filename: (_req, _file, cb) => cb(null, `upload-${randomBytes(12).toString('hex')}`),
    }),
    limits: { fileSize: settings.uploadMaxMb * 1024 * 1024, files: 1, fields: 10, fieldSize: 16 * 1024, parts: 12 },
    defParamCharset: 'utf8',
  }).single('file');
  return new Promise((resolve, reject) => {
    upload(req, res, (err: unknown) => {
      if (!err) {
        resolve();
        return;
      }
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') reject(fileTooLarge(settings.uploadMaxMb));
        else reject(new HttpError(400, 'bad_request', err.code));
        return;
      }
      reject(new HttpError(400, 'bad_request', err instanceof Error ? err.message : String(err)));
    });
  });
}

export function register(router: Router, deps: AppDeps): void {
  configureMedia({ config: deps.config, log: deps.log });

  router.get('/media', async (req, res) => {
    await requireLibrary(res);
    const q = parseWith(listQuery, req.query);
    const page = q.page ?? 1;
    const perPage = q.perPage ?? PER_PAGE_DEFAULT;
    const { items, total } = listMedia(deps.db, {
      ...(q.kind ? { kind: q.kind } : {}),
      ...(q.month ? { month: q.month } : {}),
      ...(q.search ? { search: q.search } : {}),
      ...(q.attachedTo !== undefined ? { attachedPostId: q.attachedTo } : {}),
      ...(q.ids ? { ids: q.ids } : {}),
      ...(q.order ? { order: q.order } : {}),
      limit: perPage,
      offset: (page - 1) * perPage,
    });
    res.json({ items, total, page, perPage });
  });

  router.post('/media', async (req, res) => {
    const user = await requireLibrary(res);
    await checkFreeSpace();
    await receive(req, res);
    const file = req.file;
    try {
      const fields = parseWith(uploadFields, { ...(req.body as Record<string, unknown>) });
      if (!file) {
        // i18n-keys: server.validation.required
        throw new HttpError(422, 'validation_failed', undefined, {}, { details: [{ path: 'file', key: 'server.validation.required' }] });
      }
      if (fields.attachTo !== undefined) await checkAttachTarget(deps, user, fields.attachTo, 'attachTo');
      const { media, duplicateOf } = await storeFile(
        {
          path: file.path,
          originalName: file.originalname,
          move: true,
          ...(fields.title !== undefined ? { title: plainText(fields.title, false) } : {}),
          ...(fields.alt !== undefined ? { alt: plainText(fields.alt, false) } : {}),
          ...(fields.attachTo !== undefined ? { attachTo: fields.attachTo } : {}),
        },
        user,
      );
      const lang = requestLanguage(req, sessionUser(res), deps.db);
      const warnings =
        duplicateOf === null
          ? []
          : [{ code: 'duplicate', message: t('admin', lang, 'media.errors.duplicate', { id: String(duplicateOf) }), mediaId: duplicateOf }];
      res.status(201).json(warnings.length > 0 ? { ...media, warnings } : media);
    } finally {
      if (file) await rm(file.path, { force: true });
    }
  });

  // Bulk actions, regeneration and image edits come with P2 (18.5).
  router.post('/media/bulk', notImplemented('P2'));
  router.post('/media/regenerate', notImplemented('P2'));
  router.post('/media/:id/edit', notImplemented('P2'));
  router.post('/media/:id/restore-original', notImplemented('P2'));

  router.get('/media/:id', async (req, res) => {
    const user = await requireLibrary(res);
    const row = liveRow(deps, mediaId(req));
    res.json(toMedia(row, await mediaUsageFor(deps.db, row.id, user)));
  });

  router.patch('/media/:id', async (req, res) => {
    const user = await requireLibrary(res);
    const row = liveRow(deps, mediaId(req));
    await requireCap(res, 'edit_media', { authorId: row.author_id });
    const body = parseWith(patchBody, req.body ?? {});
    if (body.focal !== undefined) throw notImplementedError('P2', 'focal point');
    const patch: MediaPatch = {};
    if (body.title !== undefined) patch.title = plainText(body.title, false);
    if (body.alt !== undefined) patch.alt = plainText(body.alt, false);
    if (body.caption !== undefined) patch.caption = plainText(body.caption, true);
    if (body.description !== undefined) patch.description = plainText(body.description, true);
    if (body.attachedPostId !== undefined) {
      if (body.attachedPostId !== null && body.attachedPostId !== row.attached_post_id) {
        await checkAttachTarget(deps, user, body.attachedPostId, 'attachedPostId');
      }
      patch.attachedPostId = body.attachedPostId;
    }
    const updated = updateMediaRow(deps.db, row.id, patch) ?? row;
    await doAction('content.changed', { kind: 'media', ids: [row.id] });
    res.json(toMedia(updated, await mediaUsageFor(deps.db, row.id, user)));
  });

  router.delete('/media/:id', async (req, res) => {
    const user = await requireLibrary(res);
    const row = liveRow(deps, mediaId(req));
    await requireCap(res, 'delete_media', { authorId: row.author_id });
    const q = parseWith(deleteQuery, req.query);
    const force = q.force === '1' || q.force === 'true';
    const usage = await mediaUsageFor(deps.db, row.id, user);
    if (usage.length > 0 && !force) {
      // i18n-keys: media.errors.used_in
      throw new HttpError(409, 'in_use', undefined, {}, {
        details: usage.map((u, i) => ({
          path: `usage[${i}]`,
          key: 'media.errors.used_in',
          vars: { id: String(u.postId), title: u.title === '' ? `#${u.postId}` : u.title },
        })),
      });
    }
    await trashMediaRow(deps.db, row);
    await doAction('content.changed', { kind: 'media', ids: [row.id] });
    res.status(204).end();
  });
}
