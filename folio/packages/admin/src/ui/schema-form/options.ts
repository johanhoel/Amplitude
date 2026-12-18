// Option lists of select, radio and checkboxes fields (PLAN 9.5): a fixed Option[] or a source loaded when the form
// shows. Each source maps to one GET route of 7.4, or to a list in @folio/shared.
import { ROLES } from '@folio/shared/caps';
import { labelText, type Option, type OptionSource } from '@folio/shared/fields';
import { PUBLIC_ICONS, SOCIAL_SERVICES } from '@folio/shared/icons';
import { useQuery } from '@tanstack/react-query';
import { api } from '../../app/api';
import type { Translate } from '../../app/i18n';
import type { ChoiceOption } from '../ChoiceGroup';
import { iconLabel } from '../icons';

export interface FieldOptions {
  options: ChoiceOption[];
  status: 'ready' | 'loading' | 'error';
}

type Loose = Record<string, unknown>;

function isObject(value: unknown): value is Loose {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function str(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/** Text that may be literal ('=Recipes') or already translated by the server. */
function plain(value: unknown): string | undefined {
  const s = str(value);
  return s?.startsWith('=') ? s.slice(1) : s;
}

/** The entries of a registry the server sends as a list or as an object keyed by name. */
function entriesOf(data: unknown): [string, Loose][] {
  const list = isObject(data) && Array.isArray(data['items']) ? data['items'] : data;
  if (Array.isArray(list)) {
    return list.filter(isObject).map((item) => [str(item['name']) ?? str(item['id']) ?? str(item['slug']) ?? '', item]);
  }
  if (isObject(list)) return Object.entries(list).map(([key, item]) => [key, isObject(item) ? item : { label: item }]);
  return [];
}

/** The plural label of a post type or taxonomy registry entry, else its name. */
function registryLabel(name: string, item: Loose): string {
  const labels = item['labels'];
  if (isObject(labels)) return plain(labels['plural']) ?? plain(labels['singular']) ?? name;
  return plain(item['label']) ?? name;
}


/** Brand names stay as the brands write them; the two words that are not brands are translated. */
const SOCIAL_NAMES: Readonly<Record<string, string>> = {
  rss: 'RSS',
  facebook: 'Facebook',
  instagram: 'Instagram',
  linkedin: 'LinkedIn',
  x: 'X',
  bluesky: 'Bluesky',
  mastodon: 'Mastodon',
  threads: 'Threads',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  github: 'GitHub',
  pinterest: 'Pinterest',
  whatsapp: 'WhatsApp',
  telegram: 'Telegram',
  discord: 'Discord',
  twitch: 'Twitch',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  vimeo: 'Vimeo',
};

/** Options that need no request. */
function localOptions(source: OptionSource, t: Translate): ChoiceOption[] | null {
  if (source === 'roles') {
    // i18n-keys: shell.role.administrator shell.role.editor shell.role.author shell.role.contributor
    // i18n-keys: shell.role.subscriber
    return ROLES.map((role) => ({ value: role, label: t(`shell.role.${role}`) }));
  }
  if (source === 'icons') return PUBLIC_ICONS.map((icon) => ({ value: icon, label: iconLabel(icon) }));
  if (source === 'socialServices') {
    return SOCIAL_SERVICES.map((service) => ({
      value: service,
      // i18n-keys: shell.social.email shell.social.link
      label: SOCIAL_NAMES[service] ?? t(`shell.social.${service}`),
    }));
  }
  return null;
}

async function loadOptions(source: RemoteSource, routeBase: string, lang: string | undefined, signal: AbortSignal): Promise<ChoiceOption[]> {
  if (typeof source === 'object') {
    const list = await api.get<unknown>(`${routeBase}${source.route}`, { signal });
    return (Array.isArray(list) ? list : [])
      .filter(isObject)
      .map((o) => ({ value: str(o['value']) ?? '', label: plain(o['label']) ?? str(o['value']) ?? '' }))
      .filter((o) => o.value !== '');
  }
  switch (source) {
    case 'postTypes':
    case 'taxonomies': {
      const data = await api.get<unknown>(source === 'postTypes' ? '/post-types' : '/taxonomies', { signal });
      return entriesOf(data).map(([name, item]) => ({ value: name, label: registryLabel(name, item) }));
    }
    case 'languages': {
      const data = await api.get<unknown>('/languages', { signal });
      return entriesOf(data).map(([, item]) => ({ value: str(item['code']) ?? '', label: plain(item['name']) ?? str(item['code']) ?? '' }));
    }
    case 'menus': {
      const data = await api.get<unknown>('/menus', { query: { lang }, signal });
      return entriesOf(data).map(([, item]) => ({
        value: str(item['translationGroup']) ?? String(item['id'] ?? ''),
        label: plain(item['name']) ?? '',
      }));
    }
    case 'pages': {
      const data = await api.get<unknown>('/posts', {
        query: { type: 'page', lang, orderBy: 'title', order: 'asc', perPage: 100 },
        signal,
      });
      return entriesOf(data).map(([, item]) => ({
        value: str(item['translationGroup']) ?? String(item['id'] ?? ''),
        label: plain(item['title']) ?? String(item['id'] ?? ''),
      }));
    }
    case 'menuLocations':
    case 'layouts': {
      const theme = await api.get<Loose>('/theme', { signal });
      const part = theme[source];
      return entriesOf(part).map(([name, item]) => ({ value: name, label: plain(item['label']) ?? name }));
    }
  }
}

export type RemoteSource = Exclude<OptionSource, 'roles' | 'icons' | 'socialServices'>;

/**
 * The options of a select, radio or checkboxes field when they need no request (an Option[] list, roles, icons,
 * social services), translated; null for a source that loads from the server (useRemoteOptions).
 */
export function fixedOptions(options: Option[] | OptionSource, t: Translate, adminT: Translate): ChoiceOption[] | null {
  if (Array.isArray(options)) return options.map((o) => ({ value: o.value, label: labelText(o.label, t) }));
  return localOptions(options, adminT);
}

/** The options of a source that loads from the server, through TanStack Query. */
export function useRemoteOptions(source: RemoteSource, context: { routeBase?: string; lang?: string } = {}): FieldOptions {
  const routeBase = context.routeBase ?? '';
  const query = useQuery({
    queryKey: ['field-options', source, routeBase, context.lang],
    staleTime: 60_000,
    queryFn: ({ signal }) => loadOptions(source, routeBase, context.lang, signal),
  });
  if (query.isError) return { options: [], status: 'error' };
  return { options: (query.data ?? []).filter((o) => o.value !== ''), status: query.data ? 'ready' : 'loading' };
}
