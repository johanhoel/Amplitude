// Embed links (PLAN 4.5, 14.9, D63). parseEmbedUrl turns a pasted link into a provider and an id; buildEmbed turns
// the stored provider and id back into the frame `src` and the provider's own page. Neither fetches anything, and
// only the parts checked here reach the `src`: an id, a map view or a Google `pb` value, never the pasted URL.
import { cleanUrl } from './url.js';

export const EMBED_PROVIDERS = ['youtube', 'vimeo', 'spotify', 'soundcloud', 'openstreetmap', 'google-maps'] as const;
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number];

/** The `aspect` values of `core/embed`. */
export const EMBED_ASPECTS = ['16/9', '4/3', '1/1', '9/16'] as const;
export type EmbedAspect = (typeof EMBED_ASPECTS)[number];

/** What a provider plays: picks the placeholder's button label (`site.embed.load_video`, `load_audio`, `load_map`). */
export type EmbedMedia = 'video' | 'audio' | 'map';

/** The service's own name, the same in every language (`{provider}` in `site.embed.*`). */
export const EMBED_PROVIDER_NAMES: Readonly<Record<EmbedProvider, string>> = {
  youtube: 'YouTube',
  vimeo: 'Vimeo',
  spotify: 'Spotify',
  soundcloud: 'SoundCloud',
  openstreetmap: 'OpenStreetMap',
  'google-maps': 'Google Maps',
};

export const EMBED_PROVIDER_MEDIA: Readonly<Record<EmbedProvider, EmbedMedia>> = {
  youtube: 'video',
  vimeo: 'video',
  spotify: 'audio',
  soundcloud: 'audio',
  openstreetmap: 'map',
  'google-maps': 'map',
};

/** The origins every frame `src` starts with: the `frame-src` hosts of the public and admin CSP (14.6). */
export const EMBED_FRAME_ORIGINS = [
  'https://www.youtube-nocookie.com',
  'https://player.vimeo.com',
  'https://open.spotify.com',
  'https://w.soundcloud.com',
  'https://www.openstreetmap.org',
  'https://www.google.com',
] as const;

export interface EmbedInfo {
  provider: EmbedProvider;
  /**
   * What `core/embed` stores next to the URL. YouTube: the video id. Vimeo: the id, or `<id>/<hash>` for an
   * unlisted video. Spotify: `<kind>/<id>`. SoundCloud: the path, `<user>/<track>` or `<user>/sets/<set>`, with
   * an optional `s-` secret segment. OpenStreetMap: the canonical query, `bbox=<w,s,e,n>&layer=<layer>` and an
   * optional `&marker=<lat,lon>`. Google Maps: the `pb` value.
   */
  embedId: string;
  /** The iframe `src`, written only into `data-folio-embed-src` on the site (4.5). */
  src: string;
  /** The provider's own page for the "Open on {provider}" link. */
  url: string;
  /** A suggested aspect: 9/16 for YouTube Shorts, 4/3 for maps, else 16/9. */
  aspect: EmbedAspect;
}

export function isEmbedProvider(s: unknown): s is EmbedProvider {
  return typeof s === 'string' && (EMBED_PROVIDERS as readonly string[]).includes(s);
}

const MAX_INPUT = 4096;

type Found = { provider: EmbedProvider; embedId: string; aspect?: EmbedAspect };

function toUrl(input: string): URL | null {
  if (typeof input !== 'string' || input.length > MAX_INPUT) return null;
  const s = cleanUrl(input);
  if (!/^https?:\/\//i.test(s)) return null;
  let u: URL;
  try {
    u = new URL(s);
  } catch {
    return null;
  }
  if (u.username !== '' || u.password !== '' || u.port !== '') return null;
  return u;
}

function segments(u: URL): string[] {
  return u.pathname.split('/').filter((s) => s !== '');
}

// YouTube ------------------------------------------------------------------------------------------------------

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
  'youtube-nocookie.com',
  'www.youtube-nocookie.com',
]);

function youtube(u: URL): Found | null {
  const segs = segments(u);
  let id: string | null = null;
  let shorts = false;
  if (u.hostname === 'youtu.be') {
    if (segs.length === 1) id = segs[0] ?? null;
  } else if (YOUTUBE_HOSTS.has(u.hostname)) {
    if (segs.length === 1 && segs[0] === 'watch') id = u.searchParams.get('v');
    else if (segs.length === 2 && ['embed', 'shorts', 'live', 'v'].includes(segs[0] ?? '')) {
      id = segs[1] ?? null;
      shorts = segs[0] === 'shorts';
    }
  }
  // `videoseries` has the length of an id, but stands for a playlist.
  if (id === null || !YOUTUBE_ID.test(id) || id === 'videoseries') return null;
  return shorts ? { provider: 'youtube', embedId: id, aspect: '9/16' } : { provider: 'youtube', embedId: id };
}

// Vimeo --------------------------------------------------------------------------------------------------------

const VIMEO_ID = /^[0-9]{1,12}$/;
const VIMEO_HASH = /^[0-9a-f]{6,24}$/;
const VIMEO_EMBED_ID = /^([0-9]{1,12})(?:\/([0-9a-f]{6,24}))?$/;

function vimeo(u: URL): Found | null {
  const segs = segments(u);
  let id: string | undefined;
  let hash: string | null | undefined;
  if (u.hostname === 'player.vimeo.com') {
    if (segs.length === 2 && segs[0] === 'video') {
      id = segs[1];
      hash = u.searchParams.get('h');
    }
  } else if (u.hostname === 'vimeo.com' || u.hostname === 'www.vimeo.com') {
    const [a, b, c, d] = segs;
    if (segs.length === 1) id = a;
    else if (segs.length === 2 && VIMEO_ID.test(a ?? '')) [id, hash] = [a, b];
    else if (segs.length === 3 && a === 'channels') id = c;
    else if (segs.length === 4 && a === 'groups' && c === 'videos') id = d;
    else if (segs.length === 4 && (a === 'showcase' || a === 'album') && c === 'video') id = d;
  }
  if (id === undefined || !VIMEO_ID.test(id)) return null;
  if (hash !== undefined && hash !== null && !VIMEO_HASH.test(hash)) return null;
  return { provider: 'vimeo', embedId: hash ? `${id}/${hash}` : id };
}

// Spotify ------------------------------------------------------------------------------------------------------

const SPOTIFY_KINDS = ['track', 'album', 'playlist', 'episode', 'show', 'artist'] as const;
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const SPOTIFY_EMBED_ID = /^(track|album|playlist|episode|show|artist)\/([A-Za-z0-9]{22})$/;

function spotify(u: URL): Found | null {
  if (u.hostname !== 'open.spotify.com') return null;
  let segs = segments(u);
  if (/^intl-[a-z]{2}(?:[-_][a-z]{2,4})?$/i.test(segs[0] ?? '')) segs = segs.slice(1);
  if (segs[0] === 'embed' || segs[0] === 'embed-podcast') segs = segs.slice(1);
  const [kind, id] = segs;
  if (segs.length !== 2 || !(SPOTIFY_KINDS as readonly string[]).includes(kind ?? '') || !SPOTIFY_ID.test(id ?? '')) {
    return null;
  }
  return { provider: 'spotify', embedId: `${kind}/${id}` };
}

// SoundCloud ---------------------------------------------------------------------------------------------------

const SOUNDCLOUD_HOSTS = new Set(['soundcloud.com', 'www.soundcloud.com', 'm.soundcloud.com']);
const SOUNDCLOUD_NAME = /^[A-Za-z0-9_-]{1,100}$/;
const SOUNDCLOUD_SECRET = /^s-[A-Za-z0-9]{1,40}$/;
const SOUNDCLOUD_EMBED_ID =
  /^[A-Za-z0-9_-]{1,100}\/(?:sets\/)?[A-Za-z0-9_-]{1,100}(?:\/s-[A-Za-z0-9]{1,40})?$/;
// First segments that are SoundCloud's own pages, not a user.
const SOUNDCLOUD_RESERVED = new Set([
  'charts',
  'discover',
  'feed',
  'home',
  'jobs',
  'logout',
  'messages',
  'mobile',
  'notifications',
  'pages',
  'people',
  'popular',
  'pro',
  'search',
  'settings',
  'signin',
  'stations',
  'stream',
  'tags',
  'terms-of-use',
  'upload',
  'you',
]);
// Second segments that are tabs of a user's profile, not a track.
const SOUNDCLOUD_PROFILE_TABS = new Set([
  'albums',
  'comments',
  'followers',
  'following',
  'likes',
  'popular-tracks',
  'reposts',
  'sets',
  'spotlight',
  'toptracks',
  'tracks',
]);

function soundcloudPath(segs: readonly string[]): string | null {
  const parts = [...segs];
  const last = parts[parts.length - 1] ?? '';
  const secret = SOUNDCLOUD_SECRET.test(last) ? parts.pop() : undefined;
  const [user, second, third] = parts;
  if (user === undefined || !SOUNDCLOUD_NAME.test(user) || SOUNDCLOUD_RESERVED.has(user.toLowerCase())) return null;
  let path: string;
  if (parts.length === 2 && second !== undefined && SOUNDCLOUD_NAME.test(second)) {
    if (SOUNDCLOUD_PROFILE_TABS.has(second.toLowerCase())) return null;
    path = `${user}/${second}`;
  } else if (parts.length === 3 && second === 'sets' && third !== undefined && SOUNDCLOUD_NAME.test(third)) {
    path = `${user}/sets/${third}`;
  } else {
    return null;
  }
  return secret === undefined ? path : `${path}/${secret}`;
}

function soundcloud(u: URL): Found | null {
  if (u.hostname === 'w.soundcloud.com') {
    // The player URL: read its `url` parameter once; a player inside a player is refused.
    if (segments(u)[0] !== 'player') return null;
    const inner = u.searchParams.get('url');
    const innerUrl = inner === null ? null : toUrl(inner);
    if (innerUrl === null || !SOUNDCLOUD_HOSTS.has(innerUrl.hostname)) return null;
    return soundcloud(innerUrl);
  }
  if (!SOUNDCLOUD_HOSTS.has(u.hostname)) return null;
  const path = soundcloudPath(segments(u));
  return path === null ? null : { provider: 'soundcloud', embedId: path };
}

// OpenStreetMap ------------------------------------------------------------------------------------------------

const OSM_HOSTS = new Set(['openstreetmap.org', 'www.openstreetmap.org']);
const OSM_LAYERS = ['mapnik', 'cyclosm', 'cyclemap', 'transportmap', 'hot'] as const;
const OSM_DEFAULT_ZOOM = 15;
const OSM_MAX_ZOOM = 20;
const COORD = /^[+-]?\d{1,3}(?:\.\d{1,15})?$/;
const NUM6 = String.raw`-?\d{1,3}(?:\.\d{1,6})?`;
const OSM_EMBED_ID = new RegExp(
  `^bbox=(${NUM6}),(${NUM6}),(${NUM6}),(${NUM6})&layer=(${OSM_LAYERS.join('|')})(?:&marker=(${NUM6}),(${NUM6}))?$`,
);

/** A number rounded to 6 decimals, without trailing zeros, never in exponent form. */
function fmt(n: number): string {
  const r = Math.round(n * 1e6) / 1e6;
  return String(Object.is(r, -0) ? 0 : r);
}

function coord(s: string | null | undefined, max: number): number | null {
  if (s === null || s === undefined || !COORD.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) && Math.abs(n) <= max ? n : null;
}

function wrapLon(lon: number): number {
  return lon >= -180 && lon <= 180 ? lon : ((((lon + 180) % 360) + 360) % 360) - 180;
}

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function osmQuery(bbox: [number, number, number, number], layer: string, marker: [number, number] | null): string {
  const q = `bbox=${bbox.map(fmt).join(',')}&layer=${layer}`;
  return marker === null ? q : `${q}&marker=${fmt(marker[0])},${fmt(marker[1])}`;
}

/** The bbox the extra-blocks map uses too (docs/plugins.md): span = 360 / 2^zoom around the centre. */
function bboxAround(lat: number, lon: number, zoom: number): [number, number, number, number] {
  const span = 360 / 2 ** zoom;
  return [
    clamp(lon - span, -180, 180),
    clamp(lat - span / 2, -90, 90),
    clamp(lon + span, -180, 180),
    clamp(lat + span / 2, -90, 90),
  ];
}

function openstreetmap(u: URL): Found | null {
  if (!OSM_HOSTS.has(u.hostname)) return null;
  const segs = segments(u);
  if (segs.length === 2 && segs[0] === 'export' && segs[1] === 'embed.html') {
    const parts = (u.searchParams.get('bbox') ?? '').split(',');
    if (parts.length !== 4) return null;
    const [w, s, e, n] = [coord(parts[0], 180), coord(parts[1], 90), coord(parts[2], 180), coord(parts[3], 90)];
    if (w === null || s === null || e === null || n === null || !(w < e) || !(s < n)) return null;
    const layerParam = u.searchParams.get('layer');
    const layer = (OSM_LAYERS as readonly string[]).includes(layerParam ?? '') ? (layerParam as string) : 'mapnik';
    const markerParam = u.searchParams.get('marker');
    let marker: [number, number] | null = null;
    if (markerParam !== null) {
      const [lat, lon] = markerParam.split(',');
      const mlat = coord(lat, 90);
      const mlon = coord(lon, 180);
      if (mlat === null || mlon === null || markerParam.split(',').length !== 2) return null;
      marker = [mlat, mlon];
    }
    return { provider: 'openstreetmap', embedId: osmQuery([w, s, e, n], layer, marker), aspect: '4/3' };
  }

  // `#map=<zoom>/<lat>/<lon>` (with or without `?mlat=&mlon=`), or `?mlat=&mlon=` with an optional `zoom`.
  let view: { zoom: number; lat: number; lon: number } | null = null;
  const hash = u.hash.replace(/^#/, '');
  for (const part of hash.split('&')) {
    const m = /^map=(\d{1,2})\/([^/]+)\/([^/]+)$/.exec(part);
    if (m === null) continue;
    const zoom = Number(m[1]);
    const lat = coord(m[2], 90);
    const lon = coord(m[3], 1080);
    if (zoom > OSM_MAX_ZOOM || lat === null || lon === null) return null;
    view = { zoom, lat, lon: wrapLon(lon) };
  }
  const hasMarker = u.searchParams.has('mlat') || u.searchParams.has('mlon');
  let marker: [number, number] | null = null;
  if (hasMarker) {
    const mlat = coord(u.searchParams.get('mlat'), 90);
    const mlon = coord(u.searchParams.get('mlon'), 1080);
    if (mlat === null || mlon === null) return null;
    marker = [mlat, wrapLon(mlon)];
  }
  if (view === null && marker !== null) {
    const zoomParam = u.searchParams.get('zoom');
    let zoom = OSM_DEFAULT_ZOOM;
    if (zoomParam !== null) {
      if (!/^\d{1,2}$/.test(zoomParam) || Number(zoomParam) > OSM_MAX_ZOOM) return null;
      zoom = Number(zoomParam);
    }
    view = { zoom, lat: marker[0], lon: marker[1] };
  }
  if (view === null) return null;
  const pin: [number, number] = marker ?? [view.lat, view.lon];
  return {
    provider: 'openstreetmap',
    embedId: osmQuery(bboxAround(view.lat, view.lon, view.zoom), 'mapnik', pin),
    aspect: '4/3',
  };
}

// Google Maps --------------------------------------------------------------------------------------------------

// The `pb` value of a Google Maps embed URL: `!1m18!1m12!...`, percent escapes allowed, no `&`, `#`, quotes or
// spaces, so nothing else can ride along into the `src`.
const GOOGLE_PB = /^![0-9A-Za-z!._~%:+,/=*-]{1,3000}$/;

function isGooglePb(pb: string): boolean {
  return GOOGLE_PB.test(pb) && !/%(?![0-9A-Fa-f]{2})/.test(pb);
}

function googleMaps(u: URL): Found | null {
  if (u.hostname !== 'www.google.com' && u.hostname !== 'google.com') return null;
  if (u.pathname !== '/maps/embed') return null;
  const pbs = u.search
    .replace(/^\?/, '')
    .split('&')
    .filter((p) => p.startsWith('pb='))
    .map((p) => p.slice(3));
  const pb = pbs[0];
  if (pbs.length !== 1 || pb === undefined || !isGooglePb(pb)) return null;
  return { provider: 'google-maps', embedId: pb, aspect: '4/3' };
}

// --------------------------------------------------------------------------------------------------------------

const PARSERS: Array<(u: URL) => Found | null> = [youtube, vimeo, spotify, soundcloud, openstreetmap, googleMaps];

/**
 * Reads a pasted link (PLAN 4.5): youtube.com and youtu.be (watch, embed, shorts and live links), vimeo.com and
 * player.vimeo.com, open.spotify.com, soundcloud.com (tracks and sets, and the w.soundcloud.com player URL),
 * openstreetmap.org (a `#map=<zoom>/<lat>/<lon>` fragment, `?mlat=&mlon=` parameters or an `/export/embed.html`
 * URL, of which only `bbox`, `layer` and `marker` are kept) and Google Maps embed URLs
 * (`https://www.google.com/maps/embed?pb=...`, of which only `pb` is kept). `http:` is read as `https:`.
 * Returns null for anything else, which the save pipeline and `GET /api/v1/embed/resolve` answer with 422
 * `embed_provider_not_allowed`.
 */
export function parseEmbedUrl(url: string): EmbedInfo | null {
  const u = toUrl(url);
  if (u === null) return null;
  for (const parse of PARSERS) {
    const found = parse(u);
    if (found === null) continue;
    const info = buildEmbed(found.provider, found.embedId);
    if (info === null) return null;
    return found.aspect === undefined ? info : { ...info, aspect: found.aspect };
  }
  return null;
}

function googleUrl(pb: string, src: string): string {
  const lon = /!2d(-?\d{1,3}(?:\.\d+)?)/.exec(pb)?.[1];
  const lat = /!3d(-?\d{1,3}(?:\.\d+)?)/.exec(pb)?.[1];
  const la = coord(lat, 90);
  const lo = coord(lon, 180);
  if (la === null || lo === null) return src;
  return `https://www.google.com/maps/search/?api=1&query=${fmt(la)},${fmt(lo)}`;
}

function osmInfo(embedId: string): EmbedInfo | null {
  const m = OSM_EMBED_ID.exec(embedId);
  if (m === null) return null;
  const w = coord(m[1], 180);
  const s = coord(m[2], 90);
  const e = coord(m[3], 180);
  const n = coord(m[4], 90);
  if (w === null || s === null || e === null || n === null || !(w < e) || !(s < n)) return null;
  let lat = (s + n) / 2;
  let lon = (w + e) / 2;
  let pinned = false;
  if (m[6] !== undefined) {
    const mlat = coord(m[6], 90);
    const mlon = coord(m[7], 180);
    if (mlat === null || mlon === null) return null;
    [lat, lon, pinned] = [mlat, mlon, true];
  }
  const zoom = clamp(Math.round(Math.log2(360 / ((e - w) / 2))), 0, OSM_MAX_ZOOM);
  const view = `#map=${zoom}/${fmt(lat)}/${fmt(lon)}`;
  return {
    provider: 'openstreetmap',
    embedId,
    src: `https://www.openstreetmap.org/export/embed.html?${embedId}`,
    url: pinned
      ? `https://www.openstreetmap.org/?mlat=${fmt(lat)}&mlon=${fmt(lon)}${view}`
      : `https://www.openstreetmap.org/${view}`,
    aspect: '4/3',
  };
}

/**
 * The frame `src` and the provider page of a stored provider and `embedId`, checked again, so a tampered document
 * cannot point a frame anywhere else. Null when the pair is not one parseEmbedUrl could have produced.
 */
export function buildEmbed(provider: string, embedId: string): EmbedInfo | null {
  if (typeof embedId !== 'string' || embedId === '' || embedId.length > 3100) return null;
  switch (provider) {
    case 'youtube':
      if (!YOUTUBE_ID.test(embedId) || embedId === 'videoseries') return null;
      return {
        provider,
        embedId,
        src: `https://www.youtube-nocookie.com/embed/${embedId}`,
        url: `https://www.youtube.com/watch?v=${embedId}`,
        aspect: '16/9',
      };
    case 'vimeo': {
      const m = VIMEO_EMBED_ID.exec(embedId);
      if (m === null) return null;
      const [, id, hash] = m;
      return {
        provider,
        embedId,
        src: hash ? `https://player.vimeo.com/video/${id}?h=${hash}&dnt=1` : `https://player.vimeo.com/video/${id}?dnt=1`,
        url: hash ? `https://vimeo.com/${id}/${hash}` : `https://vimeo.com/${id}`,
        aspect: '16/9',
      };
    }
    case 'spotify':
      if (!SPOTIFY_EMBED_ID.test(embedId)) return null;
      return {
        provider,
        embedId,
        src: `https://open.spotify.com/embed/${embedId}`,
        url: `https://open.spotify.com/${embedId}`,
        aspect: '16/9',
      };
    case 'soundcloud': {
      if (!SOUNDCLOUD_EMBED_ID.test(embedId) || soundcloudPath(embedId.split('/')) !== embedId) return null;
      const url = `https://soundcloud.com/${embedId}`;
      return { provider, embedId, src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}`, url, aspect: '16/9' };
    }
    case 'openstreetmap':
      return osmInfo(embedId);
    case 'google-maps': {
      if (!isGooglePb(embedId)) return null;
      const src = `https://www.google.com/maps/embed?pb=${embedId}`;
      return { provider, embedId, src, url: googleUrl(embedId, src), aspect: '4/3' };
    }
    default:
      return null;
  }
}

/**
 * The `src` of a pasted `<iframe>` snippet (the "Embed a map" code Google Maps and OpenStreetMap hand out), with
 * `&amp;` read back as `&`, so the editor can pass it to parseEmbedUrl. Nothing else of the snippet is used.
 */
export function extractIframeSrc(text: string): string | null {
  if (typeof text !== 'string' || text.length > 20_000) return null;
  const m = /<iframe\b[^>]*?\ssrc\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(text);
  const raw = m?.[1] ?? m?.[2] ?? m?.[3];
  if (raw === undefined) return null;
  const src = raw.replace(/&amp;/gi, '&').trim();
  return src === '' ? null : src;
}
