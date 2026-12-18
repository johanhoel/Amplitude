// The public screens (login, reset, invite) have no shell, so their layout is the page's main landmark: the
// heading, the fields and the link back to the site all sit in it (axe landmark-one-main and region).
import { cleanup, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createMockApi, renderAdmin } from '../helpers';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the public layout', () => {
  it('puts the login screen in one main landmark', async () => {
    renderAdmin('/login', createMockApi());
    const heading = await screen.findByRole('heading', { level: 1, name: 'Log in' });
    const mains = screen.getAllByRole('main');
    expect(mains).toHaveLength(1);
    const main = mains[0] as HTMLElement;
    expect(main.contains(heading)).toBe(true);
    expect(within(main).getByLabelText(/Username or email address/)).toBeTruthy();
    expect(within(main).getByRole('button', { name: 'Log in' })).toBeTruthy();
    // Nothing the screen shows sits outside the landmark.
    for (const child of document.body.querySelectorAll('body > div > *')) expect(child).toBe(main);
  });
});
