// Site blocks (PLAN 12.6): rendered on the client from GET /api/v1/editor/context with the site's own markup,
// turned into React elements (no innerHTML), inert on the canvas, and a note while there is nothing to show.
import { cleanup, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { markupToReact } from '../../src/blocks/markup';
import { languageLinksOf, menuItemsOf } from '../../src/blocks/site';
import { EDITOR_CONTEXT, block, renderBlocks } from './fixtures';

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn(async () => new Response('', { status: 204 })));
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the editor context as render data', () => {
  it('maps stored menus and languages to the views the blocks render', () => {
    expect(menuItemsOf([{ label: 'Home', url: '/', children: [{ label: 'Sub', url: 'javascript:x' }] }])).toEqual([
      { label: 'Home', url: '/', target: '', rel: '', classes: '', current: false, currentAncestor: false, children: [
        { label: 'Sub', url: 'javascript:x', target: '', rel: '', classes: '', current: false, currentAncestor: false, children: [] },
      ] },
    ]);
    const links = languageLinksOf(EDITOR_CONTEXT['languages'], 'sv');
    expect(links.map((l) => [l.code, l.url, l.current])).toEqual([
      ['en', '/', false],
      ['sv', '/sv/', true],
    ]);
  });
});

describe('site blocks on the canvas', () => {
  it('render the site title and menu with inert links', () => {
    const title = block('core/site-title', { tag: 'h1' });
    const nav = block('core/navigation', { collapse: 'never' });
    const h = renderBlocks([title, nav]);
    const titleEl = h.el(title.id);
    expect(titleEl.tagName).toBe('H1');
    expect(titleEl.textContent).toBe('Demo Home');
    expect(titleEl.querySelector('a')?.hasAttribute('inert')).toBe(true);
    const navEl = h.el(nav.id);
    expect(navEl.tagName).toBe('NAV');
    expect([...navEl.querySelectorAll('a')].map((a) => a.textContent)).toEqual(['Home', 'Contact']);
    expect(navEl.querySelector('ul')?.hasAttribute('inert')).toBe(true);
    // The shell's role and name win over the site markup's own.
    expect(navEl.getAttribute('role')).toBe('document');
  });

  it('show a note in the block root while there is nothing to show', () => {
    const tagline = block('core/site-tagline', {});
    const nav = block('core/navigation', { location: 'footer' });
    const switcher = block('core/language-switcher', {});
    const social = block('core/social-links', {});
    const context = { ...EDITOR_CONTEXT, site: { title: 'Demo Home', tagline: '' }, languages: [] };
    const h = renderBlocks([tagline, nav, switcher, social], { context });
    expect(h.el(tagline.id).tagName).toBe('P');
    expect(within(h.el(tagline.id)).getByText('The site has no tagline yet. It is set in the site settings.')).toBeTruthy();
    expect(within(h.el(nav.id)).getByText(/No menu is assigned to the footer location yet/)).toBeTruthy();
    expect(within(h.el(switcher.id)).getByText(/more than one public language/)).toBeTruthy();
    const socialEl = h.el(social.id);
    expect(socialEl.tagName).toBe('UL');
    expect(socialEl.querySelector('li')?.textContent).toBe('No links yet. Add your profiles in the block settings.');
  });

  it('say the details are loading before the editor context arrives', () => {
    const title = block('core/site-title', {});
    const h = renderBlocks([title], { context: null });
    expect(h.el(title.id).textContent).toBe('Loading site details');
  });

  it('draw social icons as SVG elements', () => {
    const social = block('core/social-links', { links: [{ service: 'mastodon', url: 'https://example.com/@demo', label: '' }] });
    const h = renderBlocks([social]);
    const svg = h.el(social.id).querySelector('svg');
    expect(svg?.namespaceURI).toBe('http://www.w3.org/2000/svg');
    expect(svg?.getAttribute('aria-hidden')).toBe('true');
    expect(h.el(social.id).querySelector('.fo-sr')?.textContent).toBe('Mastodon');
  });
});

describe('markupToReact', () => {
  it('leaves out scripts and event handler attributes', () => {
    const nodes = markupToReact('<p onclick="alert(1)" class="x">Hi<script>alert(2)</script></p>');
    const p = nodes[0] as { type: string; props: Record<string, unknown> };
    expect(p.type).toBe('p');
    expect(p.props['className']).toBe('x');
    expect(p.props['onclick']).toBeUndefined();
    expect(p.props['children']).toBe('Hi');
  });
});
