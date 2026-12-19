// Media blocks (PLAN 4.5, 12.4, 12.8, 14.9): the upload and library placeholder, images from the media cache, the
// gallery's item tools and alt text badges, and embeds that load nothing from the provider until asked.
import type { Block } from '@folio/shared/schema';
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addItems, moveItem } from '../../src/blocks/gallery';
import { clearMediaCache, primeMedia } from '../../src/blocks/media';
import type { EditPost } from '../../src/editor/document/post';
import { createPostEditor } from '../../src/editor/EditorScreen';
import { demoPost } from '../screens/fixtures';
import { ALL_MEDIA, HILLS, LAKE, MANUAL, block, renderBlocks, text } from './fixtures';

const fetchMock = vi.fn<typeof fetch>();

function editPost(over: Partial<EditPost> = {}): EditPost {
  return {
    ...demoPost(),
    excerpt: '',
    doc: { v: 1, blocks: [] },
    layout: '',
    commentStatus: 'closed',
    meta: {},
    translatedFrom: null,
    outdated: false,
    createdAt: Date.UTC(2026, 11, 1),
    autosave: null,
    lock: null,
    ...over,
  };
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response('', { status: 204 }));
  vi.stubGlobal('fetch', fetchMock);
  clearMediaCache();
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('core/image', () => {
  it('shows the upload and library placeholder until it has an image, in its own figure', () => {
    const image = block('core/image', {});
    const h = renderBlocks([image]);
    const root = h.el(image.id);
    expect(root.tagName).toBe('FIGURE');
    expect(root.classList.contains('fo-image')).toBe(true);
    expect(root.getAttribute('data-fo-media-placeholder')).toBe(image.id);
    expect(within(root).getByRole('button', { name: 'Upload' }).getAttribute('aria-describedby')).toBeTruthy();
    expect(within(root).getByRole('button', { name: 'Media library' })).toBeTruthy();
  });

  it('uploads a file into the block and shows it', async () => {
    fetchMock.mockImplementation(async (input, init) => {
      if (String(input).endsWith('/api/v1/media') && init?.method === 'POST') return jsonResponse(LAKE, 201);
      return new Response('', { status: 204 });
    });
    const image = block('core/image', {});
    const h = renderBlocks([image]);
    const input = h.el(image.id).querySelector<HTMLInputElement>('input[type="file"]');
    expect(input?.getAttribute('accept')).toBe('image/*');
    const file = new File(['x'], 'lake.jpg', { type: 'image/jpeg' });
    act(() => {
      fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });
    });
    await waitFor(() => expect(h.editor.doc.getState().byId[image.id]?.attrs['mediaId']).toBe(LAKE.id));
    // The library's alt text fills the block's empty one.
    expect(h.editor.doc.getState().byId[image.id]?.attrs['alt']).toBe('A lake at dawn');
    const img = h.el(image.id).querySelector('img');
    expect(img?.getAttribute('src')).toBe('/uploads/2026/12/lake-1024.jpg');
    const upload = fetchMock.mock.calls.find(([url, init]) => String(url).endsWith('/api/v1/media') && init?.method === 'POST');
    expect((upload?.[1]?.body as FormData).get('attachTo')).toBe('7');
  });

  it('loads its media by id in one request, and the block alt text wins over the library one', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://192.168.1.10');
      if (url.pathname === '/api/v1/media') return jsonResponse({ items: [LAKE, HILLS], total: 2 });
      return new Response('', { status: 204 });
    });
    const a = block('core/image', { mediaId: LAKE.id, alt: 'Our lake' });
    const b = block('core/image', { mediaId: HILLS.id, decorative: true });
    const h = renderBlocks([a, b]);
    expect(within(h.el(a.id)).getByText('Loading media')).toBeTruthy();
    await waitFor(() => expect(h.el(a.id).querySelector('img')).not.toBeNull());
    expect(h.el(a.id).querySelector('img')?.getAttribute('alt')).toBe('Our lake');
    expect(h.el(b.id).querySelector('img')?.getAttribute('alt')).toBe('');
    const mediaCalls = fetchMock.mock.calls.filter(([input]) => new URL(String(input), 'http://192.168.1.10').pathname === '/api/v1/media');
    expect(mediaCalls).toHaveLength(1);
  });

  it('says so when its media is gone from the library', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ items: [], total: 0 }));
    const image = block('core/image', { mediaId: 404 });
    const h = renderBlocks([image]);
    await waitFor(() => expect(within(h.el(image.id)).getByRole('status').textContent).toBe('This media item is no longer in the media library.'));
  });

  it('loads its media again in the next editor, so an item trashed in between shows as gone', async () => {
    let library = [LAKE];
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/v1/media') return jsonResponse({ items: library, total: library.length });
      return new Response('', { status: 204 });
    });
    const image = block('core/image', { mediaId: LAKE.id });
    const first = renderBlocks([image]);
    await waitFor(() => expect(first.el(image.id).querySelector('img')).not.toBeNull());
    cleanup();

    // The item goes to the trash on the Media screen; then an editor opens again in the same session.
    library = [];
    createPostEditor({ post: editPost({ doc: { v: 1, blocks: [image] } }), postTypes: null, theme: null, context: null }, null);
    const second = renderBlocks([image]);
    await waitFor(() => expect(within(second.el(image.id)).getByRole('status').textContent).toBe('This media item is no longer in the media library.'));
    expect(second.el(image.id).querySelector('img')).toBeNull();
  });
});

// Images come from the library only (4.5). A block saved with an outside address before that rule renders nothing
// on the site and its save is refused, so the canvas asks for a library image instead.
describe('core/image saved with an outside address', () => {
  const OUTSIDE = 'https://images.example.com/old-photo.jpg';

  it('shows a notice with Replace and Remove, not the upload placeholder, and loads nothing from the address', () => {
    const image = block('core/image', { externalUrl: OUTSIDE, alt: 'The old shop front' });
    const h = renderBlocks([image]);
    const root = h.el(image.id);
    expect(root.tagName).toBe('FIGURE');
    expect(root.hasAttribute('data-fo-media-placeholder')).toBe(false);
    expect(root.querySelector('img')).toBeNull();
    expect(root.innerHTML).not.toContain('images.example.com');
    const notice = root.querySelector('[data-fo-outside-image]');
    expect(notice?.textContent).toContain('This image is from another site. Choose one from the media library.');
    const replace = within(root).getByRole('button', { name: 'Replace image' });
    const remove = within(root).getByRole('button', { name: 'Remove image' });
    // Both buttons are described by the notice text, so a screen reader hears why they are there.
    for (const button of [replace, remove]) {
      expect(document.getElementById(button.getAttribute('aria-describedby') ?? '')?.textContent).toBe(
        'This image is from another site. Choose one from the media library.',
      );
    }
  });

  it('Replace takes an image from the media library and clears the outside address', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://192.168.1.10');
      if (url.pathname === '/api/v1/media') return jsonResponse({ items: [LAKE, HILLS], total: 2, page: 1, perPage: 24 });
      return new Response('', { status: 204 });
    });
    const image = block('core/image', { externalUrl: OUTSIDE });
    const h = renderBlocks([image]);
    fireEvent.click(within(h.el(image.id)).getByRole('button', { name: 'Replace image' }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(await within(dialog).findByRole('radio', { name: /Lake/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Select' }));
    const attrs = h.editor.doc.getState().byId[image.id]?.attrs;
    expect(attrs?.['mediaId']).toBe(LAKE.id);
    expect(attrs?.['externalUrl']).toBe('');
    expect(attrs?.['alt']).toBe('A lake at dawn');
    await waitFor(() => expect(h.el(image.id).querySelector('img')?.getAttribute('src')).toBe('/uploads/2026/12/lake-1024.jpg'));
    expect(h.el(image.id).querySelector('[data-fo-outside-image]')).toBeNull();
  });

  it('Remove takes the block out of the document', () => {
    const before = block('core/paragraph', { text: text('Above the old photo.') });
    const image = block('core/image', { externalUrl: OUTSIDE });
    const h = renderBlocks([before, image]);
    fireEvent.click(within(h.el(image.id)).getByRole('button', { name: 'Remove image' }));
    expect(h.editor.doc.getState().byId[image.id]).toBeUndefined();
    expect(h.editor.doc.getState().children['root']).toEqual([before.id]);
    expect(h.editor.ui.getState().selection).toMatchObject({ kind: 'blocks', ids: [before.id] });
  });
});

describe('core/gallery', () => {
  function gallery(): Block {
    return block('core/gallery', {
      items: [
        { mediaId: LAKE.id, alt: 'Lake', caption: [] },
        { mediaId: HILLS.id, alt: '', caption: text('Hills') },
      ],
    });
  }

  it('adds and moves items as pure functions', () => {
    const items = gallery().attrs['items'] as { mediaId: number; alt: string; caption: [] }[];
    expect(moveItem(items, 0, 1).map((i) => i.mediaId)).toEqual([HILLS.id, LAKE.id]);
    expect(moveItem(items, 0, -1).map((i) => i.mediaId)).toEqual([LAKE.id, HILLS.id]);
    expect(addItems(items, [{ id: 99, alt: 'New' }]).at(-1)).toEqual({ mediaId: 99, alt: 'New', caption: [] });
  });

  it('shows move, remove and alt text controls on each image while selected', () => {
    primeMedia(ALL_MEDIA);
    const g = gallery();
    const h = renderBlocks([g]);
    expect(within(h.el(g.id)).queryByRole('button', { name: 'Remove image 1' })).toBeNull();
    act(() => {
      h.editor.ui.getState().selectBlocks([g.id]);
    });
    const root = h.el(g.id);
    expect(root.querySelectorAll('li.fo-gallery-item img')).toHaveLength(2);
    expect(within(root).getByRole('button', { name: 'Move image 1 earlier' }).hasAttribute('disabled')).toBe(true);

    act(() => {
      fireEvent.click(within(root).getByRole('button', { name: 'Move image 1 later' }));
    });
    expect((h.editor.doc.getState().byId[g.id]?.attrs['items'] as { mediaId: number }[]).map((i) => i.mediaId)).toEqual([HILLS.id, LAKE.id]);

    // The image without alt text is now first; its badge opens its alt field in the inspector.
    act(() => {
      fireEvent.click(within(root).getByRole('button', { name: 'Image 1 has no alt text' }));
    });
    expect(h.editor.ui.getState().inspectorTab).toBe('block');

    act(() => {
      fireEvent.click(within(root).getByRole('button', { name: 'Remove image 2' }));
    });
    expect(h.editor.doc.getState().byId[g.id]?.attrs['items']).toHaveLength(1);
  });
});

describe('core/file', () => {
  it('shows the file name while the link text is empty, and a download button that goes nowhere', () => {
    primeMedia(ALL_MEDIA);
    const file = block('core/file', { mediaId: MANUAL.id });
    const h = renderBlocks([file]);
    const root = h.el(file.id);
    expect(root.querySelector('.fo-file-link')?.textContent).toBe('router-manual.pdf');
    const button = root.querySelector('.fo-file-button');
    expect(button?.textContent).toBe('Download');
    expect(button?.hasAttribute('href')).toBe(false);
  });
});

describe('core/embed', () => {
  it('shows the click-to-load notice and loads the frame only when asked', () => {
    const embed = block('core/embed', { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', provider: 'youtube', embedId: 'aqz-KE-bpKQ' });
    const h = renderBlocks([embed]);
    const root = h.el(embed.id);
    expect(root.classList.contains('fo-embed--youtube')).toBe(true);
    expect(within(root).getByText('Content from YouTube. Loading it sends data to YouTube.')).toBeTruthy();
    expect(root.querySelector('iframe')).toBeNull();
    act(() => {
      fireEvent.click(within(root).getByRole('button', { name: 'Load video' }));
    });
    const frame = root.querySelector('iframe');
    expect(frame?.getAttribute('src')).toMatch(/^https:\/\/www\.youtube-nocookie\.com\/embed\/aqz-KE-bpKQ/);
    expect(frame?.getAttribute('title')).toBe('Content from YouTube');
  });

  it('keeps its aspect class while the selected block shows an empty caption, so the box does not move', () => {
    const embed = block('core/embed', { url: 'https://www.youtube.com/watch?v=aqz-KE-bpKQ', provider: 'youtube', embedId: 'aqz-KE-bpKQ', aspect: '4/3' });
    const h = renderBlocks([embed]);
    expect(h.el(embed.id).classList.contains('fo-aspect-4-3')).toBe(false);
    expect(h.el(embed.id).querySelector('figcaption')).toBeNull();
    act(() => {
      h.editor.ui.getState().selectBlocks([embed.id]);
    });
    const root = h.el(embed.id);
    expect(root.querySelector('figcaption')).not.toBeNull();
    expect(root.classList.contains('fo-aspect-4-3')).toBe(true);
  });

  it('resolves a pasted address from the placeholder', async () => {
    fetchMock.mockImplementation(async (input) => {
      const url = new URL(String(input), 'http://192.168.1.10');
      if (url.pathname === '/api/v1/embed/resolve') {
        return jsonResponse({ provider: 'vimeo', embedId: '76979871', src: 'https://player.vimeo.com/video/76979871', aspect: '16/9' });
      }
      return new Response('', { status: 204 });
    });
    const embed = block('core/embed', {});
    const h = renderBlocks([embed]);
    const root = h.el(embed.id);
    fireEvent.change(within(root).getByRole('textbox', { name: 'Address' }), { target: { value: 'https://vimeo.com/76979871' } });
    act(() => {
      fireEvent.click(within(root).getByRole('button', { name: 'Embed' }));
    });
    await waitFor(() => expect(h.editor.doc.getState().byId[embed.id]?.attrs['provider']).toBe('vimeo'));
    expect(h.editor.doc.getState().byId[embed.id]?.attrs).toMatchObject({ url: 'https://vimeo.com/76979871', embedId: '76979871' });
    await waitFor(() => expect(within(h.el(embed.id)).getByRole('button', { name: 'Load video' })).toBeTruthy());
  });

  it('says which services are supported when the address is not from one', async () => {
    fetchMock.mockImplementation(async () => jsonResponse({ error: { code: 'embed_provider_not_allowed', message: 'no', status: 422 } }, 422));
    const embed = block('core/embed', {});
    const h = renderBlocks([embed]);
    const root = h.el(embed.id);
    fireEvent.change(within(root).getByRole('textbox', { name: 'Address' }), { target: { value: 'https://example.com/video' } });
    act(() => {
      fireEvent.click(within(root).getByRole('button', { name: 'Embed' }));
    });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain('YouTube');
    expect(within(root).getByRole('textbox', { name: 'Address' }).getAttribute('aria-invalid')).toBe('true');
  });
});
