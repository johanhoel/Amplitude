// Where SideMenu opens its help bubbles (PLAN 13.1): beside the menu on the side away from the page edge, read from
// the admin language's direction, and below the entry, for keyboard focus only, on a screen under 600 px. Tooltip
// is replaced by a stand-in that records its props, because jsdom lays nothing out to measure.
import type { Placement } from '@floating-ui/react-dom';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAdminI18n, I18nProvider } from '../../src/app/i18n';
import { buildCoreMenu } from '../../src/app/menu';
import { canOpen } from '../../src/app/session';
import { MENU_HELP_DELAY_MS, SideMenu } from '../../src/app/SideMenu';
import { demoUser } from '../helpers';

interface TooltipStandInProps {
  content: string;
  children: ReactNode;
  placement?: Placement;
  delayMs?: number;
  showOnHover?: boolean;
}

vi.mock('../../src/ui/Tooltip', () => ({
  Tooltip: ({ content, children, placement, delayMs, showOnHover }: TooltipStandInProps) => (
    <span
      data-testid="menu-help"
      data-content={content}
      data-placement={placement}
      data-delay={delayMs}
      data-hover={String(showOnHover)}
    >
      {children}
    </span>
  ),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubMatchMedia(matching: string[]) {
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: matching.includes(query),
    media: query,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
}

/** The side menu for an administrator in `lang`, the drawer open; returns each bubble's recorded props. */
function bubbles(lang: string) {
  const i18n = createAdminI18n({ lang });
  const items = buildCoreMenu(i18n.t, (capability) => canOpen(demoUser('administrator'), capability));
  render(
    <I18nProvider value={i18n}>
      <MemoryRouter initialEntries={['/tools']}>
        <SideMenu id="fo-menu" items={items} open toggleId="fo-menu-toggle" onClose={() => {}} />
      </MemoryRouter>
    </I18nProvider>,
  );
  const nav = screen.getByRole('navigation');
  const found = within(nav).getAllByTestId('menu-help');
  // 11 groups and the 6 Tools entries below the current group.
  expect(found).toHaveLength(17);
  return found.map((bubble) => ({
    placement: bubble.dataset['placement'],
    delay: Number(bubble.dataset['delay']),
    hover: bubble.dataset['hover'],
  }));
}

describe('side menu bubble placement', () => {
  it('opens right of the menu in a left-to-right language, after the hover delay', () => {
    for (const bubble of bubbles('en')) {
      expect(bubble).toEqual({ placement: 'right', delay: MENU_HELP_DELAY_MS, hover: 'true' });
    }
  });

  it('opens left of the menu in a right-to-left language', () => {
    for (const lang of ['ar', 'he']) {
      for (const bubble of bubbles(lang)) expect(bubble.placement, lang).toBe('left');
      cleanup();
    }
  });

  it('stays beside the drawer from 600 px up', () => {
    stubMatchMedia(['(max-width: 781px)']);
    for (const bubble of bubbles('he')) expect(bubble).toMatchObject({ placement: 'left', hover: 'true' });
  });

  it('opens below the entry for keyboard focus only on a screen under 600 px, in either direction', () => {
    stubMatchMedia(['(max-width: 781px)', '(max-width: 599px)']);
    for (const lang of ['en', 'ar']) {
      for (const bubble of bubbles(lang)) {
        expect(bubble, lang).toMatchObject({ placement: 'bottom-start', hover: 'false' });
      }
      cleanup();
    }
  });
});
