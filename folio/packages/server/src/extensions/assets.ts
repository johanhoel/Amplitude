// Plugin and theme assets on a page (PLAN 9.9, 3.5): the enqueued and inline assets for the site or the admin,
// with consent categories applied. W10 builds it in P3. Until then no plugin can enqueue anything, so the phase 0
// stub answers empty lists and the P1 site renderer can call it on every page.
import type { HeadItem, RenderContext } from '@folio/shared/render';

export function pageAssets(_ctx: RenderContext, _area: 'site' | 'admin'): { head: HeadItem[]; footer: HeadItem[] } {
  return { head: [], footer: [] };
}
