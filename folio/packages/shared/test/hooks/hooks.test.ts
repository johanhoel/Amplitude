// The hook maps against PLAN 9.7. The names come from the plan's two tables, parsed here, and from the types in
// packages/shared/src/hooks, read with the TypeScript compiler, so a hook added on one side only fails this test.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { beforeAll, describe, expect, it } from 'vitest';

const planPath = fileURLToPath(new URL('../../../../docs/PLAN.md', import.meta.url));
const hooksIndex = fileURLToPath(new URL('../../src/hooks/index.ts', import.meta.url));

/** Splits a markdown table row on pipes that are not escaped as `\|`. */
function cells(row: string): string[] {
  return row
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim());
}

/** The hook names of section 9.7: the first column of the Actions and Filters tables. */
function planHooks(markdown: string): { actions: string[]; filters: string[] } {
  const start = markdown.indexOf('\n### 9.7 Hooks');
  if (start < 0) throw new Error('PLAN.md has no section "9.7 Hooks"');
  const end = markdown.indexOf('\n### ', start + 1);
  const lines = markdown.slice(start, end < 0 ? undefined : end).split('\n');
  const out = { actions: [] as string[], filters: [] as string[] };
  let table: 'actions' | 'filters' | null = null;
  for (const line of lines) {
    if (/^Actions:\s*$/.test(line)) table = 'actions';
    else if (/^Filters:\s*$/.test(line)) table = 'filters';
    if (table === null || !line.startsWith('|')) continue;
    const first = cells(line)[0] ?? '';
    if (first === 'Name' || /^-+$/.test(first)) continue;
    for (const m of first.matchAll(/`([^`]+)`/g)) if (m[1] !== undefined) out[table].push(m[1]);
  }
  return out;
}

/** Property names of the exported interfaces, as the type checker sees them. */
function mapKeys(names: string[]): Record<string, string[]> {
  const program = ts.createProgram([hooksIndex], {
    target: ts.ScriptTarget.ES2023,
    module: ts.ModuleKind.NodeNext,
    moduleResolution: ts.ModuleResolutionKind.NodeNext,
    lib: ['lib.es2023.d.ts', 'lib.dom.d.ts'],
    types: [],
    strict: true,
    noEmit: true,
    skipLibCheck: true,
  });
  const checker = program.getTypeChecker();
  const source = program.getSourceFile(hooksIndex);
  if (source === undefined) throw new Error(`cannot read ${hooksIndex}`);
  const moduleSymbol = checker.getSymbolAtLocation(source);
  if (moduleSymbol === undefined) throw new Error('the hooks index is not a module');
  const exports = new Map(checker.getExportsOfModule(moduleSymbol).map((s) => [s.name, s]));
  const out: Record<string, string[]> = {};
  for (const name of names) {
    let symbol = exports.get(name);
    if (symbol === undefined) throw new Error(`@folio/shared/hooks does not export ${name}`);
    if (symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
    out[name] = checker.getPropertiesOfType(checker.getDeclaredTypeOfSymbol(symbol)).map((p) => p.name);
  }
  return out;
}

const sorted = (xs: Iterable<string>): string[] => [...xs].sort();

describe('@folio/shared/hooks against PLAN 9.7', () => {
  let plan: { actions: string[]; filters: string[] };
  let keys: Record<string, string[]>;

  beforeAll(() => {
    plan = planHooks(readFileSync(planPath, 'utf8'));
    keys = mapKeys(['ActionMap', 'FilterMap', 'FilterContextMap']);
  });

  it('reads both tables from the plan', () => {
    expect(plan.actions).toContain('app.init');
    expect(plan.actions).toContain('job.finished');
    expect(plan.filters).toContain('post.before_save');
    expect(plan.filters).toContain('site_health.checks');
    // Rows that name several hooks in one cell count each name.
    expect(plan.actions).toEqual(expect.arrayContaining(['plugin.activated', 'plugin.deactivated']));
    expect(plan.filters).toEqual(expect.arrayContaining(['site.body_open', 'site.footer']));
  });

  it('names each hook once in the plan', () => {
    const all = [...plan.actions, ...plan.filters];
    expect(all.filter((n, i) => all.indexOf(n) !== i)).toEqual([]);
  });

  it('ActionMap has exactly the actions of 9.7', () => {
    expect(sorted(keys.ActionMap ?? [])).toEqual(sorted(plan.actions));
  });

  it('FilterMap has exactly the filters of 9.7', () => {
    expect(sorted(keys.FilterMap ?? [])).toEqual(sorted(plan.filters));
  });

  it('FilterContextMap has a context for every filter', () => {
    expect(sorted(keys.FilterContextMap ?? [])).toEqual(sorted(plan.filters));
  });

  it('the set of hook names in the maps equals the set in the plan', () => {
    const code = new Set([...(keys.ActionMap ?? []), ...(keys.FilterMap ?? [])]);
    const planned = new Set([...plan.actions, ...plan.filters]);
    expect(sorted(code)).toEqual(sorted(planned));
  });

  it('every hook name is <area>.<name> in lower case', () => {
    for (const name of [...plan.actions, ...plan.filters]) expect(name).toMatch(/^[a-z_]+\.[a-z_]+$/);
  });
});
