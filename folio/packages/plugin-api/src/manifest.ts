// plugin.json (PLAN 9.3): the manifest type, the API parts a plugin can declare in `uses`, and the zod schema the
// loader (9.4), the zip installer and scripts/check-plugins.mjs validate with. The loader also checks what this
// schema cannot see: the id equals the folder name, `requires.folio` matches the running version (semver), and an
// installed plugin does not reuse a bundled id.
import { ROLES, isPluginCapabilityName, type Role } from '@folio/shared/caps';
import { FIELD_TYPES, fieldsToZod, type FieldSchema } from '@folio/shared/fields';
import { z } from 'zod';

/** API parts a plugin calls (9.6). Calling a part the manifest does not declare throws. */
export const PLUGIN_USES = [
  'blocks',
  'content',
  'routes.api',
  'routes.public',
  'middleware',
  'assets',
  'admin',
  'resources',
  'settings',
  'storage',
  'db',
  'files',
  'jobs',
  'tasks',
  'mail',
  'mail.transport',
  'http',
  'auth',
  'media',
  'translation',
  'consent',
  'core.backup',
  'unfiltered',
  'privacy',
  'webhooks',
  'editor',
] as const;

export type PluginUse = (typeof PLUGIN_USES)[number];

/**
 * Which `uses` entry each guarded part of the API object needs (9.6), keyed by its path on the object. Parts not
 * listed are always there. `consent.record` needs none; `admin.registerCommand` is part of `admin`.
 */
export const API_PART_USES: Readonly<Record<string, PluginUse>> = {
  unfiltered: 'unfiltered',
  blocks: 'blocks',
  content: 'content',
  'routes.api': 'routes.api',
  'routes.public': 'routes.public',
  middleware: 'middleware',
  assets: 'assets',
  admin: 'admin',
  resources: 'resources',
  settings: 'settings',
  storage: 'storage',
  db: 'db',
  files: 'files',
  media: 'media',
  jobs: 'jobs',
  tasks: 'tasks',
  mail: 'mail',
  mailTransport: 'mail.transport',
  http: 'http',
  auth: 'auth',
  translation: 'translation',
  'consent.registerManager': 'consent',
  privacy: 'privacy',
  webhooks: 'webhooks',
  editor: 'editor',
  core: 'core.backup',
};

/** Plugin and theme ids (9.3, 5.1 `extensions.id`). */
export const PLUGIN_ID_RE = /^[a-z0-9][a-z0-9-]{1,63}$/;

/** Ids no plugin may take: they are path segments or names core uses (9.3). */
export const RESERVED_PLUGIN_IDS: readonly string[] = [
  'core',
  'folio',
  'admin',
  'api',
  'x',
  'site',
  'theme',
  'themes',
  'plugins',
  '_folio',
];

export interface PluginSettingsSection {
  id: string;
  /** A key in the plugin's domain (`sections.<id>`). */
  title: string;
  /** Keys of `settings`. */
  fields: string[];
}

/**
 * 9.3. `name` and `description` are English; the admin shows the translations at `manifest.name` and
 * `manifest.description` in the plugin's domain. Every other label is a key in `plugin.<id>`.
 */
export interface PluginManifest {
  /** PLUGIN_ID_RE, equals the folder name, not one of RESERVED_PLUGIN_IDS. */
  id: string;
  name: string;
  description: string;
  version: string;
  author: string;
  homepage?: string;
  /** `folio`: a semver range; `plugins`: plugin ids that must be active first. */
  requires: { folio: string; plugins?: string[] };
  /** 'dist/index.js' (bundled) or 'index.js'. */
  main: string;
  /** API parts this plugin calls (9.6); calling an undeclared part throws. */
  uses: PluginUse[];
  /** New capabilities and the roles that get them. */
  capabilities?: Record<string, Role[]>;
  /** The settings form (9.4). */
  settings?: Record<string, FieldSchema>;
  settingsSections?: PluginSettingsSection[];
  /** Default manage_options. */
  settingsCapability?: string;
  /** 'assets/icon.svg'. */
  icon?: string;
}

// Issue codes are keys under `server.validation.` (zodIssueMessage, 7.2).
const issue = (code: string, vars: Record<string, string | number> = {}) => ({ params: { code, ...vars } });

/** major.minor.patch with optional pre-release and build parts. */
const SEMVER_RE = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?$/;
/** A relative path inside the plugin folder: no leading slash, backslash or `..` segment. */
const RELATIVE_FILE_RE = /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]+$/;
const CAPABILITY_RE = /^[a-z][a-z0-9_]{0,63}$/;
const FIELD_KEY_RE = /^[a-zA-Z][a-zA-Z0-9_]{0,63}$/;

function isHttpUrl(s: string): boolean {
  try {
    const u = new URL(s);
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

/** A field definition as far as a manifest check can tell: an object with a known `type` and a string `label`. */
function isFieldLike(v: unknown): v is FieldSchema {
  if (typeof v !== 'object' || v === null) return false;
  const f = v as { type?: unknown; label?: unknown };
  return typeof f.label === 'string' && (FIELD_TYPES as readonly unknown[]).includes(f.type);
}

const pluginId = z.string().regex(PLUGIN_ID_RE);
const shortText = (max: number) => z.string().trim().min(1).max(max);

const manifestShape = z.strictObject({
  id: pluginId.refine((id) => !RESERVED_PLUGIN_IDS.includes(id), issue('invalid_value')),
  name: shortText(100),
  description: shortText(500),
  version: z.string().regex(SEMVER_RE),
  author: shortText(100),
  homepage: z.string().max(300).refine(isHttpUrl, issue('invalid_url')).optional(),
  requires: z.strictObject({
    folio: shortText(100),
    plugins: z.array(pluginId).max(20).optional(),
  }),
  main: z.string().max(200).regex(RELATIVE_FILE_RE).refine((p) => /\.m?js$/.test(p), issue('invalid_value')),
  uses: z.array(z.enum(PLUGIN_USES)),
  capabilities: z.record(z.string().regex(CAPABILITY_RE), z.array(z.enum(ROLES))).optional(),
  settings: z
    .record(z.string().regex(FIELD_KEY_RE), z.custom<FieldSchema>(isFieldLike, issue('invalid_value')))
    .optional(),
  settingsSections: z
    .array(
      z.strictObject({
        id: z.string().regex(/^[a-z][a-z0-9_-]{0,63}$/),
        title: shortText(200),
        fields: z.array(z.string()),
      }),
    )
    .optional(),
  settingsCapability: z.string().regex(CAPABILITY_RE).optional(),
  icon: z
    .string()
    .max(200)
    .regex(RELATIVE_FILE_RE)
    .refine((p) => p.startsWith('assets/'), issue('invalid_value'))
    .optional(),
});

/**
 * The manifest check. Besides the shape: `uses` and `requires.plugins` without repeats and without the plugin's
 * own id, capability names that carry the plugin id (6.1), sections that name existing settings fields, and
 * settings fields that `fieldsToZod` accepts.
 */
export const pluginManifestSchema: z.ZodType<PluginManifest> = manifestShape.superRefine((m, ctx) => {
  m.uses.forEach((use, i) => {
    if (m.uses.indexOf(use) !== i) ctx.addIssue({ code: 'custom', path: ['uses', i], ...issue('duplicate_value') });
  });
  (m.requires.plugins ?? []).forEach((dep, i, all) => {
    if (dep === m.id || all.indexOf(dep) !== i) {
      ctx.addIssue({ code: 'custom', path: ['requires', 'plugins', i], ...issue('invalid_value') });
    }
  });
  for (const cap of Object.keys(m.capabilities ?? {})) {
    if (!isPluginCapabilityName(m.id, cap)) {
      ctx.addIssue({ code: 'custom', path: ['capabilities', cap], ...issue('invalid_value') });
    }
  }
  const settings = m.settings ?? {};
  if (Object.keys(settings).length > 0) {
    try {
      fieldsToZod(settings);
    } catch {
      ctx.addIssue({ code: 'custom', path: ['settings'], ...issue('invalid_value') });
    }
  }
  (m.settingsSections ?? []).forEach((section, i) => {
    section.fields.forEach((field, j) => {
      if (!Object.hasOwn(settings, field)) {
        ctx.addIssue({ code: 'custom', path: ['settingsSections', i, 'fields', j], ...issue('invalid_value') });
      }
    });
  });
});

/** Validates a parsed plugin.json. */
export function parsePluginManifest(input: unknown): z.ZodSafeParseResult<PluginManifest> {
  return pluginManifestSchema.safeParse(input);
}
