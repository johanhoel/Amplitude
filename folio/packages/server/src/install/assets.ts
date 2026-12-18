// The wizard's stylesheet, served at /_folio/install.css (PLAN 13.2). It lives here as a string so the wizard has
// no build step and works with JavaScript off. Colours meet WCAG 2.2 AA contrast in light and dark schemes.
import { createHash } from 'node:crypto';

export const INSTALL_CSS = `:root {
  color-scheme: light dark;
  --bg: #f6f6f4; --panel: #ffffff; --text: #1d1d1b; --muted: #55554f; --line: #c9c9c2;
  --accent: #1f5fa8; --accent-text: #ffffff; --error: #a3221a; --error-bg: #fdeceb; --focus: #1f5fa8;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #161615; --panel: #20201e; --text: #eeeeea; --muted: #b5b5ad; --line: #4a4a45;
    --accent: #8ab8ec; --accent-text: #10243a; --error: #ffb4ab; --error-bg: #3b1714; --focus: #8ab8ec;
  }
}
* { box-sizing: border-box; }
html { font: 100%/1.5 system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; background: var(--bg); color: var(--text); }
body { margin: 0; padding: 2rem 1rem 4rem; }
.install { max-width: 40rem; margin: 0 auto; }
.install__brand { margin: 0 0 1.5rem; font-size: 1rem; font-weight: 700; letter-spacing: .04em; text-transform: uppercase; color: var(--muted); }
.panel { background: var(--panel); border: 1px solid var(--line); border-radius: .5rem; padding: 1.5rem; margin-bottom: 1.5rem; }
h1 { font-size: 1.6rem; line-height: 1.25; margin: 0 0 .75rem; }
h2, legend { font-size: 1.15rem; font-weight: 650; }
p { margin: 0 0 1rem; }
.step { color: var(--muted); font-size: .9rem; margin-bottom: .25rem; }
fieldset { border: 0; padding: 0; margin: 0 0 1.5rem; }
legend { padding: 0; margin-bottom: .75rem; }
.field { margin-bottom: 1rem; }
label { display: block; font-weight: 600; margin-bottom: .25rem; }
.help { display: block; color: var(--muted); font-size: .9rem; margin-top: .25rem; }
input[type=text], input[type=email], input[type=password], select {
  width: 100%; font: inherit; color: inherit; background: var(--panel);
  border: 1px solid var(--line); border-radius: .375rem; padding: .5rem .625rem; min-height: 2.75rem;
}
input.code { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; letter-spacing: .12em; text-transform: uppercase; }
.check { display: flex; gap: .5rem; align-items: flex-start; margin-bottom: .75rem; }
.check input { width: 1.25rem; height: 1.25rem; margin: .15rem 0 0; flex: none; }
.check label { font-weight: 400; margin: 0; }
.check.disabled label { color: var(--muted); }
:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }
button { font: inherit; font-weight: 600; border: 0; border-radius: .375rem; padding: .625rem 1.25rem; min-height: 2.75rem;
  background: var(--accent); color: var(--accent-text); cursor: pointer; }
button.secondary { background: transparent; color: var(--accent); border: 1px solid var(--line); }
.inline { display: flex; gap: .5rem; align-items: flex-end; }
.inline .field { flex: 1; margin: 0; }
.errors { background: var(--error-bg); color: var(--error); border-left: 4px solid var(--error); padding: .75rem 1rem; margin-bottom: 1.5rem; border-radius: .25rem; }
.errors a { color: inherit; }
.errors ul { margin: .5rem 0 0; padding-left: 1.25rem; }
.field-error { display: block; color: var(--error); font-size: .9rem; margin-top: .25rem; }
[aria-invalid=true] { border-color: var(--error); border-width: 2px; }
`;

/** A strong ETag for the stylesheet, so browsers revalidate cheaply. */
export const INSTALL_CSS_ETAG = `"${createHash('sha256').update(INSTALL_CSS).digest('base64url').slice(0, 16)}"`;
