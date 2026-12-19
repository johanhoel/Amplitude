# Folio - guide for coding agents

This adds to the repository's [AGENTS.md](../AGENTS.md), whose rules (README shape, screenshots, private values,
no AI slop) apply here too.

## The plan is the contract

- [docs/PLAN.md](docs/PLAN.md) is the build plan. Every name in it (type, table, column, route, hook, capability,
  file, folder, environment variable, i18n key, screenshot) is fixed. When code needs a different name, change
  PLAN.md in the same pull request and say so in the commit message.
- [docs/plugins.md](docs/plugins.md) specifies each of the 23 bundled plugins and
  [docs/templates.md](docs/templates.md) the themes, page templates and starter sites. Both are written from
  PLAN.md and add no contracts of their own. A change to the plugin API, a bundled plugin, a theme, a template or
  a starter site updates them in the same pull request.
- Section 3 has the folder tree (3.1), the package exports (3.2), the workstreams (3.3), the dependencies (3.4)
  and the server module interfaces (3.5). Section 18 says what each phase delivers.

## Each workstream writes its own folders

PLAN.md 3.3 gives every workstream (W0 to W14) a set of folders. A workstream reads anything and writes only its
own folders, plus its own locale area, e2e folder, screenshot spec and CHANGELOG lines. A change another
workstream's folder needs (a missing export, a wrong signature) goes to that workstream, or into a small contract
pull request of its own first (PLAN.md 16.5).

Phase 0 wrote every shared file with its final name as a stub: the `@folio/shared` subpath modules, the 31 core
block files and their edit modules, every API module in `packages/server/src/api/` and every admin screen. A stub
either throws or answers "not implemented until <phase>", or returns the documented safe default. Fill in your
own stubs; do not add names to another workstream's files.

## Rules that are easy to miss

- Every UI string and every user-facing server message goes through `t()`, with its key in the English catalog
  of its locale area (`locales/admin/<area>/en.json`, PLAN.md 3.3 and 11.1). From phase 2 every area ships en, sv,
  nb, da and fi.
- TypeScript is strict with `noUncheckedIndexedAccess`. Server-side packages use NodeNext and import relative
  files with the `.js` extension; the admin uses Bundler resolution.
- `@folio/shared` runs in Node, the browser and plugins: no `node:*` imports and no DOM.
- Adding a runtime dependency to `@folio/server` or `@folio/shared` needs a line in PLAN.md 3.4.
- Demo data only: `192.168.1.x`, `home.example.net`, `example.com`, first names without surnames.
- A merged migration never changes. Add a new one and run `node scripts/check-migrations.mjs --add-checksums`.

## Before you push

```bash
npm run build && npm run typecheck && npm run lint && npm run check && npm test
```
