// The template hierarchy (PLAN 8.5): the candidate views of a request, most specific first. The first view the
// theme has (child first, then parent) wins; the `template.hierarchy` filter may change the list first.

/** What the hierarchy needs to know about a request. */
export type HierarchyRequest =
  | { kind: 'front-page'; page: { id: number; slug: string } | null }
  | { kind: 'home' }
  | { kind: 'single'; type: string; slug: string }
  | { kind: 'page'; id: number; slug: string }
  | { kind: 'category'; id: number; slug: string }
  | { kind: 'tag'; id: number; slug: string }
  | { kind: 'taxonomy'; taxonomy: string; slug: string }
  | { kind: 'post-type-archive'; type: string }
  | { kind: 'author'; id: number; nicename: string }
  | { kind: 'date' }
  | { kind: 'search' }
  | { kind: '404' };

const NAME_PART_RE = /^[a-z0-9][a-z0-9_-]{0,100}$/;

/** A slug or name usable in a view file name; others drop the candidate (views are lowercase ASCII files). */
function part(s: string): string | null {
  return NAME_PART_RE.test(s) ? s : null;
}

function named(...names: (string | null)[]): string[] {
  return names.filter((n): n is string => n !== null);
}

function pageChain(page: { id: number; slug: string }): string[] {
  const slug = part(page.slug);
  return named(slug === null ? null : `page-${slug}`, `page-${page.id}`, 'page', 'singular');
}

/** The candidates of 8.5 in order, `index` last. */
export function templateCandidates(r: HierarchyRequest): string[] {
  switch (r.kind) {
    case 'front-page':
      return ['front-page', ...(r.page === null ? ['home'] : pageChain(r.page)), 'index'];
    case 'home':
      return ['home', 'index'];
    case 'single': {
      const type = part(r.type);
      const slug = part(r.slug);
      return named(
        type !== null && slug !== null ? `single-${type}-${slug}` : null,
        type !== null ? `single-${type}` : null,
        'single',
        'singular',
        'index',
      );
    }
    case 'page':
      return [...pageChain(r), 'index'];
    case 'category':
    case 'tag': {
      const slug = part(r.slug);
      return named(slug === null ? null : `${r.kind}-${slug}`, `${r.kind}-${r.id}`, r.kind, 'archive', 'index');
    }
    case 'taxonomy': {
      const tax = part(r.taxonomy);
      const slug = part(r.slug);
      return named(
        tax !== null && slug !== null ? `taxonomy-${tax}-${slug}` : null,
        tax !== null ? `taxonomy-${tax}` : null,
        'taxonomy',
        'archive',
        'index',
      );
    }
    case 'post-type-archive': {
      const type = part(r.type);
      return named(type === null ? null : `archive-${type}`, 'archive', 'index');
    }
    case 'author': {
      const nicename = part(r.nicename);
      return named(nicename === null ? null : `author-${nicename}`, `author-${r.id}`, 'author', 'archive', 'index');
    }
    case 'date':
      return ['date', 'archive', 'index'];
    case 'search':
      return ['search', 'index'];
    case '404':
      return ['404', 'index'];
  }
}

/** The first candidate the theme has; `index` when none (a parent theme must have it, 8.6.1). */
export function pickView(candidates: readonly string[], exists: (view: string) => boolean): string {
  for (const c of candidates) if (typeof c === 'string' && NAME_PART_RE.test(c) && exists(c)) return c;
  return 'index';
}
