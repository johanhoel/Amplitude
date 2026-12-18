// The axe-core check every accessibility assertion uses (PLAN 16.3, 13.11, D59): the WCAG 2.0, 2.1 and 2.2 A and
// AA tags, and zero serious and zero critical violations. The full results are written next to the test's other
// output as JSON and attached to the report, so CI can upload them.
import { writeFile } from 'node:fs/promises';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

export const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] as const;

/** The impacts that fail a check. Minor and moderate ones are kept in the JSON for review. */
export const FAILING_IMPACTS = ['serious', 'critical'] as const;

export interface AxeOptions {
  /** A name for the attachment, such as `login` or `dashboard-dark`. */
  name: string;
  /** Only check inside these selectors. */
  include?: string[];
  /** Leave these selectors out (a third-party frame, for example). */
  exclude?: string[];
}

type AxeResults = Awaited<ReturnType<AxeBuilder['analyze']>>;
type Violation = AxeResults['violations'][number];

function describe(violation: Violation): string {
  const nodes = violation.nodes
    .slice(0, 5)
    .map((node) => `    ${node.target.join(' ')}: ${node.failureSummary?.split('\n').join(' ') ?? ''}`)
    .join('\n');
  return `  ${violation.id} (${violation.impact ?? 'unknown'}): ${violation.help}\n    ${violation.helpUrl}\n${nodes}`;
}

/** Runs axe on the page as it is now and fails on any serious or critical violation. Returns the results. */
export async function expectNoAxeViolations(page: Page, opts: AxeOptions): Promise<AxeResults> {
  let builder = new AxeBuilder({ page }).withTags([...AXE_TAGS]);
  for (const selector of opts.include ?? []) builder = builder.include(selector);
  for (const selector of opts.exclude ?? []) builder = builder.exclude(selector);
  const results = await builder.analyze();

  const info = test.info();
  const file = info.outputPath(`axe-${opts.name}.json`);
  await writeFile(file, JSON.stringify(results, null, 2));
  await info.attach(`axe-${opts.name}`, { path: file, contentType: 'application/json' });

  const failing = results.violations.filter((v) => (FAILING_IMPACTS as readonly string[]).includes(v.impact ?? ''));
  const message = `axe found serious or critical violations on ${opts.name} (${page.url()}):\n${failing.map(describe).join('\n')}`;
  expect(failing.map((v) => v.id), message).toEqual([]);
  return results;
}
