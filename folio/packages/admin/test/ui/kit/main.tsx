// Entry of the kit demo page. The page reads ?scheme=dark|light|system and answers the API routes the kit calls
// with demo data, so it runs as static files.
import '../../../src/ui/tokens.css';
import '../../../src/ui/base.css';
import './kit.css';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { AnnouncerProvider, LiveRegion } from '../../../src/ui/LiveRegion';
import { ToastArea, ToastProvider } from '../../../src/ui/Toast';
import { KitDemo } from './KitDemo';

const scheme = new URLSearchParams(window.location.search).get('scheme') ?? 'light';
document.documentElement.dataset['scheme'] = scheme;

const MEDIA = {
  id: 7,
  kind: 'image',
  mime: 'image/svg+xml',
  url: 'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="48" height="48"%3E%3Crect width="48" height="48" fill="%2382868b"/%3E%3C/svg%3E',
  originalName: 'garden.svg',
  width: 48,
  height: 48,
  filesize: 200,
  sizes: {},
  title: 'Garden',
  alt: '',
  caption: '',
  description: '',
  focal: { x: 0.5, y: 0.5 },
  edited: false,
  authorId: 1,
  attachedPostId: null,
  createdAt: 0,
};

const ROUTES: Record<string, unknown> = {
  '/session': { user: { id: 1, login: 'demo', email: 'demo@example.com', displayName: 'Demo', role: 'administrator', locale: 'en', caps: [], avatarUrl: null, colorScheme: 'system' }, csrf: 'c', adminLanguage: 'en' },
  '/theme': { tokens: { palette: [{ slug: 'primary', name: 'Primary', color: '#1d4ed8' }, { slug: 'contrast', name: 'Contrast', color: '#111827' }] }, layouts: {}, menuLocations: {} },
  '/media': { items: [MEDIA], total: 1, page: 1, perPage: 24 },
  '/search': [{ id: 2, type: 'page', title: 'Contact', link: '/contact', lang: 'en', translationGroup: '7c1d2e3f-4a5b-4c6d-8e9f-0a1b2c3d4e5f' }],
  '/terms': { items: [{ id: 3, taxonomy: 'category', name: 'News', slug: 'news', lang: 'en' }], total: 1, page: 1, perPage: 20 },
  '/users': { items: [{ id: 1, displayName: 'Demo Editor' }], total: 1, page: 1, perPage: 20 },
  '/posts': { items: [], total: 0, page: 1, perPage: 20 },
};

const realFetch = window.fetch.bind(window);
window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(typeof input === 'string' || input instanceof URL ? String(input) : input.url, window.location.href);
  if (!url.pathname.startsWith('/api/v1/')) return realFetch(input, init);
  const body = ROUTES[url.pathname.slice('/api/v1'.length)] ?? { items: [], total: 0, page: 1, perPage: 20 };
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
};

const root = document.getElementById('root');
if (root) {
  createRoot(root).render(
    <StrictMode>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <AnnouncerProvider>
          <ToastProvider>
            <KitDemo />
            <ToastArea />
            <LiveRegion />
          </ToastProvider>
        </AnnouncerProvider>
      </QueryClientProvider>
    </StrictMode>,
  );
}
