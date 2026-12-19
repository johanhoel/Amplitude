// Fixtures for the content list, media library and media picker tests: the English catalog (the bundled
// locales/admin/**/en.json, nested screen catalogs included), demo posts and media, and a fake XMLHttpRequest for
// uploads with progress.
import type { Media, PostSummary } from '@folio/shared/hooks';
import type { Catalog } from '@folio/shared/i18n';
import { ENGLISH_CATALOG } from '../../src/app/i18n';

export const CATALOG: Catalog = ENGLISH_CATALOG;

export function demoPost(over: Partial<PostSummary> = {}): PostSummary {
  return {
    id: 1,
    type: 'page',
    status: 'published',
    lang: 'en',
    translationGroup: 'g1',
    title: 'About us',
    slug: 'about-us',
    link: 'http://localhost/about-us/',
    authorId: 1,
    authorName: 'Anna',
    parentId: null,
    menuOrder: 0,
    featuredMediaId: null,
    sticky: false,
    hasPassword: false,
    commentCount: 0,
    publishedAt: Date.UTC(2026, 11, 3, 10),
    updatedAt: Date.UTC(2026, 11, 4, 10),
    version: 3,
    terms: {},
    translations: [],
    lockedBy: null,
    ...over,
  };
}

export const POST_TYPES = [
  {
    name: 'post',
    labels: { singular: 'Post', plural: 'Posts', addNew: 'Add post' },
    hierarchical: false,
    capabilityType: 'post',
    supports: ['title', 'editor'],
  },
  {
    name: 'page',
    labels: { singular: 'Page', plural: 'Pages', addNew: 'Add page' },
    hierarchical: true,
    capabilityType: 'page',
    supports: ['title', 'editor'],
  },
];

export function demoMedia(over: Partial<Media> = {}): Media {
  const id = over.id ?? 1;
  return {
    id,
    kind: 'image',
    mime: 'image/jpeg',
    url: `/uploads/2026/12/harbour-${id}.jpg`,
    originalName: 'harbour.jpg',
    width: 1600,
    height: 1067,
    filesize: 245_760,
    sizes: {
      thumbnail: { url: `/uploads/2026/12/harbour-${id}-300x300.jpg`, width: 300, height: 300 },
      medium: { url: `/uploads/2026/12/harbour-${id}-768.jpg`, width: 768, height: 512 },
    },
    title: 'Harbour at dawn',
    alt: 'Boats in a harbour at dawn',
    caption: '',
    description: '',
    focal: { x: 0.5, y: 0.5 },
    edited: false,
    authorId: 1,
    attachedPostId: null,
    createdAt: Date.UTC(2026, 11, 1, 9),
    ...over,
  };
}

/** A stand-in for XMLHttpRequest: the test drives progress and the answer of each request. */
export class FakeXhr {
  static all: FakeXhr[] = [];
  method = '';
  url = '';
  headers: Record<string, string> = {};
  body: FormData | null = null;
  status = 0;
  responseText = '';
  aborted = false;
  private responseHeaders: Record<string, string> = {};
  upload: { onprogress: ((event: { lengthComputable: boolean; loaded: number; total: number }) => void) | null } = {
    onprogress: null,
  };
  onload: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onabort: (() => void) | null = null;

  constructor() {
    FakeXhr.all.push(this);
  }

  open(method: string, url: string) {
    this.method = method;
    this.url = url;
  }

  setRequestHeader(name: string, value: string) {
    this.headers[name] = value;
  }

  getResponseHeader(name: string): string | null {
    return this.responseHeaders[name] ?? null;
  }

  send(body: FormData) {
    this.body = body;
  }

  abort() {
    this.aborted = true;
    this.onabort?.();
  }

  progress(loaded: number, total: number) {
    this.upload.onprogress?.({ lengthComputable: true, loaded, total });
  }

  respond(status: number, body: unknown, headers: Record<string, string> = {}) {
    this.status = status;
    this.responseText = JSON.stringify(body);
    this.responseHeaders = headers;
    this.onload?.();
  }

  fail() {
    this.onerror?.();
  }

  static reset() {
    FakeXhr.all = [];
  }

  static last(): FakeXhr {
    const xhr = FakeXhr.all[FakeXhr.all.length - 1];
    if (!xhr) throw new Error('no upload was started');
    return xhr;
  }
}
