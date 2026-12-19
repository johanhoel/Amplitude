// The inspector fields of the core blocks (PLAN 4.5, 12.2 "core block inspectors"): the attributes that are not
// rich text or style attributes, as FieldSchema (9.5), so SchemaInspector draws them like a plugin block's fields.
// A core block whose edit module brings its own Inspector uses that instead. Labels are
// `editor.inspector.attr.<name>`, option labels `editor.inspector.opt.<value>`; a test checks they are all in the
// English catalog, since they are not t() calls.
import type { FieldSchema, Option } from '@folio/shared/fields';
import { SPACE_REFS } from '@folio/shared/schema';
import { EMBED_ASPECTS } from '@folio/shared/util';
import { NUMBER_CODEC, type FieldCodec, type PatchAdjust } from '../SchemaInspector';

/** The i18n key of an option value: '16/9' becomes 'editor.inspector.opt.16_9'. */
export function optionKey(value: string): string {
  return `editor.inspector.opt.${value.replace(/[^A-Za-z0-9_-]/g, '_')}`;
}

function options(values: readonly string[]): Option[] {
  return values.map((v) => ({ value: v, label: optionKey(v) }));
}

function label(name: string): string {
  return `editor.inspector.attr.${name}`;
}

function select(name: string, values: readonly string[], extra: Partial<FieldSchema> = {}): FieldSchema {
  return { type: 'select', label: label(name), options: options(values), ...extra } as FieldSchema;
}

/** A select of theme spacing steps, labeled like the spacing panel. */
function spaceSelect(name: string): FieldSchema {
  return { type: 'select', label: label(name), options: SPACE_REFS.map((ref) => ({ value: ref, label: `editor.inspector.space.${ref}` })) };
}

/** A select of HTML elements: 'section' is labeled by `editor.inspector.tag.section`. */
function tagSelect(values: readonly string[]): FieldSchema {
  return { type: 'select', label: label('tag'), options: values.map((v) => ({ value: v, label: `editor.inspector.tag.${v}` })) };
}

function toggle(name: string): FieldSchema {
  return { type: 'boolean', label: label(name), display: 'toggle' };
}

function integer(name: string, min: number, max: number, extra: Partial<FieldSchema> = {}): FieldSchema {
  return { type: 'integer', label: label(name), min, max, ...extra } as FieldSchema;
}

function text(name: string, extra: Partial<FieldSchema> = {}): FieldSchema {
  return { type: 'text', label: label(name), ...extra } as FieldSchema;
}

export interface CoreFieldSet {
  fields: Record<string, FieldSchema>;
  codecs?: Record<string, FieldCodec>;
  /** Attributes outside `fields` that a change also sets (SchemaInspector `adjust`). */
  adjust?: PatchAdjust;
}

const JUSTIFY = ['start', 'center', 'end', 'space-between'] as const;
const MIN_HEIGHTS = ['auto', '50vh', '75vh', '100vh'] as const;
const POSITIONS = [
  'top-start',
  'top-center',
  'top-end',
  'center-start',
  'center',
  'center-end',
  'bottom-start',
  'bottom-center',
  'bottom-end',
] as const;

/** Field sets by block type. Types missing here have nothing to set besides their style attributes. */
export const CORE_FIELDS: Readonly<Record<string, CoreFieldSet>> = {
  'core/paragraph': { fields: { dropCap: toggle('dropCap') } },
  'core/heading': {
    fields: {
      level: { type: 'select', label: label('level'), options: [1, 2, 3, 4, 5, 6].map((n) => ({ value: String(n), label: `editor.inspector.level.${n}` })) },
    },
    codecs: { level: NUMBER_CODEC },
  },
  'core/quote': { fields: { variant: select('variant', ['default', 'pull']) } },
  'core/code': {
    fields: {
      language: text('language', { pattern: '^[a-z0-9+#-]{0,20}$', maxLength: 20, help: 'editor.inspector.help.language' }),
      wrap: toggle('wrap'),
    },
  },
  'core/table': {
    fields: { headRow: toggle('headRow'), headCol: toggle('headCol'), footRow: toggle('footRow'), striped: toggle('striped') },
  },
  'core/section': {
    fields: {
      tag: tagSelect(['section', 'div', 'header', 'footer', 'aside']),
      innerWidth: select('innerWidth', ['content', 'wide', 'full']),
      minHeight: select('minHeight', MIN_HEIGHTS),
      vAlign: select('vAlign', ['top', 'center', 'bottom']),
    },
  },
  'core/group': {
    fields: {
      layout: select('layout', ['stack', 'row', 'grid']),
      gap: spaceSelect('gap'),
      justify: select('justify', JUSTIFY),
      align: select('align', ['start', 'center', 'end', 'stretch']),
      wrap: { ...toggle('wrap'), showIf: { field: 'layout', equals: 'row' } },
      gridColumns: integer('gridColumns', 2, 6, { showIf: { field: 'layout', equals: 'grid' } }),
    },
  },
  'core/image': {
    fields: {
      mediaId: { type: 'media', label: label('image'), accept: ['image'] },
      alt: {
        type: 'textarea',
        label: label('alt'),
        help: 'editor.inspector.help.alt',
        rows: 2,
        maxLength: 500,
        showIf: { field: 'decorative', equals: false },
      },
      decorative: { ...toggle('decorative'), help: 'editor.inspector.help.decorative' },
      linkTo: select('linkTo', ['none', 'media', 'custom']),
      href: { type: 'url', label: label('href'), allowRelative: true, allowInternal: true, showIf: { field: 'linkTo', equals: 'custom' } },
      newTab: { ...toggle('newTab'), showIf: { field: 'linkTo', in: ['media', 'custom'] } },
      size: select('size', ['medium', 'large', 'xlarge', 'full']),
      align: select('align', ['none', 'start', 'center', 'end']),
      aspect: select('aspect', ['auto', '1/1', '4/3', '3/2', '16/9', '3/4']),
      rounded: toggle('rounded'),
    },
    // Images come from the library (4.5): choosing one also clears an outside address saved before that rule,
    // which the inspector does not show and the server refuses.
    adjust: (patch, current) =>
      typeof patch['mediaId'] === 'number' && typeof current['externalUrl'] === 'string' && current['externalUrl'] !== '' ? { ...patch, externalUrl: '' } : patch,
  },
  'core/embed': {
    fields: {
      title: text('frameTitle', { maxLength: 200, help: 'editor.inspector.help.frame_title' }),
      aspect: select('aspect', EMBED_ASPECTS),
    },
  },
  'core/columns': {
    fields: {
      gap: spaceSelect('gap'),
      stackBelow: select('stackBelow', ['tablet', 'mobile', 'never']),
      vAlign: select('vAlign', ['top', 'center', 'bottom', 'stretch']),
      reverseOnStack: toggle('reverseOnStack'),
    },
  },
  'core/column': { fields: { vAlign: select('vAlign', ['inherit', 'top', 'center', 'bottom']) } },
  'core/cover': {
    fields: {
      mediaId: { type: 'media', label: label('mediaId'), accept: ['image'] },
      overlay: { type: 'color', label: label('overlay') },
      overlayOpacity: integer('overlayOpacity', 0, 100, { unit: '=%' }),
      minHeight: select('minHeight', MIN_HEIGHTS),
      contentPosition: select('contentPosition', POSITIONS),
      tag: tagSelect(['section', 'div', 'header']),
      textColor: select('textColor', ['light', 'dark']),
    },
  },
  'core/buttons': { fields: { justify: select('justify', JUSTIFY), stack: select('stack', ['never', 'mobile']) } },
  'core/button': {
    fields: {
      href: { type: 'url', label: label('href'), allowRelative: true, allowInternal: true },
      newTab: toggle('newTab'),
      rel: { type: 'checkboxes', label: label('rel'), options: options(['nofollow', 'sponsored']) },
      variant: select('variant', ['fill', 'outline', 'link']),
      size: select('size', ['s', 'm', 'l']),
      fullWidth: toggle('fullWidth'),
    },
  },
  'core/spacer': { fields: { height: spaceSelect('height') } },
  'core/divider': { fields: { style: select('style', ['line', 'dots', 'wide']) } },
  'core/gallery': {
    fields: {
      items: {
        type: 'repeater',
        label: label('images'),
        maxItems: 100,
        sortable: true,
        fields: {
          mediaId: { type: 'media', label: label('image'), accept: ['image'], required: true },
          alt: { type: 'textarea', label: label('alt'), help: 'editor.inspector.help.alt', rows: 2, maxLength: 500 },
        },
      },
      columns: integer('columns', 2, 6),
      crop: toggle('crop'),
      gap: spaceSelect('gap'),
      linkTo: select('linkTo', ['none', 'media']),
      size: select('size', ['medium', 'large']),
    },
  },
  'core/video': {
    fields: {
      mediaId: { type: 'media', label: label('video'), accept: ['video'] },
      posterId: { type: 'media', label: label('posterId'), accept: ['image'] },
      autoplay: { ...toggle('autoplay'), help: 'editor.inspector.help.autoplay' },
      loop: toggle('loop'),
      muted: toggle('muted'),
      controls: toggle('controls'),
    },
  },
  'core/audio': { fields: { mediaId: { type: 'media', label: label('audio'), accept: ['audio'] }, loop: toggle('loop') } },
  'core/file': {
    fields: { mediaId: { type: 'media', label: label('file'), accept: ['document', 'image', 'video', 'audio'] }, showButton: toggle('showButton') },
  },
  'core/post-list': {
    fields: {
      postType: { type: 'select', label: label('postType'), options: 'postTypes' },
      categories: { type: 'term', label: label('categories'), taxonomy: 'category', multiple: true },
      tags: { type: 'term', label: label('tags'), taxonomy: 'post_tag', multiple: true },
      count: integer('count', 1, 24),
      offset: integer('offset', 0, 100),
      orderBy: select('orderBy', ['date', 'title', 'modified', 'menu_order']),
      order: select('order', ['desc', 'asc']),
      stickyFirst: toggle('stickyFirst'),
      excludeCurrent: toggle('excludeCurrent'),
      layout: select('layout', ['list', 'grid', 'featured']),
      columns: integer('columns', 2, 4, { showIf: { field: 'layout', equals: 'grid' } }),
      show: {
        type: 'group',
        label: label('show'),
        fields: {
          image: toggle('showImage'),
          date: toggle('showDate'),
          excerpt: toggle('showExcerpt'),
          author: toggle('showAuthor'),
          categories: toggle('showCategories'),
          readMore: toggle('showReadMore'),
        },
      },
      imageAspect: select('imageAspect', ['16/9', '4/3', '1/1']),
      pagination: toggle('pagination'),
    },
  },
  'core/site-title': { fields: { tag: tagSelect(['p', 'h1']), link: toggle('link') } },
  'core/site-logo': {
    fields: { width: integer('logoWidth', 32, 400, { unit: '=px' }), link: toggle('link'), fallbackToTitle: toggle('fallbackToTitle') },
  },
  'core/navigation': {
    fields: {
      location: { type: 'select', label: label('location'), options: 'menuLocations' },
      orientation: select('orientation', ['horizontal', 'vertical']),
      collapse: select('collapse', ['never', 'mobile', 'always']),
      submenus: select('submenus', ['dropdown', 'expanded']),
      justify: select('justify', ['start', 'center', 'end']),
    },
  },
  'core/language-switcher': {
    fields: {
      style: select('style', ['list', 'dropdown']),
      label: select('switcherLabel', ['name', 'code']),
      missing: select('missing', ['home', 'hide']),
    },
  },
  'core/search': {
    fields: {
      label: text('searchLabel', { maxLength: 100, help: 'editor.inspector.help.site_default' }),
      placeholder: text('placeholder', { maxLength: 100, help: 'editor.inspector.help.site_default' }),
      buttonText: text('buttonText', { maxLength: 50, help: 'editor.inspector.help.site_default' }),
      showLabel: toggle('showLabel'),
      postType: { type: 'select', label: label('searchPostType'), options: 'postTypes' },
    },
  },
  'core/social-links': {
    fields: {
      links: {
        type: 'repeater',
        label: label('links'),
        maxItems: 20,
        sortable: true,
        itemLabel: label('service'),
        fields: {
          service: { type: 'select', label: label('service'), options: 'socialServices', required: true },
          url: { type: 'url', label: label('url'), required: true },
          label: text('linkLabel', { maxLength: 100 }),
        },
      },
      size: select('size', ['s', 'm', 'l']),
      style: select('style', ['icon', 'icon-label', 'pill']),
      newTab: toggle('newTab'),
    },
  },
};

/** Every label and help key the core fields use, for the catalog check. */
export function coreLabelKeys(): string[] {
  const keys = new Set<string>();
  const visit = (fields: Record<string, FieldSchema>) => {
    for (const field of Object.values(fields)) {
      if (!field.label.startsWith('=')) keys.add(field.label);
      if (field.help !== undefined && !field.help.startsWith('=')) keys.add(field.help);
      if (field.type === 'select' || field.type === 'radio' || field.type === 'checkboxes') {
        if (Array.isArray(field.options)) for (const o of field.options) keys.add(o.label);
      }
      if (field.type === 'repeater' && field.itemLabel !== undefined && !field.itemLabel.startsWith('=')) keys.add(field.itemLabel);
      if (field.type === 'group' || field.type === 'repeater') visit(field.fields);
    }
  };
  for (const set of Object.values(CORE_FIELDS)) visit(set.fields);
  return [...keys];
}
