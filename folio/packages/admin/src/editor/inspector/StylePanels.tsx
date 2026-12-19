// The style attributes of PLAN 4.3 in the inspector: Color, Typography, Dimensions (width, spacing), Visibility
// and Advanced (anchor, CSS classes). Only what the block type's `supports` turns on is shown. Clearing a value
// removes the attribute, so the block falls back to the theme.
import type { Supports } from '@folio/shared/schema';
import { ANCHOR_RE, SPACE_REFS, isClassList } from '@folio/shared/schema';
import { supportedStyleKeys } from '@folio/shared/registry';
import { useState } from 'react';
import { useStore } from 'zustand';
import { useT, type Translate } from '../../app/i18n';
import { CheckboxGroup, ColorPicker, Field, PanelBody, RadioGroup, Select, TextInput, type PaletteColor } from '../../ui';
import { useEditor } from '../store/context';
import { useBlock } from '../store/selectors';
import styles from './Inspector.module.css';

type Attrs = Readonly<Record<string, unknown>>;
type SpaceRef = (typeof SPACE_REFS)[number];

interface FontSize {
  slug: string;
  name: string;
}

/** The theme's palette from the editor's tokens; entries of the wrong shape are left out. */
export function paletteOf(tokens: Readonly<Record<string, unknown>>): PaletteColor[] {
  const raw = tokens['palette'];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (c): c is PaletteColor =>
      typeof c === 'object' && c !== null && typeof c.slug === 'string' && typeof c.name === 'string' && typeof c.color === 'string',
  );
}

/** The theme's font sizes from the editor's tokens. */
export function fontSizesOf(tokens: Readonly<Record<string, unknown>>): FontSize[] {
  const raw = tokens['fontSizes'];
  if (!Array.isArray(raw)) return [];
  return raw.filter((s): s is FontSize => typeof s === 'object' && s !== null && typeof s.slug === 'string' && typeof s.name === 'string');
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function isSpaceRef(value: unknown): value is SpaceRef {
  return typeof value === 'string' && (SPACE_REFS as readonly string[]).includes(value);
}

/** The color attribute with one part changed; undefined once both parts are empty. */
export function nextColor(current: unknown, part: 'text' | 'background', value: string): Record<string, string> | undefined {
  const next: Record<string, string> = {};
  for (const [k, v] of Object.entries(record(current))) if (typeof v === 'string' && v !== '') next[k] = v;
  if (value === '') delete next[part];
  else next[part] = value;
  return Object.keys(next).length === 0 ? undefined : next;
}

/**
 * The spacing attribute with one side changed. '' is the theme's default: a side left at default while another
 * side of the same box is set is stored as '0', because the stored tuple has a value for every side.
 */
export function nextSpacing(current: unknown, box: 'padding' | 'margin', index: number, value: string): Record<string, unknown> | undefined {
  const spacing = { ...record(current) };
  const size = box === 'padding' ? 4 : 2;
  const before = Array.isArray(spacing[box]) ? (spacing[box] as unknown[]) : [];
  const sides: string[] = Array.from({ length: size }, (_, i) => (isSpaceRef(before[i]) ? (before[i] as string) : ''));
  sides[index] = value;
  if (sides.every((s) => s === '')) delete spacing[box];
  else spacing[box] = sides.map((s) => (s === '' ? '0' : s));
  return Object.keys(spacing).length === 0 ? undefined : spacing;
}

/** The hideOn attribute; undefined when the block shows everywhere. */
export function nextHideOn(values: readonly string[]): string[] | undefined {
  const devices = ['mobile', 'tablet', 'desktop'].filter((d) => values.includes(d));
  return devices.length === 0 ? undefined : devices;
}

function spaceOptions(t: Translate) {
  // i18n-keys: editor.inspector.space.0 editor.inspector.space.xs editor.inspector.space.s editor.inspector.space.m editor.inspector.space.l editor.inspector.space.xl editor.inspector.space.2xl
  return SPACE_REFS.map((ref) => ({ value: ref, label: t(`editor.inspector.space.${ref}`) }));
}

interface PanelProps {
  blockId: string;
  attrs: Attrs;
  set(patch: Record<string, unknown>, coalesce?: string): void;
}

function ColorPanel({ blockId, attrs, set }: PanelProps) {
  const t = useT();
  const editor = useEditor();
  const palette = paletteOf(useStore(editor.env, (s) => s.tokens));
  const color = record(attrs['color']);
  const value = (part: string) => (typeof color[part] === 'string' ? (color[part] as string) : '');
  return (
    <PanelBody title={t('editor.inspector.panel.color')}>
      <ColorPicker
        legend={t('editor.inspector.attr.textColor')}
        id={`fo-inspector-${blockId}-color-text`}
        value={value('text')}
        palette={palette}
        onChange={(next) => set({ color: nextColor(attrs['color'], 'text', next) })}
      />
      <ColorPicker
        legend={t('editor.inspector.attr.background')}
        id={`fo-inspector-${blockId}-color-background`}
        value={value('background')}
        palette={palette}
        onChange={(next) => set({ color: nextColor(attrs['color'], 'background', next) })}
      />
    </PanelBody>
  );
}

function TypographyPanel({ blockId, attrs, set, keys }: PanelProps & { keys: readonly string[] }) {
  const t = useT();
  const editor = useEditor();
  const sizes = fontSizesOf(useStore(editor.env, (s) => s.tokens));
  const fontSize = typeof attrs['fontSize'] === 'string' ? attrs['fontSize'] : '';
  const sizeOptions = sizes.map((s) => ({ value: s.slug, label: s.name }));
  if (fontSize !== '' && !sizes.some((s) => s.slug === fontSize)) sizeOptions.push({ value: fontSize, label: fontSize });
  return (
    <PanelBody title={t('editor.inspector.panel.typography')}>
      {keys.includes('fontSize') ? (
        <Field label={t('editor.inspector.attr.fontSize')} id={`fo-inspector-${blockId}-fontSize`}>
          <Select
            options={sizeOptions}
            placeholder={t('editor.inspector.default')}
            value={fontSize}
            onChange={(event) => set({ fontSize: event.target.value === '' ? undefined : event.target.value })}
          />
        </Field>
      ) : null}
      {keys.includes('textAlign') ? (
        <Field label={t('editor.inspector.attr.textAlign')} id={`fo-inspector-${blockId}-textAlign`}>
          <Select
            options={[
              { value: 'start', label: t('editor.toolbar.align_start') },
              { value: 'center', label: t('editor.toolbar.align_center') },
              { value: 'end', label: t('editor.toolbar.align_end') },
            ]}
            value={typeof attrs['textAlign'] === 'string' ? attrs['textAlign'] : 'start'}
            onChange={(event) => set({ textAlign: event.target.value === 'start' ? undefined : event.target.value })}
          />
        </Field>
      ) : null}
    </PanelBody>
  );
}

const PADDING_SIDES = ['top', 'right', 'bottom', 'left'] as const;
const MARGIN_SIDES = ['top', 'bottom'] as const;

function DimensionsPanel({ blockId, attrs, set, keys }: PanelProps & { keys: readonly string[] }) {
  const t = useT();
  const spacing = record(attrs['spacing']);
  const side = (box: 'padding' | 'margin', index: number): string => {
    const values = spacing[box];
    return Array.isArray(values) && isSpaceRef(values[index]) ? values[index] : '';
  };
  const options = spaceOptions(t);
  const sideSelect = (box: 'padding' | 'margin', name: string, index: number) => (
    // i18n-keys: editor.inspector.side.top editor.inspector.side.right editor.inspector.side.bottom editor.inspector.side.left
    <Field key={name} label={t(`editor.inspector.side.${name}`)} id={`fo-inspector-${blockId}-${box}-${name}`} className={styles.sideField}>
      <Select
        options={options}
        placeholder={t('editor.inspector.default')}
        value={side(box, index)}
        onChange={(event) => set({ spacing: nextSpacing(attrs['spacing'], box, index, event.target.value) })}
      />
    </Field>
  );
  return (
    <PanelBody title={t('editor.inspector.panel.dimensions')}>
      {keys.includes('width') ? (
        <RadioGroup
          legend={t('editor.inspector.attr.width')}
          id={`fo-inspector-${blockId}-width`}
          options={[
            { value: 'content', label: t('editor.inspector.opt.content') },
            { value: 'wide', label: t('editor.inspector.opt.wide') },
            { value: 'full', label: t('editor.inspector.opt.full') },
          ]}
          value={typeof attrs['width'] === 'string' ? attrs['width'] : 'content'}
          onChange={(value) => set({ width: value })}
        />
      ) : null}
      {keys.includes('spacing') ? (
        <>
          <fieldset className={styles.sides}>
            <legend>{t('editor.inspector.attr.padding')}</legend>
            {PADDING_SIDES.map((name, index) => sideSelect('padding', name, index))}
          </fieldset>
          <fieldset className={styles.sides}>
            <legend>{t('editor.inspector.attr.margin')}</legend>
            {MARGIN_SIDES.map((name, index) => sideSelect('margin', name, index))}
          </fieldset>
        </>
      ) : null}
    </PanelBody>
  );
}

function VisibilityPanel({ attrs, set }: PanelProps) {
  const t = useT();
  const hideOn = Array.isArray(attrs['hideOn']) ? (attrs['hideOn'] as string[]) : [];
  return (
    <PanelBody title={t('editor.inspector.panel.visibility')} initialOpen={hideOn.length > 0}>
      <CheckboxGroup
        legend={t('editor.inspector.attr.hideOn')}
        help={t('editor.inspector.help.hide_on')}
        options={[
          { value: 'mobile', label: t('editor.topbar.device_mobile') },
          { value: 'tablet', label: t('editor.topbar.device_tablet') },
          { value: 'desktop', label: t('editor.topbar.device_desktop') },
        ]}
        value={hideOn}
        onChange={(values) => set({ hideOn: nextHideOn(values) })}
      />
    </PanelBody>
  );
}

/** A text attribute that is stored only while valid; the field keeps what was typed and shows the error. */
function CheckedText({
  blockId,
  name,
  value,
  check,
  label,
  help,
  error,
  set,
}: {
  blockId: string;
  name: string;
  value: string;
  check(text: string): boolean;
  label: string;
  help: string;
  error: string;
  set(patch: Record<string, unknown>, coalesce?: string): void;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const text = draft ?? value;
  const valid = text === '' || check(text);
  return (
    <Field label={label} help={help} error={valid ? null : error} id={`fo-inspector-${blockId}-${name}`}>
      <TextInput
        value={text}
        spellCheck={false}
        autoComplete="off"
        onChange={(event) => {
          const next = event.target.value;
          setDraft(next);
          const trimmed = next.trim();
          if (trimmed === '') set({ [name]: undefined }, `field:${blockId}:${name}`);
          else if (check(trimmed)) set({ [name]: trimmed }, `field:${blockId}:${name}`);
        }}
        onBlur={() => setDraft(null)}
      />
    </Field>
  );
}

function AdvancedPanel({ blockId, attrs, set, keys }: PanelProps & { keys: readonly string[] }) {
  const t = useT();
  return (
    <PanelBody title={t('editor.inspector.panel.advanced')} initialOpen={false}>
      {keys.includes('anchor') ? (
        <CheckedText
          key={`anchor-${blockId}`}
          blockId={blockId}
          name="anchor"
          value={typeof attrs['anchor'] === 'string' ? attrs['anchor'] : ''}
          check={(text) => ANCHOR_RE.test(text)}
          label={t('editor.inspector.attr.anchor')}
          help={t('editor.inspector.help.anchor')}
          error={t('editor.inspector.error.anchor')}
          set={set}
        />
      ) : null}
      {keys.includes('className') ? (
        <CheckedText
          key={`class-${blockId}`}
          blockId={blockId}
          name="className"
          value={typeof attrs['className'] === 'string' ? attrs['className'] : ''}
          check={(text) => isClassList(text.replace(/\s+/g, ' '))}
          label={t('editor.inspector.attr.className')}
          help={t('editor.inspector.help.class_name')}
          error={t('editor.inspector.error.class_name')}
          set={(patch, coalesce) =>
            set(typeof patch['className'] === 'string' ? { className: patch['className'].replace(/\s+/g, ' ') } : patch, coalesce)
          }
        />
      ) : null}
    </PanelBody>
  );
}

export interface StylePanelsProps {
  blockId: string;
  supports: Supports | undefined;
}

/** The style panels of one block. */
export function StylePanels({ blockId, supports }: StylePanelsProps) {
  const editor = useEditor();
  const block = useBlock(blockId);
  const keys = supportedStyleKeys(supports);
  if (block === undefined || keys.length === 0) return null;
  const set = (patch: Record<string, unknown>, coalesce?: string) => {
    editor.actions.updateAttrs(blockId, patch, coalesce === undefined ? {} : { coalesce });
  };
  const props = { blockId, attrs: block.attrs, set };
  return (
    <>
      {keys.includes('color') ? <ColorPanel {...props} /> : null}
      {keys.includes('fontSize') || keys.includes('textAlign') ? <TypographyPanel {...props} keys={keys} /> : null}
      {keys.includes('width') || keys.includes('spacing') ? <DimensionsPanel {...props} keys={keys} /> : null}
      {keys.includes('hideOn') ? <VisibilityPanel {...props} /> : null}
      {keys.includes('anchor') || keys.includes('className') ? <AdvancedPanel {...props} keys={keys} /> : null}
    </>
  );
}
