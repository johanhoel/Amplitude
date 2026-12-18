// Actions (PLAN 9.7): hook name to payload. Adding an action means a row in 9.7 and an entry here; the hooks test
// compares the two.
import type { Role } from '../caps/table.js';
import type { PostStatus } from '../schema/types.js';
import type { Template } from '../templates/types.js';
import type {
  Comment,
  CommentStatus,
  ContentChangeKind,
  ImportCounts,
  ImportOldPath,
  Job,
  LoginFailReason,
  LoginMethod,
  Media,
  MediaEditOps,
  Menu,
  Post,
  PrivacyRequestRef,
  RequestArea,
  SentMailMessage,
  SpamVerdict,
  Term,
  TextActionContext,
  UpdateState,
  User,
  UserRef,
  Webhook,
  WebhookDelivery,
} from './shapes.js';

/** The payload of actions that carry nothing (`{}` in 9.7). */
export type EmptyPayload = Record<string, never>;

export interface ActionMap {
  /** All active plugins loaded. */
  'app.init': EmptyPayload;
  /** The server is listening. */
  'app.ready': { port: number };
  /** SIGTERM, before the database closes. */
  'app.shutdown': EmptyPayload;

  'plugin.activated': { id: string; by: UserRef | null };
  'plugin.deactivated': { id: string; by: UserRef | null };
  'theme.switched': { from: string; to: string; by: UserRef | null };

  /** After a save commits; autosaves never fire it. */
  'post.saved': { post: Post; previous: Post | null; isNew: boolean; user: User };
  /** `user` is null when a task made the change (a scheduled post going live). */
  'post.status_changed': { post: Post; from: PostStatus; to: PostStatus; user: User | null };
  /** First publish, including a scheduled post going live. */
  'post.published': { post: Post };
  'post.trashed': { post: Post; user: User };
  'post.restored': { post: Post; user: User };
  /** `user` and `by` are the acting user, null for the CLI and tasks (the trash purge). */
  'post.deleted': { post: Post; user: User | null; by: UserRef | null };
  /** A lock was taken over (12.10). */
  'post.lock_taken': { post: Post; from: UserRef; to: UserRef };
  /** A published post's URL changed. */
  'post.path_changed': { post: Post; oldPath: string; newPath: string };
  'translation.created': { post: Post; source: Post; prefill: 'copy' | 'machine' };

  'term.saved': { term: Term; isNew?: boolean };
  'term.deleted': { term: Term; isNew?: boolean };
  'menu.saved': { menu: Menu };
  'menu.deleted': { menu: Menu };
  /** `value` and `previous` are `'[secret]'` for `site_secret` and secret settings. */
  'option.updated': { name: string; value: unknown; previous: unknown; by: UserRef | null };
  /** A user template created or changed. */
  'template.saved': { template: Template };
  /**
   * Once per request, task run or job after anything that can change public pages. Kind `plugin` carries
   * `ids: [<plugin id>]` after a plugin's activation, deactivation, settings save or a resource write.
   */
  'content.changed': { kind: ContentChangeKind; ids: (number | string)[] };

  'media.uploaded': { media: Media; user?: User };
  'media.deleted': { media: Media; user?: User };
  'media.sizes_generated': { media: Media; user?: User };
  /** After a crop, rotate, flip or restore original (13.6); `content.changed` kind `media` follows. */
  'media.edited': { media: Media; user: User; ops: MediaEditOps };

  'comment.created': { comment: Comment; verdict: SpamVerdict };
  'comment.status_changed': { comment: Comment; from: CommentStatus; to: CommentStatus };

  /** `by` is null for the CLI, WXR import and public registration. */
  'user.created': { user: User; reassignTo?: number | null; by: UserRef | null };
  'user.deleted': { user: User; reassignTo?: number | null; by: UserRef | null };
  'user.updated': { user: User; previous: User };
  /** Also fires from `user set-role` and bulk role changes. */
  'user.role_changed': { user: User; from: Role; to: Role; by: UserRef | null };
  /** An invite created or resent. */
  'user.invited': { user: User; by: UserRef | null };

  /** The person set a password from an invite. */
  'auth.invite_accepted': { user: User };
  'auth.login': { user: User; ip: string; method: LoginMethod };
  'auth.login_failed': { login: string; ip: string; reason: LoginFailReason };
  'auth.logout': { user: User };
  'auth.password_changed': { user: User };
  'app_password.created': { user: User; id: number; name: string };
  'app_password.revoked': { user: User; id: number; by: UserRef | null };

  /** Every `api.audit.log` call (9.6, D62). `ip` is null outside a request. */
  'audit.logged': {
    source: string;
    action: string;
    target: string | null;
    detail: string | null;
    userId: number | null;
    ip: string | null;
  };

  'privacy.request_created': { request: PrivacyRequestRef; by: UserRef | null };
  /** The data subject confirmed, or an admin skipped confirmation. */
  'privacy.request_confirmed': { request: PrivacyRequestRef };
  /** The zip is built. */
  'privacy.export_ready': { request: PrivacyRequestRef };
  /** All erasers ran. */
  'privacy.erased': { request: PrivacyRequestRef; removed: number; retained: number };

  /** A delivery used its last retry (9.11). */
  'webhook.failed': { webhook: Webhook; delivery: WebhookDelivery };

  /** Update now wrote the request file (13.15). */
  'update.requested': { by: UserRef };
  /** At the next start, when status.json shows a finished run not yet reported. */
  'update.finished': { state: Extract<UpdateState, 'done' | 'rolled_back' | 'failed'>; from: string | null; to: string | null };

  /** A WXR import or dry run ended (13.16); `jobId` is null when `folio import-wxr` ran it. */
  'import.finished': { jobId: number | null; counts: ImportCounts; dryRun: boolean };
  /** After a real import; the redirects plugin turns these into rules. */
  'import.old_paths': ImportOldPath[];

  /** A text action started (12.15); no text in the payload. */
  'editor.text_action_run': { id: string; user: User; context: TextActionContext; postId: number | null };

  'mail.sent': { message: SentMailMessage; transport: string; messageId: string | null };
  'mail.failed': { message: SentMailMessage; transport: string; error: string };

  /**
   * Every request, from `res.on('finish')`, cache hits included. `servedBy` is `res.locals.folioServedBy` when a
   * middleware set it (9.10), else `core`. `lang` is null outside the site areas; `referrer` and `contentType`
   * are '' when absent.
   */
  'request.finished': {
    area: RequestArea;
    method: string;
    path: string;
    status: number;
    lang: string | null;
    userId: number | null;
    ip: string;
    userAgent: string;
    referrer: string;
    durationMs: number;
    contentType: string;
    servedBy: string;
  };
  /**
   * After core rendered a site page. `query` is the raw query string without `?` ('' when none); `startedAt` is
   * when the request arrived (ms); `maxAgeS` is null when no block lowered it.
   */
  'response.page_sent': {
    path: string;
    query: string;
    lang: string;
    status: number;
    html: string;
    headers: Record<string, string>;
    cacheable: boolean;
    maxAgeS: number | null;
    startedAt: number;
  };
  /** Before the 404 page renders; `referrer` is '' when absent. */
  'site.not_found': { path: string; lang: string; referrer: string; ip: string };

  'language.added': { code: string };
  'language.removed': { code: string };
  'job.finished': { job: Job };
}
