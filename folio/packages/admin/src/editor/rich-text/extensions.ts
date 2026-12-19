// The TipTap schema of one rich text field (PLAN 4.2, 12.4). StarterKit 3 configured per field: the block-level
// nodes and TipTap's own history are off (they are blocks, or the store's job), lists only in a list field, and
// every mark the field does not allow is off. Link and Underline come from StarterKit and are configured there.
// The link mark is not inclusive, so text typed at the end of a link is plain text, as in most editors.
import type { MarkType, RichTextKind } from '@folio/shared/richtext';
import { isAllowedUrl } from '@folio/shared/util';
import { Subscript } from '@tiptap/extension-subscript';
import { Superscript } from '@tiptap/extension-superscript';
import { Placeholder } from '@tiptap/extensions';
import { Node, type Extensions } from '@tiptap/react';
import { StarterKit } from '@tiptap/starter-kit';
import { registerCustomProtocol } from 'linkifyjs';
import { TokenNode } from './token-node';

/**
 * The link schemes of PLAN 4.6 that linkify, which finds typed addresses for the link mark, does not know. Neither
 * takes `//` after the colon (`tel:5550100`, `folio:media/12`), so the slashes are optional.
 */
const LINK_SCHEMES = [
  { scheme: 'tel', optionalSlashes: true },
  { scheme: 'folio', optionalSlashes: true },
];

// linkify builds its scanner the first time it reads text and ignores schemes registered after that, so they are
// registered once, here, before any field editor exists. TipTap's Link would register them a tick after each editor
// is created and reset linkify whenever one is destroyed; the field's Link below has both hooks turned off.
for (const { scheme, optionalSlashes } of LINK_SCHEMES) registerCustomProtocol(scheme, optionalSlashes);

/** The document of a field: one paragraph (inline), paragraphs, or the list's items (the doc is the list). */
function documentNode(kind: RichTextKind) {
  if (kind === 'list') {
    return Node.create({
      name: 'doc',
      topNode: true,
      content: 'listItem+',
      addAttributes() {
        return { listType: { default: 'bulletList' }, start: { default: 1 } };
      },
    });
  }
  return Node.create({ name: 'doc', topNode: true, content: kind === 'inline' ? 'paragraph' : 'paragraph+' });
}

/**
 * The paragraph node. In an inline field it is the one line of text inside the field's own element (a `<p>` or
 * `<h2>` of the block), so it renders as a `<span>` (shown as a block by the canvas CSS) instead of a nested `<p>`.
 */
function paragraphNode(kind: RichTextKind) {
  return Node.create({
    name: 'paragraph',
    priority: 1000,
    group: 'block',
    content: 'inline*',
    parseHTML() {
      return [{ tag: 'p' }, { tag: 'span.fo-rt-line' }];
    },
    renderHTML() {
      return kind === 'inline' ? ['span', { class: 'fo-rt-line' }, 0] : ['p', 0];
    },
  });
}

/**
 * StarterKit with its Link mark made non-inclusive. TipTap's Link is inclusive whenever `autolink` is on, so the
 * words typed right after a link would join it. The mark is still the one StarterKit adds, with its options, minus
 * the create and destroy hooks that register the link schemes and reset linkify (see LINK_SCHEMES).
 */
const FieldStarterKit = StarterKit.extend({
  addExtensions() {
    return (this.parent?.() ?? []).map((extension) =>
      extension.name === 'link' ? extension.extend({ inclusive: false, onCreate: () => undefined, onDestroy: () => undefined }) : extension,
    );
  },
});

export interface FieldExtensionOptions {
  kind: RichTextKind;
  marks: readonly MarkType[];
  /** The translated placeholder. */
  placeholder: string;
  /** The keymap and any other field extensions (slash menu), added after the schema. */
  extra?: Extensions;
}

export function fieldExtensions({ kind, marks, placeholder, extra = [] }: FieldExtensionOptions): Extensions {
  const has = (m: MarkType) => marks.includes(m);
  const list = kind === 'list';
  return [
    documentNode(kind),
    paragraphNode(kind),
    FieldStarterKit.configure({
      document: false,
      paragraph: false,
      heading: false,
      codeBlock: false,
      blockquote: false,
      horizontalRule: false,
      dropcursor: false,
      gapcursor: false,
      trailingNode: false,
      undoRedo: false,
      bulletList: list ? {} : false,
      orderedList: list ? {} : false,
      listItem: list ? {} : false,
      listKeymap: list ? {} : false,
      bold: has('bold') ? {} : false,
      italic: has('italic') ? {} : false,
      underline: has('underline') ? {} : false,
      strike: has('strike') ? {} : false,
      code: has('code') ? {} : false,
      link: has('link')
        ? {
            openOnClick: false,
            autolink: true,
            linkOnPaste: false,
            protocols: LINK_SCHEMES,
            // Only the link values of PLAN 4.6: http, https, mailto, tel, folio:, /paths and #fragments.
            isAllowedUri: (url: string) => isAllowedUrl(url),
            // A link has no target or rel unless the popover sets them.
            HTMLAttributes: { target: null, rel: null, class: null },
          }
        : false,
    }),
    ...(has('subscript') ? [Subscript] : []),
    ...(has('superscript') ? [Superscript] : []),
    Placeholder.configure({ placeholder, showOnlyCurrent: false, includeChildren: true }),
    TokenNode,
    ...extra,
  ];
}
