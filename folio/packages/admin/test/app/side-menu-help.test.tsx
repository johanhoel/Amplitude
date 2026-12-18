// The help bubbles of the side menu (PLAN 13.1): a tooltip per described link, linked by aria-describedby, shown
// at once on keyboard focus and after MENU_HELP_DELAY_MS on hover, hidden by Escape. On a narrow screen only
// keyboard focus shows them. Where each bubble is placed is in side-menu-placement.test.tsx.
import type { AdminMenuItem } from '@folio/shared/hooks';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createEnglishTranslate } from '../../src/app/i18n';
import { buildCoreMenu } from '../../src/app/menu';
import { canOpen } from '../../src/app/session';
import { MENU_HELP_DELAY_MS, menuHelpPlacement, SideMenu } from '../../src/app/SideMenu';
import { demoUser } from '../helpers';

const t = createEnglishTranslate();
const adminMenu = buildCoreMenu(t, (capability) => canOpen(demoUser('administrator'), capability));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function renderMenu(path: string, items: readonly AdminMenuItem[] = adminMenu, open = false) {
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <SideMenu id="fo-menu" items={items} open={open} toggleId="fo-menu-toggle" onClose={() => {}} />
    </MemoryRouter>,
  );
  return { ...view, nav: screen.getByRole('navigation', { name: 'Main menu' }) };
}

/** The tooltip a link points at with aria-describedby. */
function tipOf(link: HTMLElement): HTMLElement {
  const id = link.getAttribute('aria-describedby') ?? '';
  const tip = document.getElementById(id);
  if (!tip) throw new Error(`no tooltip for ${link.textContent ?? ''}`);
  return tip;
}

/** A matchMedia that answers `matches` for the queries listed and false for the rest. */
function stubMatchMedia(matching: string[]) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matching.includes(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

describe('side menu help bubbles', () => {
  it('gives every described link, groups and sub-entries, its own tooltip', () => {
    const { nav } = renderMenu('/tools');
    const links = within(nav).getAllByRole('link');
    const tools = adminMenu.find((item) => item.id === 'tools');
    // 11 groups, plus the 6 Tools entries shown below the current group.
    expect(links).toHaveLength(11 + (tools?.children.length ?? 0));
    expect(document.querySelectorAll('[role=tooltip]')).toHaveLength(links.length);
    for (const link of links) {
      const tip = tipOf(link);
      expect(tip.getAttribute('role')).toBe('tooltip');
      expect(tip.hidden).toBe(true);
    }
    expect(tipOf(within(nav).getByRole('link', { name: 'Media' })).textContent).toBe(t('shell.menu_help.media'));
    expect(tipOf(within(nav).getByRole('link', { name: 'Site health' })).textContent).toBe(
      t('shell.menu_help.tools_site_health'),
    );
  });

  it('keeps the link name, and adds the help text as its description', () => {
    const { nav } = renderMenu('/');
    const pages = within(nav).getByRole('link', { name: 'Pages' });
    expect(pages.getAttribute('href')).toBe('/pages');
    expect(tipOf(pages).textContent).toBe('Create and edit pages that rarely change, such as Home, About and Contact.');
  });

  it("puts each described link right inside Tooltip's anchor span, which Shell.module.css stretches over the row", () => {
    const { nav } = renderMenu('/appearance/themes');
    for (const link of within(nav).getAllByRole('link')) {
      expect(link.parentElement?.tagName, link.textContent ?? '').toBe('SPAN');
      expect(link.parentElement?.parentElement?.tagName, link.textContent ?? '').toBe('LI');
    }
  });

  it('shows the bubble at once on keyboard focus, and Escape hides it while focus stays on the link', () => {
    const { nav } = renderMenu('/settings/general');
    const link = within(nav).getByRole('link', { name: 'Permalinks' });
    const tip = tipOf(link);
    expect(tip.hidden).toBe(true);
    act(() => link.focus());
    expect(tip.hidden).toBe(false);
    expect(tip.textContent).toBe(t('shell.menu_help.settings_permalinks'));
    fireEvent.keyDown(link, { key: 'Escape' });
    expect(tip.hidden).toBe(true);
    expect(document.activeElement).toBe(link);
  });

  it('keeps a bubble opened by keyboard focus while the pointer crosses the entry, until focus moves on', () => {
    vi.useFakeTimers();
    const { nav } = renderMenu('/');
    const link = within(nav).getByRole('link', { name: 'Pages' });
    const tip = tipOf(link);
    act(() => link.focus());
    expect(tip.hidden).toBe(false);
    fireEvent.mouseEnter(link.parentElement as Element);
    fireEvent.mouseLeave(link.parentElement as Element);
    act(() => vi.advanceTimersByTime(1000));
    expect(tip.hidden).toBe(false);
    act(() => link.blur());
    expect(tip.hidden).toBe(true);
  });

  it('waits for the hover delay when a mouse press focuses the link, and hides when the pointer leaves', () => {
    vi.useFakeTimers();
    const { nav } = renderMenu('/');
    const link = within(nav).getByRole('link', { name: 'Media' });
    const tip = tipOf(link);
    const anchor = link.parentElement as Element;
    fireEvent.mouseEnter(anchor);
    fireEvent.mouseDown(link);
    act(() => link.focus());
    fireEvent.click(link);
    expect(tip.hidden).toBe(true);
    act(() => vi.advanceTimersByTime(MENU_HELP_DELAY_MS));
    expect(tip.hidden).toBe(false);
    fireEvent.mouseLeave(anchor);
    act(() => vi.advanceTimersByTime(1000));
    expect(tip.hidden).toBe(true);
    expect(document.activeElement).toBe(link);
  });

  it('shows the bubble after the hover delay', () => {
    vi.useFakeTimers();
    const { nav } = renderMenu('/');
    const link = within(nav).getByRole('link', { name: 'Tools' });
    const tip = tipOf(link);
    fireEvent.mouseEnter(link.parentElement as Element);
    act(() => vi.advanceTimersByTime(MENU_HELP_DELAY_MS - 1));
    expect(tip.hidden).toBe(true);
    act(() => vi.advanceTimersByTime(1));
    expect(tip.hidden).toBe(false);
  });

  it('keeps the bubble while the pointer crosses the gap onto it, and hides it once the pointer is gone', () => {
    vi.useFakeTimers();
    const { nav } = renderMenu('/');
    const link = within(nav).getByRole('link', { name: 'Media' });
    const tip = tipOf(link);
    const anchor = link.parentElement as Element;
    fireEvent.mouseEnter(anchor);
    act(() => vi.advanceTimersByTime(MENU_HELP_DELAY_MS));
    expect(tip.hidden).toBe(false);

    fireEvent.mouseLeave(anchor);
    act(() => vi.advanceTimersByTime(50));
    expect(tip.hidden).toBe(false);
    fireEvent.mouseEnter(tip);
    act(() => vi.advanceTimersByTime(1000));
    expect(tip.hidden).toBe(false);

    fireEvent.mouseLeave(tip);
    act(() => vi.advanceTimersByTime(1000));
    expect(tip.hidden).toBe(true);
  });

  it('draws no tooltip for an entry without a description', () => {
    const items: AdminMenuItem[] = [
      { id: 'plain', label: 'Plain', href: '/admin/plain', position: 10, children: [] },
      { id: 'told', label: 'Told', href: '/admin/told', description: 'What it is for.', position: 20, children: [] },
    ];
    const { nav } = renderMenu('/', items);
    expect(within(nav).getByRole('link', { name: 'Plain' }).hasAttribute('aria-describedby')).toBe(false);
    expect(tipOf(within(nav).getByRole('link', { name: 'Told' })).textContent).toBe('What it is for.');
    expect(document.querySelectorAll('[role=tooltip]')).toHaveLength(1);
  });

  it('has the bubbles in the drawer only while the drawer is open', () => {
    stubMatchMedia(['(max-width: 781px)']);
    const closed = renderMenu('/');
    expect(document.querySelectorAll('[role=tooltip]')).toHaveLength(0);
    closed.unmount();

    const { nav } = renderMenu('/', adminMenu, true);
    const link = within(nav).getByRole('link', { name: 'Posts' });
    expect(tipOf(link).textContent).toBe(t('shell.menu_help.posts'));
    expect(document.querySelectorAll('[role=tooltip]')).toHaveLength(11);
  });

  it('lets the pointer through on a screen under 600 px: no bubble on hover, one on keyboard focus', () => {
    vi.useFakeTimers();
    stubMatchMedia(['(max-width: 781px)', '(max-width: 599px)']);
    const { nav } = renderMenu('/', adminMenu, true);
    const link = within(nav).getByRole('link', { name: 'Media' });
    const tip = tipOf(link);
    fireEvent.mouseEnter(link.parentElement as Element);
    act(() => vi.advanceTimersByTime(1000));
    expect(tip.hidden).toBe(true);

    act(() => link.focus());
    expect(tip.hidden).toBe(false);
    expect(tip.style.pointerEvents).toBe('none');
    act(() => link.blur());
    expect(tip.hidden).toBe(true);
  });

  it('keeps the bubble hoverable where it opens beside the menu', () => {
    stubMatchMedia(['(max-width: 781px)']);
    const { nav } = renderMenu('/', adminMenu, true);
    const link = within(nav).getByRole('link', { name: 'Media' });
    act(() => link.focus());
    expect(tipOf(link).hidden).toBe(false);
    expect(tipOf(link).style.pointerEvents).toBe('');
  });
});

describe('menuHelpPlacement', () => {
  it('opens beside the menu: right in left-to-right languages, left in right-to-left ones', () => {
    expect(menuHelpPlacement('ltr', true)).toBe('right');
    expect(menuHelpPlacement('rtl', true)).toBe('left');
  });

  it('opens below the entry when a narrow screen leaves no room beside the drawer', () => {
    expect(menuHelpPlacement('ltr', false)).toBe('bottom-start');
    expect(menuHelpPlacement('rtl', false)).toBe('bottom-start');
  });
});
