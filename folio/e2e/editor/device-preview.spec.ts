// The preview sizes of the top bar (PLAN 2.3, 4.10, 12.1): Tablet and Mobile narrow the canvas's `.fo-content` to
// 820 px and 390 px, and the container queries of blocks.css lay the blocks out as a tablet or a phone does. Desktop
// gives the canvas its full width back.
import { bid, column, columns, doc, paragraph } from '../helpers/content.js';
import { canvasBlock } from '../helpers/dnd.js';
import { expect, seedAndOpen, test, topButton } from '../helpers/editor.js';

// Wide enough for a desktop canvas over 820 px beside the inspector.
test.use({ viewport: { width: 1600, height: 900 } });

test('Tablet and Mobile set the canvas to 820 px and 390 px, and the columns stack on Mobile', async ({ page, seed }) => {
  const cols = columns('devcols', [column('devleft', [paragraph('devltext', 'Rye on the left.')]), column('devright', [paragraph('devrtext', 'Buns on the right.')])]);
  await seedAndOpen(page, seed, 'Preview sizes', doc(cols));
  const content = page.locator('[data-fo-canvas] .fo-content');
  const width = () => content.evaluate((el) => el.getBoundingClientRect().width);
  const left = canvasBlock(page, bid('devleft'));
  const right = canvasBlock(page, bid('devright'));
  const top = async (block: typeof left) => (await block.boundingBox())?.y ?? Number.NaN;

  const desktop = await width();
  expect(desktop).toBeGreaterThan(820);

  await topButton(page, 'editor.topbar.device_tablet').click();
  await expect(content).toHaveAttribute('data-device', 'tablet');
  await expect.poll(width).toBe(820);
  expect(await top(right)).toBe(await top(left));

  await topButton(page, 'editor.topbar.device_mobile').click();
  await expect(content).toHaveAttribute('data-device', 'mobile');
  await expect.poll(width).toBe(390);
  expect(await top(right)).toBeGreaterThan(await top(left));

  await topButton(page, 'editor.topbar.device_desktop').click();
  await expect.poll(width).toBe(desktop);
});
