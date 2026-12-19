// Assets, CSP and consent (PLAN 9.9). Core adds a `sha256-<base64>` hash to `script-src` for every inline script it
// outputs; `json` items need none. Consent-tagged scripts wait for the consent manager when one is registered.
import type { PageCtx } from '@folio/shared/hooks';

/** The categories of the cookie consent banner. `necessary` never waits. */
export type ConsentCategory = 'necessary' | 'statistics' | 'marketing';

export interface AssetDef {
  /** '<plugin>/<name>'. */
  handle: string;
  kind: 'script' | 'style';
  /** A path inside the plugin's assets/. */
  src: string;
  /** Default 'site'. */
  area?: 'site' | 'admin';
  /** Scripts; default 'footer'. Styles always go in the head. */
  where?: 'head' | 'footer';
  defer?: boolean;
  module?: boolean;
  consent?: Exclude<ConsentCategory, 'necessary'>;
  /** Cache buster; default the plugin version. */
  version?: string;
}

/** `api.assets.enqueue`: loads the asset on every page where `when` is true (every page without it). */
export type EnqueuedAssetDef = AssetDef & { when?(p: PageCtx): boolean };

export interface InlineAssetDef {
  handle: string;
  /** json: <script type="application/json" id="<handle>">. */
  kind: 'script' | 'json';
  code: string | ((p: PageCtx) => string);
  where?: 'head' | 'footer';
  consent?: Exclude<ConsentCategory, 'necessary'>;
  when?(p: PageCtx): boolean;
}
