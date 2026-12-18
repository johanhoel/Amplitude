// Mail (PLAN 9.11, 3.5): a registry of transports and the core mails. Core sets `from`, runs the `mail.message`
// filter and sends through the last transport registered. With none, sending answers `not_configured` and nothing
// leaves the server. Core mails are written in the recipient's admin language from `server.mail.*` keys.
import type { Database } from 'better-sqlite3';
import type { MailResult, MailTransport } from '@folio/plugin-api';
import type { MailMessage, SentMailMessage, User } from '@folio/shared/hooks';
import { getOption, getOptionIn } from '../db/options.js';
import { adminLanguage } from '../i18n/admin-language.js';
import { translatorFor } from '../i18n/catalogs.js';
import type { Logger } from '../log.js';
import { applyFilters, doAction } from './hooks.js';

export type { MailMessage, MailResult, MailTransport };

/** The mails core sends (3.5). */
export type CoreMailKind =
  | 'reset'
  | 'new_user'
  | 'invite'
  | 'comment_notify'
  | 'comment_moderate'
  | 'privacy_confirm'
  | 'privacy_export_ready'
  | 'privacy_erased';

/**
 * Purpose and key prefix of each core mail. The subject is `<prefix>.subject` and the text `<prefix>.body`, both in
 * the admin domain; comment mails live in the `comments` area (3.3), the others in `server`.
 */
export const CORE_MAILS: Readonly<Record<CoreMailKind, { purpose: string; prefix: string }>> = {
  reset: { purpose: 'password-reset', prefix: 'server.mail.reset' },
  new_user: { purpose: 'new-user', prefix: 'server.mail.new_user' },
  invite: { purpose: 'invite', prefix: 'server.mail.invite' },
  comment_notify: { purpose: 'comment-notify', prefix: 'comments.mail.notify' },
  comment_moderate: { purpose: 'comment-moderation', prefix: 'comments.mail.moderate' },
  privacy_confirm: { purpose: 'privacy-confirm', prefix: 'server.mail.privacy_confirm' },
  privacy_export_ready: { purpose: 'privacy-export-ready', prefix: 'server.mail.privacy_export_ready' },
  privacy_erased: { purpose: 'privacy-erased', prefix: 'server.mail.privacy_erased' },
};

const transports: { transport: MailTransport; owner: string }[] = [];
let db: Database | null = null;
let log: Logger | null = null;

export function initMail(opts: { db: Database; log: Logger }): void {
  db = opts.db;
  log = opts.log;
}

/** Adds a transport (`api.mailTransport.register`); the last one registered sends. */
export function registerTransport(t: MailTransport, owner = 'core'): void {
  unregisterTransport(t.id);
  transports.push({ transport: t, owner });
}

export function unregisterTransport(id: string): void {
  for (let i = transports.length - 1; i >= 0; i--) if (transports[i]?.transport.id === id) transports.splice(i, 1);
}

export function unregisterOwner(owner: string): void {
  for (let i = transports.length - 1; i >= 0; i--) if (transports[i]?.owner === owner) transports.splice(i, 1);
}

/** The transport that sends now, or null (the dashboard's "Email is not set up" and site health read it). */
export function activeTransport(): MailTransport | null {
  return transports[transports.length - 1]?.transport ?? null;
}

/** Forgets every transport (tests). */
export function resetMail(): void {
  transports.length = 0;
}

/** Quotes a display name for a From header; drops characters that could break the header. */
function fromHeader(name: string, address: string): string {
  const clean = name.replace(/[\r\n"<>\\]/g, '').trim();
  return clean === '' ? address : `"${clean}" <${address}>`;
}

function senderOf(d: Database): string {
  const lang = getOption<string | null>(d, 'default_language') ?? 'en';
  const name = getOption<string>(d, 'mail_from_name') || getOptionIn<string>(d, 'site_title', lang, '') || 'Folio';
  const address = getOption<string>(d, 'mail_from_address') || getOption<string>(d, 'admin_email', '') || 'folio@localhost';
  return fromHeader(name, address);
}

/** Sends a message (9.11): sets `from`, applies `mail.message`, uses the active transport. */
export async function sendMail(msg: MailMessage): Promise<MailResult> {
  const transport = activeTransport();
  if (!transport) return { status: 'not_configured' };
  if (!db) throw new Error('runtime/mail.ts: initMail() has not run');
  const filtered = await applyFilters('mail.message', msg, { purpose: msg.purpose });
  const message: SentMailMessage = { ...filtered, from: senderOf(db) };
  try {
    const sent = await transport.send(message);
    await doAction('mail.sent', { message, transport: transport.id, messageId: sent.messageId ?? null });
    return sent.messageId !== undefined ? { status: 'sent', messageId: sent.messageId } : { status: 'sent' };
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    log?.error('mail failed', { purpose: msg.purpose, transport: transport.id, error });
    await doAction('mail.failed', { message, transport: transport.id, error });
    return { status: 'failed', error };
  }
}

/**
 * Sends a core mail (3.5): subject and text from the kind's keys in the recipient's admin language (`users.locale`,
 * else `admin_language`); a plain address gets `admin_language`. `{site}` and `{siteUrl}` are always available.
 */
export async function sendCoreMail(kind: CoreMailKind, to: User | string, vars: Record<string, string>): Promise<MailResult> {
  if (!activeTransport()) return { status: 'not_configured' };
  if (!db) throw new Error('runtime/mail.ts: initMail() has not run');
  const { purpose, prefix } = CORE_MAILS[kind];
  const recipient = typeof to === 'string' ? null : to;
  const lang = adminLanguage(recipient, db);
  const all = {
    site: getOptionIn<string>(db, 'site_title', lang, '') || 'Folio',
    siteUrl: getOption<string>(db, 'site_url', ''),
    ...(recipient ? { name: recipient.displayName, login: recipient.login } : {}),
    ...vars,
  };
  // i18n-keys: server.mail.reset.subject server.mail.reset.body server.mail.new_user.subject server.mail.new_user.body
  // i18n-keys: server.mail.invite.subject server.mail.invite.body server.mail.privacy_confirm.subject
  // i18n-keys: server.mail.privacy_confirm.body server.mail.privacy_export_ready.subject
  // i18n-keys: server.mail.privacy_export_ready.body server.mail.privacy_erased.subject server.mail.privacy_erased.body
  const tr = translatorFor('admin', lang);
  return sendMail({
    to: typeof to === 'string' ? to : to.email,
    subject: tr(`${prefix}.subject`, all),
    text: tr(`${prefix}.body`, all),
    purpose,
    lang,
  });
}
