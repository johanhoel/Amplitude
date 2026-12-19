// Shared fixtures of the edit module tests: library media, the editor context of a demo site, a canvas over the
// real core definitions and edit modules, and the RenderContext the parity test renders the site markup with.
import type { Media } from '@folio/shared/hooks';
import { BlockRegistry } from '@folio/shared/registry';
import { registerCoreBlocks } from '@folio/shared/blocks';
import type { MediaInfo, RenderContext } from '@folio/shared/render';
import type { Inline } from '@folio/shared/richtext';
import type { Block } from '@folio/shared/schema';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { coreEditModules } from '../../src/blocks';
import { siteRenderContext } from '../../src/blocks/site';
import { Canvas } from '../../src/editor/canvas/Canvas';
import { BlockPanelScope, useEditProps } from '../../src/editor/inspector/edit-props';
import { createEditor, EditorProvider, type Editor } from '../../src/editor/store';

// jsdom has no layout: ranges get empty rectangles, so ProseMirror's scrollIntoView and coordsAtPos run.
if (typeof Range.prototype.getClientRects !== 'function') {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect(0, 0, 0, 0);
}

export function text(s: string): Inline {
  return s === '' ? [] : [{ type: 'text', text: s }];
}

let seq = 0;
/** A block id of the required shape (`b_` and ten characters). */
export function id(name: string): string {
  seq += 1;
  return `b_${(String(seq).padStart(4, '0') + name.replace(/[^a-z0-9]/g, '') + 'xxxxxxxxxx').slice(0, 10)}`;
}

export function registry(): BlockRegistry {
  const r = new BlockRegistry();
  registerCoreBlocks(r);
  return r;
}

const REGISTRY = registry();

/** A block of `type` with its attributes parsed (defaults filled in), as the editor loads them. */
export function block(type: string, attrs: Record<string, unknown> = {}, inner?: Block[]): Block {
  const def = REGISTRY.get(type);
  if (def === undefined) throw new Error(`no definition for ${type}`);
  const parsed = def.attrs.parse(attrs) as Record<string, unknown>;
  const b: Block = { id: id(type.split('/')[1] ?? 'b'), type, attrs: parsed };
  if (def.container !== undefined) b.inner = inner ?? [];
  return b;
}

function media(over: Partial<Media> & Pick<Media, 'id' | 'kind' | 'mime' | 'url'>): Media {
  return {
    originalName: over.url.split('/').pop() ?? 'file',
    width: null,
    height: null,
    filesize: 2048,
    sizes: {},
    title: '',
    alt: '',
    caption: '',
    description: '',
    focal: { x: 0.5, y: 0.5 },
    edited: false,
    authorId: 1,
    attachedPostId: null,
    createdAt: 1_765_000_000_000,
    ...over,
  };
}

export const LAKE = media({
  id: 11,
  kind: 'image',
  mime: 'image/jpeg',
  url: '/uploads/2026/12/lake.jpg',
  width: 2400,
  height: 1600,
  title: 'Lake',
  alt: 'A lake at dawn',
  focal: { x: 0.3, y: 0.6 },
  sizes: {
    medium: { url: '/uploads/2026/12/lake-640.jpg', width: 640, height: 427 },
    large: { url: '/uploads/2026/12/lake-1024.jpg', width: 1024, height: 683 },
    xlarge: { url: '/uploads/2026/12/lake-1600.jpg', width: 1600, height: 1067 },
  },
});
export const HILLS = media({ id: 12, kind: 'image', mime: 'image/png', url: '/uploads/2026/12/hills.png', width: 1200, height: 800, alt: '' });
export const CLIP = media({ id: 21, kind: 'video', mime: 'video/mp4', url: '/uploads/2026/12/clip.mp4', width: 1280, height: 720 });
export const SONG = media({ id: 31, kind: 'audio', mime: 'audio/mpeg', url: '/uploads/2026/12/song.mp3' });
export const MANUAL = media({ id: 41, kind: 'document', mime: 'application/pdf', url: '/uploads/2026/12/router-manual.pdf' });
export const LOGO = media({ id: 51, kind: 'image', mime: 'image/png', url: '/uploads/2026/12/logo.png', width: 240, height: 80 });
export const ALL_MEDIA = [LAKE, HILLS, CLIP, SONG, MANUAL, LOGO];

/** The library item as the renderer's MediaInfo. */
export function mediaInfo(m: Media): MediaInfo {
  const sizes: MediaInfo['sizes'] = {};
  for (const [name, s] of Object.entries(m.sizes)) sizes[name] = { file: s.url.replace(/^\/uploads\//, ''), width: s.width, height: s.height, filesize: 1000 };
  return { id: m.id, url: m.url, mime: m.mime, width: m.width, height: m.height, alt: m.alt, focal: m.focal, sizes, variants: {} };
}

/** GET /api/v1/editor/context of a demo site with two public languages and a primary menu. */
export const EDITOR_CONTEXT: Record<string, unknown> = {
  site: { title: 'Demo Home', tagline: 'Notes from a small home network', logo: mediaInfo(LOGO), icon: null, homeUrl: '/' },
  menus: {
    primary: [
      { label: 'Home', url: '/', target: '', rel: '', classes: '', children: [] },
      { label: 'Contact', url: '/contact/', target: '', rel: '', classes: '', children: [] },
    ],
  },
  languages: [
    { code: 'en', locale: 'en-GB', name: 'English', urlPrefix: '', public: true, position: 0, isDefault: true },
    { code: 'sv', locale: 'sv-SE', name: 'Svenska', urlPrefix: 'sv', public: true, position: 1, isDefault: false },
  ],
  socialDefaults: [],
};

/** The RenderContext the parity test renders the site's markup with: the same site data as the editor's. */
export function renderContext(): RenderContext {
  const ctx = siteRenderContext({ registry: REGISTRY, lang: 'en', context: EDITOR_CONTEXT, tokens: {}, t: (key) => key });
  const infos = new Map(ALL_MEDIA.map((m) => [m.id, mediaInfo(m)]));
  return { ...ctx, media: (mediaId) => infos.get(mediaId) };
}

export interface BlocksHarness {
  editor: Editor;
  view: ReturnType<typeof render>;
  el(blockId: string): HTMLElement;
}

/** The canvas over the core definitions and the core edit modules of src/blocks. */
export function renderBlocks(blocks: Block[], opts: { can?: (cap: string) => boolean; context?: Record<string, unknown> | null } = {}): BlocksHarness {
  const editor = createEditor({
    load: { doc: { v: 1, blocks }, postId: 7, postType: 'page', lang: 'en' },
    can: opts.can ?? (() => true),
    env: { styles: [], context: opts.context === undefined ? EDITOR_CONTEXT : opts.context },
  });
  // The admin app has a query client; the media library dialog a block opens asks it for the list.
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <EditorProvider editor={editor}>
        <Canvas />
        <div data-testid="toolbars">
          {blocks.map((b) => (
            <ToolbarHost key={b.id} id={b.id} editor={editor} />
          ))}
        </div>
      </EditorProvider>
    </QueryClientProvider>,
  );
  return {
    editor,
    view,
    el: (blockId) => {
      const found = view.container.querySelector<HTMLElement>(`[data-block-id="${blockId}"]`);
      if (found === null) throw new Error(`no block ${blockId} on the canvas`);
      return found;
    },
  };
}

/** A block's module Toolbar outside the canvas, as BlockToolbar renders it for the selected block. */
function ToolbarHost({ id: blockId, editor }: { id: string; editor: Editor }) {
  const props = useEditProps(blockId);
  if (props === null) return null;
  const Toolbar = editor.modules[props.block.type]?.Toolbar;
  if (Toolbar === undefined) return null;
  return (
    <div data-testid={`toolbar-${blockId}`}>
      <BlockPanelScope id={blockId}>
        <Toolbar {...props} />
      </BlockPanelScope>
    </div>
  );
}

export { coreEditModules };
