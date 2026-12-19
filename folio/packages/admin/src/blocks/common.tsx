// Helpers the core edit modules share (PLAN 12.1, 12.5): the block's attributes with its defaults, the root
// element's classes, id and custom properties from the same blockAttrs() the renderer uses (so Edit and render()
// keep one root), and the key handling of form controls inside a block.
import type { BlockDef } from '@folio/shared/registry';
import { blockAttrs } from '@folio/shared/render';
import type { StyleAttrs } from '@folio/shared/schema';
import { useMemo, type CSSProperties, type KeyboardEvent } from 'react';
import type { BlockEditModule, BlockEditProps, ShellProps } from '../editor/api';
import { useEditor } from '../editor/store/context';

/** Class names joined with spaces; empty and missing parts dropped. */
export function cx(...parts: (string | false | null | undefined)[]): string {
  return parts.filter((p): p is string => typeof p === 'string' && p !== '').join(' ');
}

/** An edit module typed by its attributes, stored as the untyped module the index maps types to. */
export function defineModule<A extends Record<string, unknown>>(module: BlockEditModule<A>): BlockEditModule {
  return module as unknown as BlockEditModule;
}

const defaultsCache = new WeakMap<BlockDef, Record<string, unknown>>();

/** The defaults of a definition, built once per definition. */
export function defaultsOf(def: BlockDef | undefined): Record<string, unknown> {
  if (def === undefined) return {};
  let d = defaultsCache.get(def);
  if (d === undefined) {
    d = def.defaults();
    defaultsCache.set(def, d);
  }
  return d;
}

/** The block's definition from the editor's registry. */
export function useDef(type: string): BlockDef | undefined {
  return useEditor().registry.get(type);
}

/**
 * The block's attributes over its type's defaults. Stored blocks carry every attribute after the save pipeline's
 * parse; blocks made by hand (paste, tests, imports) may leave some out.
 */
export function useAttrs<A extends Record<string, unknown>>(p: Pick<BlockEditProps<A>, 'block'>): A {
  const def = useDef(p.block.type);
  const stored = p.block.attrs;
  return useMemo(() => ({ ...defaultsOf(def), ...stored }) as A, [def, stored]);
}

/** What blockAttrs writes on a root element, as React props. */
export interface RootAttrs {
  className: string;
  id?: string;
  style?: CSSProperties;
}

/** Extra classes and custom properties of a block's root, as each block's render() passes them to blockAttrs. */
export interface RootExtra {
  class?: (string | null | false | undefined)[];
  style?: Record<string, string>;
}

const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

function unescapeAttr(value: string): string {
  return value.replace(/&(amp|lt|gt|quot|#39);/g, (m) => ENTITIES[m] ?? m);
}

function camel(prop: string): string {
  return prop.startsWith('--') ? prop : prop.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase());
}

/** A style attribute value ("--fo-cols:1fr 1fr;aspect-ratio:16/9") as a React style object. */
export function parseStyle(value: string): CSSProperties {
  const out: Record<string, string> = {};
  for (const decl of value.split(';')) {
    const at = decl.indexOf(':');
    if (at <= 0) continue;
    out[camel(decl.slice(0, at).trim())] = decl.slice(at + 1).trim();
  }
  return out as CSSProperties;
}

/**
 * The root attributes the renderer writes for a block: blockAttrs() of @folio/shared/render, parsed into React
 * props. Using the renderer's own function keeps the editor's classes and custom properties the same as the site's.
 */
export function rootAttrs(def: Pick<BlockDef, 'type' | 'supports'>, attrs: Readonly<Record<string, unknown>>, extra: RootExtra = {}): RootAttrs {
  const cls = (extra.class ?? []).filter((c): c is string => typeof c === 'string' && c !== '');
  const markup = blockAttrs(def, attrs as StyleAttrs, { class: cls, ...(extra.style ? { style: extra.style } : {}) }).toString();
  const out: RootAttrs = { className: '' };
  for (const m of markup.matchAll(/\s([a-z-]+)="([^"]*)"/g)) {
    const name = m[1] as string;
    const value = unescapeAttr(m[2] ?? '');
    if (name === 'class') out.className = value;
    else if (name === 'id') out.id = value;
    else if (name === 'style') out.style = parseStyle(value);
  }
  return out;
}

/** Shell props with the block's own root attributes: what an Edit spreads on its root element. */
export type RootProps = ShellProps & { id?: string; style?: CSSProperties };

/** The root props of a block: the shell's handlers and state classes, then the renderer's classes, id and style. */
export function useRootProps(p: Pick<BlockEditProps, 'block' | 'shellProps'>, attrs: Readonly<Record<string, unknown>>, extra?: RootExtra): RootProps {
  const def = useDef(p.block.type);
  const { shellProps } = p;
  const key = JSON.stringify(extra ?? {});
  return useMemo(() => {
    // `key` stands for `extra`, which callers build fresh on every render.
    const root = def === undefined ? { className: '' } : rootAttrs(def, attrs, JSON.parse(key) as RootExtra);
    const props: RootProps = { ...shellProps, className: cx(root.className, shellProps.className) };
    if (root.id !== undefined) props.id = root.id;
    if (root.style !== undefined) props.style = root.style;
    return props;
  }, [def, attrs, key, shellProps]);
}

/**
 * keydown on a form control inside a block: the block's own keys (Enter types, Backspace removes the block,
 * arrows move the selection) must not run while the user types in an input. Escape gives focus back to the block.
 */
export function keepKeys(event: KeyboardEvent<HTMLElement>): void {
  event.stopPropagation();
  if (event.key !== 'Escape') return;
  const root = event.currentTarget.closest<HTMLElement>('[data-block-id]');
  if (root === null) return;
  event.preventDefault();
  root.focus();
}

/** True while the block is selected or one of its fields is being typed in: optional fields show then. */
export function isActive(p: Pick<BlockEditProps, 'isSelected' | 'isEditingText'>): boolean {
  return p.isSelected || p.isEditingText;
}

/** `fo-<prefix>-<value>`, or null for the default value: the renderer's modifier() of @folio/shared/blocks. */
export function mod(prefix: string, value: string, fallback: string): string | null {
  return value === fallback ? null : `fo-${prefix}-${value}`;
}

/** A 0-1 focal coordinate as a whole percentage, as the renderer writes object-position. */
export function focalPercent(n: number): number {
  return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n * 100))) : 50;
}
