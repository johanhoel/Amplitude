// The entry module of a plugin (PLAN 9.2) and definePlugin(), which types it.
import type { PluginApi } from './api.js';

/** What `main` exports: `activate` (required, 5 s) and `deactivate` (optional, 5 s). */
export interface PluginModule {
  activate(api: PluginApi): Promise<void>;
  deactivate?(): Promise<void>;
}

/**
 * Returns its argument, typed, so `api` needs no annotation. The loader reads the named exports, so a plugin
 * writes:
 *
 *   export const { activate, deactivate } = definePlugin({ async activate(api) { ... } });
 *
 * `activate` and `deactivate` must not use `this`.
 */
export function definePlugin(plugin: PluginModule): PluginModule {
  return plugin;
}
