// Typing in the editor (PLAN 12.4, 12.14 `typing`): Enter splits a paragraph, Backspace at the start merges it
// back, Ctrl+B and Ctrl+I add marks, Ctrl+K adds a link, the slash menu and the input rules turn an empty
// paragraph into another block, and HTML pasted from a word processor becomes blocks. Every result is checked in
// the saved document, not only on the canvas.
import { bid, doc, getPost, paragraph, plain, type Block, type InlineNode } from '../helpers/content.js';
import { canvasBlock } from '../helpers/dnd.js';
import { canvasOrder, editText, expectOrder, expect, KEY_DELAY, saveNow, seedAndOpen, test, typeText } from '../helpers/editor.js';
import { en } from '../helpers/i18n.js';

/** Presses a key `times` times with the typing delay (ProseMirror reads the selection between presses). */
async function press(page: import('@playwright/test').Page, key: string, times = 1): Promise<void> {
  for (let i = 0; i < times; i++) await page.keyboard.press(key, { delay: KEY_DELAY });
}

/**
 * Puts HTML and plain text on the browser's clipboard with a real Ctrl+C: a one-time copy listener writes them, the
 * way a word processor fills the clipboard. A ClipboardEvent made in a script can't stand in for the paste:
 * Firefox ignores its clipboardData and delivers an empty one.
 */
async function copyToClipboard(page: import('@playwright/test').Page, data: { html: string; text: string }): Promise<void> {
  await page.evaluate(({ html, text }) => {
    const write = (event: ClipboardEvent) => {
      event.clipboardData?.setData('text/html', html);
      event.clipboardData?.setData('text/plain', text);
      event.preventDefault();
    };
    document.addEventListener('copy', write, { capture: true, once: true });
  }, data);
  await page.keyboard.press('ControlOrMeta+c');
}

test('Enter splits a paragraph at the caret and Backspace at the start merges it back', async ({ page, seed, admin }) => {
  const post = await seedAndOpen(page, seed, 'Split and merge', doc(paragraph('words', 'BirchBrook'), paragraph('last', 'Last.')));

  await editText(page, bid('words'));
  await press(page, 'ArrowLeft', 'Brook'.length);
  await page.keyboard.press('Enter');

  const order = await canvasOrder(page);
  expect(order).toHaveLength(3);
  const fresh = order[1] as string;
  await expect(canvasBlock(page, bid('words'))).toHaveText('Birch');
  await expect(canvasBlock(page, fresh)).toHaveText('Brook');
  await expect(canvasBlock(page, fresh)).toBeFocused();

  await saveNow(page);
  const split = (await getPost(admin, post.id)).doc.blocks;
  expect(split.map((b) => plain(b.attrs['text']))).toEqual(['Birch', 'Brook', 'Last.']);

  // Back in the new paragraph with the caret at its start, Backspace joins it to the one before.
  await editText(page, fresh, 'start');
  await page.keyboard.press('Backspace');
  await expectOrder(page, [bid('words'), bid('last')]);
  await expect(canvasBlock(page, bid('words'))).toHaveText('BirchBrook');
  await typeText(page, '-');
  await expect(canvasBlock(page, bid('words'))).toHaveText('Birch-Brook');

  await saveNow(page);
  const merged = (await getPost(admin, post.id)).doc.blocks;
  expect(merged.map((b) => plain(b.attrs['text']))).toEqual(['Birch-Brook', 'Last.']);
});

test('Ctrl+B, Ctrl+I and Ctrl+K add bold, italic and a link to the selected words', async ({ page, seed, admin }) => {
  const post = await seedAndOpen(page, seed, 'Marks and a link', doc(paragraph('text', '')));

  await editText(page, bid('text'));
  await typeText(page, 'We bake ');
  await page.keyboard.press('ControlOrMeta+b');
  await typeText(page, 'sourdough');
  await page.keyboard.press('ControlOrMeta+b');
  await typeText(page, ' and ');
  await page.keyboard.press('ControlOrMeta+i');
  await typeText(page, 'rye');
  await page.keyboard.press('ControlOrMeta+i');
  await typeText(page, ' bread. Read the journal');

  await press(page, 'Shift+ArrowLeft', 'journal'.length);
  await page.keyboard.press('ControlOrMeta+k');
  const address = page.getByLabel(en('editor.link.url'), { exact: true });
  await expect(address).toBeVisible();
  await address.fill('/journal/');
  await page.getByRole('button', { name: en('editor.link.apply'), exact: true }).click();

  const block = canvasBlock(page, bid('text'));
  await expect(block.locator('strong')).toHaveText('sourdough');
  await expect(block.locator('em')).toHaveText('rye');
  await expect(block.locator('a[href="/journal/"]')).toHaveText('journal');

  await saveNow(page);
  const saved = (await getPost(admin, post.id)).doc.blocks[0] as Block;
  const nodes = saved.attrs['text'] as InlineNode[];
  const marked = (type: string) => nodes.filter((n) => n.marks?.some((m) => m.type === type)).map((n) => n.text);
  expect(plain(nodes)).toBe('We bake sourdough and rye bread. Read the journal');
  expect(marked('bold')).toEqual(['sourdough']);
  expect(marked('italic')).toEqual(['rye']);
  expect(marked('link')).toEqual(['journal']);
  expect(nodes.find((n) => n.text === 'journal')?.marks?.find((m) => m.type === 'link')?.attrs?.['href']).toBe('/journal/');
});

test('the slash menu and the "## " input rule turn an empty paragraph into a heading', async ({ page, seed, admin }) => {
  const post = await seedAndOpen(page, seed, 'Slash and input rules', doc(paragraph('first', 'First.'), paragraph('empty', ''), paragraph('rule', '')));

  await test.step('slash menu', async () => {
    await editText(page, bid('empty'));
    await typeText(page, '/head');
    const menu = page.getByRole('listbox', { name: en('editor.slash.label') });
    await expect(menu).toBeVisible();
    await expect(menu.getByRole('option').first()).toContainText(en('blocks.heading.title'));
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    await typeText(page, 'From the menu');
  });

  await test.step('input rule', async () => {
    await editText(page, bid('rule'));
    await typeText(page, '## ');
    await typeText(page, 'From the rule');
  });

  const headings = page.locator('[data-fo-canvas] h2');
  await expect(headings).toHaveText(['From the menu', 'From the rule']);
  await saveNow(page);
  const blocks = (await getPost(admin, post.id)).doc.blocks;
  expect(blocks.map((b) => b.type)).toEqual(['core/paragraph', 'core/heading', 'core/heading']);
  expect(blocks.slice(1).map((b) => plain(b.attrs['text']))).toEqual(['From the menu', 'From the rule']);
});

test('after the slash menu a media block has focus, and a Buttons block takes typing in its first label', async ({ page, seed, admin }) => {
  // These blocks show no text field until they have a file, so focus goes to the block itself, never the page body.
  const media = ['image', 'gallery', 'video', 'audio', 'file', 'embed'] as const;
  const post = await seedAndOpen(page, seed, 'Slash focus', doc(...media.map((name) => paragraph(`slash${name}`, '')), paragraph('slashbtns', '')));
  const menu = page.getByRole('listbox', { name: en('editor.slash.label') });

  for (const name of media) {
    await test.step(`/${name}`, async () => {
      await editText(page, bid(`slash${name}`));
      await typeText(page, `/${name}`);
      await expect(menu.getByRole('option').first()).toContainText(en(`blocks.${name}.title`));
      await page.keyboard.press('Enter');
      await expect(menu).toHaveCount(0);
      const focused = page.locator('[data-fo-canvas] [data-block-id]:focus');
      await expect(focused).toHaveAttribute('aria-label', en('editor.block.label', { block: en(`blocks.${name}.title`) }));
    });
  }

  await test.step('/buttons', async () => {
    await editText(page, bid('slashbtns'));
    await typeText(page, '/buttons');
    await expect(menu.getByRole('option').first()).toContainText(en('blocks.buttons.title'));
    await page.keyboard.press('Enter');
    await expect(menu).toHaveCount(0);
    await typeText(page, 'Order now');
  });

  await saveNow(page);
  const blocks = (await getPost(admin, post.id)).doc.blocks;
  expect(blocks.map((b) => b.type)).toEqual([...media.map((name) => `core/${name}`), 'core/buttons']);
  const buttons = blocks[blocks.length - 1] as Block;
  expect(plain((buttons.inner?.[0] as Block).attrs['label'])).toBe('Order now');
});

test('HTML pasted from a word processor becomes a heading, paragraphs and a list', async ({ page, seed, admin }) => {
  const post = await seedAndOpen(page, seed, 'Paste', doc(paragraph('target', '')));
  // What a word processor puts on the clipboard: office markup, styles, a comment and an h1 (which becomes h2).
  const html = [
    '<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><style>p.MsoNormal{margin:0}</style></head><body>',
    '<!--StartFragment--><h1 class="MsoTitle">Winter opening hours</h1>',
    '<p class="MsoNormal" style="mso-line-height-rule:exactly"><b>Weekdays</b> from seven.<o:p></o:p></p>',
    '<ul><li class="MsoListParagraph">Bread at eight</li><li class="MsoListParagraph">Soup at noon</li></ul>',
    '<p class="MsoNormal"><span style="font-family:Calibri">Closed on Mondays.</span></p><!--EndFragment--></body></html>',
  ].join('');

  await editText(page, bid('target'));
  await copyToClipboard(page, { html, text: 'Winter opening hours\nWeekdays from seven.\nBread at eight\nSoup at noon\nClosed on Mondays.' });
  await page.keyboard.press('ControlOrMeta+v');

  await expect(page.locator('[data-fo-canvas] h2')).toHaveText('Winter opening hours');
  await expect(page.locator('[data-fo-canvas] li')).toHaveText(['Bread at eight', 'Soup at noon']);
  await saveNow(page);
  const blocks = (await getPost(admin, post.id)).doc.blocks.filter((b) => !(b.type === 'core/paragraph' && plain(b.attrs['text']) === ''));
  expect(blocks.map((b) => b.type)).toEqual(['core/heading', 'core/paragraph', 'core/list', 'core/paragraph']);
  expect(plain(blocks[1]?.attrs['text'])).toBe('Weekdays from seven.');
  expect((blocks[1]?.attrs['text'] as InlineNode[]).find((n) => n.text === 'Weekdays')?.marks?.map((m) => m.type)).toEqual(['bold']);
  expect(JSON.stringify(blocks)).not.toMatch(/Mso|mso-|Calibri|StartFragment/);
});
