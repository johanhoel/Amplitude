// Click-to-load embeds (PLAN 4.5, 14.9, D63): every provider renders the placeholder with the frame src only in
// data-folio-embed-src, a load button and a link to the provider's page; nothing is requested before the click.
import { describe, expect, it } from 'vitest';
import { embedPlaceholder, isFrameSrc } from '@folio/shared/blocks';
import { parseEmbedUrl, type EmbedInfo } from '@folio/shared/util';
import { block, makeCtx, render } from './ctx.js';

const LINKS: Record<string, { url: string; button: string; name: string }> = {
  youtube: { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ', button: 'Load video', name: 'YouTube' },
  vimeo: { url: 'https://vimeo.com/76979871', button: 'Load video', name: 'Vimeo' },
  spotify: { url: 'https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC', button: 'Load audio', name: 'Spotify' },
  soundcloud: { url: 'https://soundcloud.com/forss/flickermood', button: 'Load audio', name: 'SoundCloud' },
  openstreetmap: { url: 'https://www.openstreetmap.org/#map=15/59.3293/18.0686', button: 'Load map', name: 'OpenStreetMap' },
  'google-maps': {
    url: 'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2035.5!2d18.0686!3d59.3293!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1',
    button: 'Load map',
    name: 'Google Maps',
  },
};

const PROVIDER_HOSTS = /youtube|youtu\.be|vimeo|spotify|soundcloud|openstreetmap|google/;

function info(provider: string): EmbedInfo {
  const parsed = parseEmbedUrl(LINKS[provider]!.url);
  if (parsed === null) throw new Error(`no embed for ${provider}`);
  return parsed;
}

/** Every value of an attribute that makes the browser load something. */
function loadingAttrs(markup: string): string[] {
  return [...markup.matchAll(/\s(src|srcset|poster|data|background)="([^"]*)"/g)].map((m) => m[2] ?? '');
}

describe('core/embed', () => {
  for (const provider of Object.keys(LINKS)) {
    it(`renders ${provider} as a click-to-load placeholder`, async () => {
      const e = info(provider);
      const out = await render(block('core/embed', { url: LINKS[provider]!.url, provider: e.provider, embedId: e.embedId }));
      expect(out).not.toMatch(/<iframe|<script|<img/);
      expect(loadingAttrs(out).filter((v) => PROVIDER_HOSTS.test(v))).toEqual([]);
      expect(out).toContain(` data-folio-embed-src="${e.src.replace(/&/g, '&amp;')}"`);
      expect(isFrameSrc(e.src)).toBe(true);
      expect(out).toContain('data-folio-consent-embed="marketing"');
      expect(out).toContain(`<button type="button" data-folio-embed-load>${LINKS[provider]!.button}</button>`);
      expect(out).toContain(`<p>Content from ${LINKS[provider]!.name}. Loading it sends data to ${LINKS[provider]!.name}.</p>`);
      expect(out).toContain(`>Open on ${LINKS[provider]!.name}</a>`);
      expect(out).toContain(`data-folio-embed-title="Content from ${LINKS[provider]!.name}"`);
      expect(out.startsWith(`<figure class="fo-embed fo-embed--${provider}" style="aspect-ratio:`)).toBe(true);
    });
  }

  it('uses youtube-nocookie for the frame and links to the video page', async () => {
    const out = await render(block('core/embed', { provider: 'youtube', embedId: 'dQw4w9WgXcQ', title: 'Our film' }));
    expect(out).toBe(
      '<figure class="fo-embed fo-embed--youtube" style="aspect-ratio:16/9"><div class="fo-embed-ph" data-folio-embed-src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ" data-folio-embed-title="Our film" data-folio-consent-embed="marketing"><p>Content from YouTube. Loading it sends data to YouTube.</p><button type="button" data-folio-embed-load>Load video</button> <a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Open on YouTube</a></div></figure>',
    );
  });

  it('renders the same placeholder in preview and editor mode', async () => {
    const b = () => block('core/embed', { provider: 'vimeo', embedId: '76979871' });
    const site = await render(b());
    expect(await render(b(), { mode: 'preview' })).toBe(site);
    expect(await render(b(), { mode: 'editor' })).toBe(site);
  });

  it('renders only the link in feeds and email', async () => {
    for (const mode of ['feed', 'email'] as const) {
      const out = await render(block('core/embed', { provider: 'youtube', embedId: 'dQw4w9WgXcQ', title: 'Our film' }), { mode });
      expect(out).toBe('<p class="fo-embed"><a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Our film</a></p>');
    }
  });

  it('keeps a caption below a box of the chosen ratio', async () => {
    const out = await render(block('core/embed', { provider: 'youtube', embedId: 'dQw4w9WgXcQ', aspect: '9/16', caption: [{ type: 'text', text: 'Short' }] }));
    expect(out).toContain('class="fo-embed fo-embed--youtube fo-aspect-9-16" style="aspect-ratio:9/16"');
    expect(out).toContain('</div><figcaption>Short</figcaption></figure>');
  });

  it('renders nothing without a provider or with an id buildEmbed refuses', async () => {
    expect(await render(block('core/embed', { url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' }))).toBe('');
    expect(await render(block('core/embed', { provider: 'youtube', embedId: '"><script>' }))).toBe('');
    expect(await render(block('core/embed', { provider: 'google-maps', embedId: 'https://evil.folio.test/' }))).toBe('');
  });
});

describe('embedPlaceholder (ctx.embedPlaceholder)', () => {
  const src = 'https://www.openstreetmap.org/export/embed.html?bbox=18.0466,59.3238,18.0906,59.3348&layer=mapnik&marker=59.3293,18.0686';
  const url = 'https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686#map=15/59.3293/18.0686';

  it('gives plugins the markup of 4.5 with their aspect and title', () => {
    const ctx = makeCtx();
    const out = ctx.embedPlaceholder({ provider: 'openstreetmap', src, url, title: 'Our office', aspect: '21/9' }).value;
    expect(out).toBe(
      `<figure class="fo-embed fo-embed--openstreetmap" style="aspect-ratio:21/9"><div class="fo-embed-ph" data-folio-embed-src="${src.replace(/&/g, '&amp;')}" data-folio-embed-title="Our office" data-folio-consent-embed="marketing"><p>Content from OpenStreetMap. Loading it sends data to OpenStreetMap.</p><button type="button" data-folio-embed-load>Load map</button> <a href="${url.replace(/&/g, '&amp;')}">Open on OpenStreetMap</a></div></figure>`,
    );
  });

  it('refuses frames off the CSP frame hosts, unknown providers and bad links', () => {
    const ctx = makeCtx();
    const base = { provider: 'openstreetmap', src, url, title: '', aspect: '16/9' };
    expect(embedPlaceholder({ ...base, src: 'https://evil.folio.test/embed' }, ctx).value).toBe('');
    expect(embedPlaceholder({ ...base, src: 'https://www.openstreetmap.org.evil.folio.test/x' }, ctx).value).toBe('');
    expect(embedPlaceholder({ ...base, src: 'javascript:alert(1)' }, ctx).value).toBe('');
    expect(embedPlaceholder({ ...base, provider: 'myspace' }, ctx).value).toBe('');
    expect(embedPlaceholder({ ...base, url: 'javascript:alert(1)' }, ctx).value).toBe('');
    expect(embedPlaceholder({ ...base, aspect: '16/9;background:red' }, ctx).value).toContain('style="aspect-ratio:16/9"');
  });
});
