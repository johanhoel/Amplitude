// Pasting into a live field (PLAN 12.4). HTML is parsed with DOMParser into an inert document and read through
// an allowlist that mirrors the `post` sanitize policy: only the elements below produce anything, every attribute
// but a link's href (checked by checkUrl), an image's alt and a code block's language is ignored, and nothing of
// the pasted markup reaches the page as markup. Block-level HTML becomes blocks (p, h1-h6 (h1 becomes h2), ul,
// ol, blockquote, pre, table, hr, img, Word's list paragraphs); inline HTML and plain text stay in the field.
import type { BlockRegistry } from '@folio/shared/registry';
import {
  LINK_RELS,
  MARK_TYPES,
  MAX_LIST_DEPTH,
  type Inline,
  type InlineNode,
  type LinkRel,
  type ListItem,
  type ListJSON,
  type Mark,
  type MarkType,
  type Paragraph,
} from '@folio/shared/richtext';
import { LIMITS, type Block } from '@folio/shared/schema';
import { checkUrl, parseEmbedUrl } from '@folio/shared/util';
import { createBlock } from '../store/actions';
import { concatInline, filterInlineMarks } from '../store/text';
import { fieldDef } from './fields';

/** The tags of the `post` policy (server/src/security/sanitize.ts). Others are unwrapped or dropped. */
export const POST_TAGS = new Set([
  'p', 'br', 'strong', 'b', 'em', 'i', 'u', 's', 'sub', 'sup', 'code', 'pre', 'blockquote', 'ul', 'ol', 'li', 'a',
  'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'img', 'figure', 'figcaption', 'table', 'thead', 'tbody', 'tfoot', 'tr', 'th',
  'td', 'span', 'div', 'small', 'mark', 'abbr', 'cite', 'q', 'dl', 'dt', 'dd',
]);

/** Elements whose content is never text of the document. */
const DROPPED = new Set([
  'script', 'style', 'template', 'iframe', 'object', 'embed', 'head', 'meta', 'link', 'title', 'noscript', 'svg',
  'math', 'video', 'audio', 'canvas', 'form', 'input', 'button', 'select', 'textarea', 'xml', 'colgroup', 'col',
]);

/** Elements that start a new block. Others are inline and add to the current paragraph. */
const BLOCK_TAGS = new Set([
  'p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'blockquote', 'pre', 'table', 'hr', 'img', 'figure',
  'figcaption', 'div', 'section', 'article', 'main', 'header', 'footer', 'nav', 'aside', 'dl', 'dt', 'dd', 'body',
  'html', 'address', 'details', 'summary', 'center', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td', 'caption',
]);

/** Embeds a single pasted URL turns into (12.4). */
const PASTE_EMBEDS = new Set(['youtube', 'vimeo', 'spotify', 'soundcloud']);

export interface PasteResult {
  blocks: Block[];
  /** Images that became empty image blocks and need uploading. */
  images: number;
}

function tagOf(node: Node): string {
  return node.nodeType === 1 ? (node as Element).localName.toLowerCase() : '';
}

function styleOf(el: Element): string {
  return (el.getAttribute('style') ?? '').toLowerCase();
}

function hasBlockDescendant(el: Element): boolean {
  for (const child of Array.from(el.children)) {
    const tag = tagOf(child);
    if (BLOCK_TAGS.has(tag) || hasBlockDescendant(child)) return true;
  }
  return false;
}

function sortMarks(marks: Mark[]): Mark[] {
  const seen = new Set<string>();
  const out = marks.filter((m) => (seen.has(m.type) ? false : (seen.add(m.type), true)));
  return out.sort((a, b) => MARK_TYPES.indexOf(a.type) - MARK_TYPES.indexOf(b.type));
}

function pushText(out: InlineNode[], text: string, marks: readonly Mark[]): void {
  for (let start = 0; start < text.length; start += LIMITS.textNode) {
    const piece = text.slice(start, start + LIMITS.textNode);
    const node: InlineNode = marks.length > 0 ? { type: 'text', text: piece, marks: sortMarks([...marks]) } : { type: 'text', text: piece };
    const joined = concatInline(out.splice(out.length - 1, 1), [node]);
    out.push(...joined);
  }
}

/** The marks an element adds: tags, and the inline styles Word and Google Docs write instead of tags. */
function marksOf(el: Element, inherited: readonly Mark[]): Mark[] | null {
  const tag = tagOf(el);
  const style = styleOf(el);
  // Word's list bullets and numbers: the list is rebuilt from the paragraphs, so the marker text goes.
  if (/mso-list\s*:\s*ignore/.test(style)) return null;
  const marks = [...inherited];
  const add = (type: Exclude<MarkType, 'link'>) => marks.push({ type });
  const fontWeight = /font-weight\s*:\s*([a-z0-9]+)/.exec(style)?.[1];
  const notBold = fontWeight === 'normal' || fontWeight === '400' || fontWeight === 'lighter';
  if ((tag === 'b' || tag === 'strong') && !notBold) add('bold');
  else if (fontWeight === 'bold' || fontWeight === 'bolder' || (fontWeight !== undefined && Number(fontWeight) >= 600)) add('bold');
  if (tag === 'i' || tag === 'em' || /font-style\s*:\s*italic/.test(style)) add('italic');
  if (tag === 'u' || /text-decoration[a-z-]*\s*:[^;]*underline/.test(style)) add('underline');
  if (tag === 's' || tag === 'strike' || tag === 'del' || /text-decoration[a-z-]*\s*:[^;]*line-through/.test(style)) add('strike');
  if (tag === 'code' || tag === 'kbd' || tag === 'samp' || tag === 'tt') add('code');
  if (tag === 'sub' || /vertical-align\s*:\s*sub/.test(style)) add('subscript');
  if (tag === 'sup' || /vertical-align\s*:\s*super/.test(style)) add('superscript');
  if (tag === 'a') {
    const checked = checkUrl(el.getAttribute('href') ?? '');
    if (checked !== null) {
      const attrs: { href: string; target?: '_blank'; rel?: LinkRel[] } = { href: checked.url };
      if (el.getAttribute('target') === '_blank') attrs.target = '_blank';
      const rel = (el.getAttribute('rel') ?? '').toLowerCase().split(/\s+/);
      const kept = LINK_RELS.filter((r) => rel.includes(r));
      if (kept.length > 0) attrs.rel = kept;
      const index = marks.findIndex((m) => m.type === 'link');
      if (index >= 0) marks.splice(index, 1);
      marks.push({ type: 'link', attrs });
    }
  }
  return marks;
}

/** A Folio token copied out of the editor (`<span data-token="core/year">`). */
function tokenOf(el: Element): InlineNode | null {
  const name = el.getAttribute('data-token');
  if (name === null || !/^[a-z0-9-]+\/[a-z0-9-]+$/.test(name)) return null;
  const raw = el.getAttribute('data-token-args');
  if (raw !== null) {
    try {
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const args: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed)) if (typeof v === 'string') args[k] = v;
        return { type: 'token', attrs: { name, args } };
      }
    } catch {
      // A token with broken arguments keeps its name.
    }
  }
  return { type: 'token', attrs: { name } };
}

/** Inline content of an element: text with marks, hard breaks and tokens. Block children add a hard break. */
function inlineOf(node: Node, marks: readonly Mark[], out: InlineNode[], pre = false): void {
  if (node.nodeType === 3) {
    const raw = node.nodeValue ?? '';
    const text = pre ? raw : raw.replace(/[\t\n\r ]+/g, ' ');
    if (text !== '') pushText(out, text, marks);
    return;
  }
  if (node.nodeType !== 1) return;
  const el = node as Element;
  const tag = tagOf(el);
  if (DROPPED.has(tag) || tag === 'img') return;
  if (tag === 'br') {
    out.push({ type: 'hardBreak' });
    return;
  }
  if (tag === 'span' && el.hasAttribute('data-token')) {
    const token = tokenOf(el);
    if (token !== null) out.push(token);
    return;
  }
  const own = marksOf(el, marks);
  if (own === null) return;
  const startsLine = BLOCK_TAGS.has(tag) && out.length > 0 && out[out.length - 1]?.type !== 'hardBreak';
  if (startsLine) out.push({ type: 'hardBreak' });
  for (const child of Array.from(el.childNodes)) inlineOf(child, own, out, pre || tag === 'pre');
}

/** Trims spaces at both ends of a line and drops text nodes that end up empty. */
function trimInline(inline: InlineNode[]): Inline {
  const out = inline.map((n) => ({ ...n }) as InlineNode);
  const first = out[0];
  if (first?.type === 'text') first.text = first.text.replace(/^[ \u00a0]+/, '');
  const last = out[out.length - 1];
  if (last?.type === 'text') last.text = last.text.replace(/[ \u00a0]+$/, '');
  while (out[out.length - 1]?.type === 'hardBreak') out.pop();
  return out.filter((n) => n.type !== 'text' || n.text !== '');
}

function isBlankInline(inline: Inline): boolean {
  return inline.every((n) => n.type === 'text' && n.text.replace(/[\s\u00a0]+/g, '') === '');
}

interface WordItem {
  /** Word's list id (l0, l1): a new id starts a new list. */
  list: string;
  level: number;
  ordered: boolean;
  inline: Inline;
}

/** Word writes list items as `<p style="mso-list:l0 level2 lfo1">` with the marker in a mso-list:Ignore span. */
function wordListItem(el: Element): WordItem | null {
  const style = styleOf(el);
  const m = /mso-list\s*:\s*(l\d+)\s+level(\d+)/.exec(style);
  if (m === null) return null;
  const marker = Array.from(el.querySelectorAll('span'))
    .find((s) => /mso-list\s*:\s*ignore/.test(styleOf(s)))
    ?.textContent?.trim() ?? '';
  const ordered = /^(\d+|[a-z]|[ivxlcdm]+)[.)]$/i.test(marker);
  const out: InlineNode[] = [];
  for (const child of Array.from(el.childNodes)) inlineOf(child, [], out);
  return { list: m[1] ?? '', level: Math.max(1, Math.min(MAX_LIST_DEPTH, Number(m[2]))), ordered, inline: trimInline(out) };
}

function paragraphOf(inline: Inline): Paragraph {
  return inline.length > 0 ? { type: 'paragraph', content: inline } : { type: 'paragraph' };
}

/** Builds nested lists from Word's flat items. */
function listFromWord(items: WordItem[]): ListJSON {
  const root: ListJSON = { type: items[0]?.ordered ? 'orderedList' : 'bulletList', content: [] };
  const stack: ListJSON[] = [root];
  for (const item of items) {
    while (stack.length > item.level) stack.pop();
    while (stack.length < item.level) {
      const parent = stack[stack.length - 1] as ListJSON;
      let holder = parent.content[parent.content.length - 1];
      if (holder === undefined) {
        holder = { type: 'listItem', content: [{ type: 'paragraph' }] };
        parent.content.push(holder);
      }
      const nested: ListJSON = { type: item.ordered ? 'orderedList' : 'bulletList', content: [] };
      holder.content.push(nested);
      stack.push(nested);
    }
    (stack[stack.length - 1] as ListJSON).content.push({ type: 'listItem', content: [paragraphOf(item.inline)] });
  }
  return root;
}

/** An HTML list as ListJSON. Lists deeper than 4 levels move their items up to the fourth. */
function listOf(el: Element, depth: number, marks: readonly Mark[]): ListJSON {
  const list: ListJSON = { type: tagOf(el) === 'ol' ? 'orderedList' : 'bulletList', content: [] };
  const start = Number(el.getAttribute('start'));
  if (list.type === 'orderedList' && Number.isInteger(start) && start >= 0 && start !== 1) list.attrs = { start };
  const addItems = (from: Element, into: ListJSON, level: number) => {
    for (const child of Array.from(from.children)) {
      const tag = tagOf(child);
      if (tag === 'ul' || tag === 'ol') {
        // A list directly inside a list (no <li>): its items join this level.
        addItems(child, into, level);
        continue;
      }
      if (tag !== 'li') continue;
      const out: InlineNode[] = [];
      const nested: Element[] = [];
      for (const part of Array.from(child.childNodes)) {
        const t = tagOf(part);
        if (t === 'ul' || t === 'ol') nested.push(part as Element);
        else inlineOf(part, marks, out);
      }
      const item: ListItem = { type: 'listItem', content: [paragraphOf(trimInline(out))] };
      into.content.push(item);
      for (const n of nested) {
        if (level < MAX_LIST_DEPTH) item.content.push(listOf(n, level + 1, marks));
        else addItems(n, into, level);
      }
    }
  };
  addItems(el, list, depth);
  if (list.content.length === 0) list.content.push({ type: 'listItem', content: [{ type: 'paragraph' }] });
  return list;
}

const LANGUAGE_RE = /^[a-z0-9+#-]{0,20}$/;

function codeLanguage(el: Element): string {
  const classes = `${el.getAttribute('class') ?? ''} ${el.querySelector('code')?.getAttribute('class') ?? ''}`;
  const lang = /(?:^|\s)(?:language|lang)-([a-z0-9+#-]+)/i.exec(classes)?.[1]?.toLowerCase() ?? '';
  return LANGUAGE_RE.test(lang) ? lang : '';
}

const MAX_ROWS = 200;
const MAX_COLS = 20;

/** Converts pasted HTML to blocks. Types that are not registered become paragraphs of their text. */
export function htmlToBlocks(html: string, registry: Pick<BlockRegistry, 'get'>): PasteResult {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const blocks: Block[] = [];
  let images = 0;
  let line: InlineNode[] = [];

  const has = (type: string) => registry.get(type) !== undefined;
  const marksFor = (type: string, attr: string) => fieldDef(registry.get(type), attr)?.marks;
  const push = (type: string, attrs: Record<string, unknown>) => {
    if (has(type)) blocks.push(createBlock(registry, type, attrs));
  };
  const paragraph = (inline: Inline) => {
    if (isBlankInline(inline)) return;
    if (has('core/paragraph')) push('core/paragraph', { text: filterInlineMarks(inline, marksFor('core/paragraph', 'text')) });
  };
  const flush = () => {
    const inline = trimInline(line);
    line = [];
    paragraph(inline);
  };
  const textOfLines = (lines: Inline[]) => {
    for (const l of lines) paragraph(l);
  };

  const walk = (parent: Node, marks: readonly Mark[]) => {
    const children = Array.from(parent.childNodes);
    for (let i = 0; i < children.length; i++) {
      const node = children[i] as Node;
      if (node.nodeType === 3) {
        inlineOf(node, marks, line);
        continue;
      }
      if (node.nodeType !== 1) continue;
      const el = node as Element;
      const tag = tagOf(el);
      if (DROPPED.has(tag)) continue;
      if (!BLOCK_TAGS.has(tag)) {
        if (tag === 'span' && el.hasAttribute('data-token')) {
          inlineOf(el, marks, line);
          continue;
        }
        if (hasBlockDescendant(el)) {
          // Google Docs wraps the whole document in <b style="font-weight:normal">.
          const own = marksOf(el, marks);
          flush();
          if (own !== null) walk(el, own);
          flush();
        } else {
          inlineOf(el, marks, line);
        }
        continue;
      }
      flush();
      if (tag === 'p' || tag === 'div') {
        const word = tag === 'p' ? wordListItem(el) : null;
        if (word !== null) {
          const items = [word];
          while (i + 1 < children.length) {
            const next = children[i + 1] as Node;
            if (next.nodeType === 8 || (next.nodeType === 3 && (next.nodeValue ?? '').trim() === '')) {
              i += 1;
              continue;
            }
            const nextItem = next.nodeType === 1 && tagOf(next) === 'p' ? wordListItem(next as Element) : null;
            if (nextItem === null || nextItem.list !== word.list) break;
            items.push(nextItem);
            i += 1;
          }
          const list = listFromWord(items);
          if (has('core/list')) push('core/list', { items: list });
          else textOfLines(items.map((it) => it.inline));
          continue;
        }
        if (tag === 'div' && hasBlockDescendant(el)) walk(el, marks);
        else {
          const out: InlineNode[] = [];
          for (const child of Array.from(el.childNodes)) inlineOf(child, marks, out);
          paragraph(trimInline(out));
          // Images inside a paragraph come after its text.
          for (const img of Array.from(el.querySelectorAll('img'))) {
            images += 1;
            push('core/image', { alt: (img.getAttribute('alt') ?? '').slice(0, 500) });
          }
        }
        continue;
      }
      if (/^h[1-6]$/.test(tag)) {
        const out: InlineNode[] = [];
        for (const child of Array.from(el.childNodes)) inlineOf(child, marks, out);
        const text = trimInline(out);
        if (isBlankInline(text)) continue;
        // One h1 per page is the title, so a pasted h1 becomes an h2.
        const level = Math.max(2, Number(tag.slice(1)));
        if (has('core/heading')) push('core/heading', { text: filterInlineMarks(text, marksFor('core/heading', 'text')), level });
        else paragraph(text);
        continue;
      }
      if (tag === 'ul' || tag === 'ol') {
        const list = listOf(el, 1, marks);
        if (has('core/list')) push('core/list', { items: list });
        else textOfLines(list.content.map((it) => it.content[0].content ?? []));
        continue;
      }
      if (tag === 'li') {
        const out: InlineNode[] = [];
        for (const child of Array.from(el.childNodes)) inlineOf(child, marks, out);
        paragraph(trimInline(out));
        continue;
      }
      if (tag === 'blockquote') {
        const body: Paragraph[] = [];
        let cite: Inline = [];
        let current: InlineNode[] = [];
        const end = () => {
          const t = trimInline(current);
          current = [];
          if (!isBlankInline(t)) body.push(paragraphOf(t));
        };
        const collect = (from: Element) => {
          for (const child of Array.from(from.childNodes)) {
            const t = tagOf(child);
            if (t === 'cite' || t === 'footer') {
              const out: InlineNode[] = [];
              inlineOf(child, marks, out);
              cite = trimInline(out);
            } else if (child.nodeType === 1 && BLOCK_TAGS.has(t)) {
              end();
              if (hasBlockDescendant(child as Element)) collect(child as Element);
              else {
                inlineOf(child, marks, current);
                end();
              }
            } else inlineOf(child, marks, current);
          }
        };
        collect(el);
        end();
        if (body.length === 0 && cite.length === 0) continue;
        if (has('core/quote')) push('core/quote', { body: body.length > 0 ? body : [{ type: 'paragraph' }], cite });
        else textOfLines([...body.map((p) => p.content ?? []), cite]);
        continue;
      }
      if (tag === 'pre') {
        const code = (el.textContent ?? '').replace(/\r\n?/g, '\n').slice(0, 100_000);
        if (has('core/code')) push('core/code', { code, language: codeLanguage(el) });
        else textOfLines(code.split('\n').map((l): Inline => (l === '' ? [] : [{ type: 'text', text: l }])));
        continue;
      }
      if (tag === 'hr') {
        push('core/divider', {});
        continue;
      }
      if (tag === 'img') {
        images += 1;
        push('core/image', { alt: (el.getAttribute('alt') ?? '').slice(0, 500) });
        continue;
      }
      if (tag === 'figure') {
        const img = el.querySelector('img');
        if (img !== null) {
          images += 1;
          const caption = el.querySelector('figcaption');
          const out: InlineNode[] = [];
          if (caption !== null) inlineOf(caption, marks, out);
          push('core/image', { alt: (img.getAttribute('alt') ?? '').slice(0, 500), caption: trimInline(out) });
        } else walk(el, marks);
        continue;
      }
      if (tag === 'table') {
        const rows: Inline[][] = [];
        let headRow = false;
        const trs = Array.from(el.querySelectorAll('tr')).filter((tr) => tr.closest('table') === el);
        trs.slice(0, MAX_ROWS).forEach((tr, index) => {
          const cells = Array.from(tr.children).filter((c) => tagOf(c) === 'td' || tagOf(c) === 'th');
          if (index === 0) {
            const inHead = tr.parentElement !== null && tagOf(tr.parentElement) === 'thead';
            headRow = inHead || (cells.length > 0 && cells.every((c) => tagOf(c) === 'th'));
          }
          rows.push(
            cells.slice(0, MAX_COLS).map((cell) => {
              const out: InlineNode[] = [];
              for (const child of Array.from(cell.childNodes)) inlineOf(child, marks, out);
              return trimInline(out);
            }),
          );
        });
        const width = Math.max(1, ...rows.map((r) => r.length));
        for (const r of rows) while (r.length < width) r.push([]);
        if (rows.length === 0) continue;
        if (has('core/table')) push('core/table', { rows, headRow });
        else textOfLines(rows.map((r) => r.flatMap((cell, i): Inline => (i > 0 ? [{ type: 'text', text: ' ' }, ...cell] : cell))));
        continue;
      }
      // section, article, dl and the rest: their children, each block of text a paragraph.
      walk(el, marks);
      flush();
    }
  };

  walk(parsed.body, []);
  flush();
  return { blocks, images };
}

/** Plain text as inline content: line breaks become hard breaks. */
export function textToInline(text: string): Inline {
  const out: InlineNode[] = [];
  text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .forEach((lineText, i) => {
      if (i > 0) out.push({ type: 'hardBreak' });
      if (lineText !== '') pushText(out, lineText, []);
    });
  return out;
}

/** Plain text as paragraphs: blank lines separate paragraphs, single line breaks stay as hard breaks. */
export function textToParagraphs(text: string): Paragraph[] {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n[ \t]*\n+/)
    .map((chunk) => paragraphOf(textToInline(chunk.replace(/^\n+|\n+$/g, ''))));
}

/** A pasted value that is one URL and nothing else, or null. */
export function singleUrl(text: string): string | null {
  const trimmed = text.trim();
  if (trimmed === '' || /\s/.test(trimmed)) return null;
  const checked = checkUrl(trimmed);
  return checked !== null && (checked.kind === 'http' || checked.kind === 'mailto') ? checked.url : null;
}

/** The core/embed attributes for a URL pasted into an empty paragraph (YouTube, Vimeo, Spotify, SoundCloud). */
export function embedForUrl(url: string): Record<string, unknown> | null {
  const info = parseEmbedUrl(url);
  if (info === null || !PASTE_EMBEDS.has(info.provider)) return null;
  return { url, provider: info.provider, embedId: info.embedId, aspect: info.aspect };
}
