// The demo site's pages and posts (PLAN 16.3, 17.1): "Birch & Brook", a small bakery and café by a brook. Between
// them they use most core blocks, so the editor, the lists and every theme have real content to show. People are
// first names only; addresses are placeholders. The map shows the extra-blocks default point (docs/plugins.md),
// the video is Big Buck Bunny, an open film by the Blender Foundation (CC BY 3.0).
import type { Block, FolioDoc } from '@folio/shared/schema';
import { a, b, block, buttons, centered, columns, doc, h, i, list, p, quote, table, text } from './blocks.js';

/** The media the documents point to. */
export interface DemoMedia {
  hero: number;
  autumn: number;
  dusk: number;
  menuPdf: number;
  bell: number;
}

/** Internal links (4.6) to pages and posts saved earlier: `folio:post/<translation group>`. */
export interface DemoLinks {
  about: string;
  visit: string;
  journal: string;
  menuPost: string;
}

export const MAP_URL = 'https://www.openstreetmap.org/?mlat=59.3293&mlon=18.0686#map=16/59.3293/18.0686';
export const VIDEO_URL = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
export const CONTACT_EMAIL = 'hello@home.example.net';

export const postLink = (group: string): string => `folio:post/${group}`;

export function aboutDoc(m: DemoMedia, links: Pick<DemoLinks, 'visit'>): FolioDoc {
  return doc(
    p(
      'Birch & Brook is a bakery and café on the east bank of the brook. We bake ',
      b('every morning from six'),
      ', pour coffee until five and keep the back room warm for anyone who wants to sit a while. ',
      a('Here is how to find us', postLink(links.visit)),
      '.',
    ),
    block('core/image', {
      mediaId: m.hero,
      alt: 'White birch trunks on a green bank above a blue brook, under a pale morning sky',
      caption: text('The view from the back room in May.'),
      size: 'large',
      aspect: '3/2',
      rounded: true,
    }),
    h(2, 'How it started'),
    p(
      'Astrid ran a market stall for six years before she found the old boathouse. The oven came from a bakery that ',
      'closed down two towns away, and it still takes forty minutes to heat on a cold day.',
    ),
    p('Today four of us share the early shifts. ', i('Nobody'), ' is allowed to touch the starter except Elin.'),
    list('bulletList', [
      text('Flour from a mill two valleys over'),
      text('Milk and butter from the farm across the bridge'),
      text('Coffee roasted in small batches every Thursday'),
    ]),
    h(2, 'Opening hours'),
    table(
      [
        ['Day', 'Hours'],
        ['Tuesday to Friday', '07:00 to 17:00'],
        ['Saturday', '08:00 to 16:00'],
        ['Sunday', '09:00 to 14:00'],
        ['Monday', 'Closed'],
      ],
      text('Holiday hours are posted in the journal.'),
    ),
    block('core/html', {
      html: '<p class="fo-demo-note">All prices include <abbr title="value added tax">VAT</abbr>. We take cards and cash.</p>',
    }),
    block('core/spacer', { height: 'm' }),
  );
}

export function visitDoc(): FolioDoc {
  return doc(
    p('We are on the east bank, next to the footbridge. The door faces the water.'),
    block('core/embed', {
      url: MAP_URL,
      aspect: '4/3',
      title: 'Map of the streets around the café',
      caption: text('Map data from OpenStreetMap. It loads only when you ask for it.'),
    }),
    columns([2, 1], [
      [
        h(2, 'Getting here'),
        list('orderedList', [
          text('Take the river path from the station.'),
          text('Cross the footbridge.'),
          text('Look for the green door and the smell of bread.'),
        ]),
      ],
      [
        h(2, 'Write to us'),
        p('Cakes for a party or bread for a crowd: write a few days ahead.'),
        // No feed link yet: feeds arrive in phase 2 (PLAN 13.8), and /feed/ answers 404 until then.
        block('core/social-links', {
          links: [{ service: 'email', url: `mailto:${CONTACT_EMAIL}`, label: CONTACT_EMAIL }],
          style: 'icon-label',
        }),
      ],
    ]),
  );
}

/**
 * The posts page of the demo seed, whose view lists the posts and leaves this text out (8.2). Where the site keeps
 * its own posts page (`folio demo`), Journal is a plain page, and its post list shows the posts.
 */
export function journalDoc(): FolioDoc {
  return doc(
    p('News from the bakery: new bakes, holiday hours and the odd story from the early shift.'),
    h(2, 'Latest posts'),
    block('core/post-list', { count: 10, layout: 'list', show: { image: true, date: true, excerpt: true, author: true } }),
  );
}

/**
 * Home is saved with the full-width layout, which prints no page title, so the cover heading is the page's one h1
 * (templates.md 2.5, 3.2). The overlay of 60 keeps the white text over the pale birch trunks above 4.5:1 (WCAG
 * 1.4.3); at 45 the paragraph and the outline button were near 3.4:1.
 */
export function homeDoc(m: DemoMedia, links: DemoLinks): FolioDoc {
  const offer = (title: string, body: string): Block[] => [h(3, title), p(body)];
  return doc(
    block(
      'core/cover',
      { mediaId: m.hero, overlayOpacity: 60, minHeight: '75vh', contentPosition: 'center' },
      [
        centered(h(1, 'Bread, coffee and a seat by the water')),
        centered(p('We bake every morning from six and pour coffee until the light goes.')),
        buttons(
          [
            { label: 'See the autumn menu', href: postLink(links.menuPost) },
            { label: 'Find us', href: postLink(links.visit), variant: 'outline' },
          ],
          { justify: 'center' },
        ),
      ],
    ),
    block(
      'core/section',
      // No inline padding: the gutter blocks.css gives the blocks inside keeps them off the edge, so on a phone the
      // text lines up with the text above and below the band.
      { color: { background: 'surface' }, spacing: { padding: ['xl', '0', 'xl', '0'] } },
      [
        h(2, 'What we make'),
        columns([1, 1, 1], [
          offer('Sourdough', 'Rye and wheat loaves with a long, cold rise. Ready at eight, usually gone by two.'),
          offer('Cinnamon buns', 'Rolled by hand with cardamom in the dough. Warm from the oven on weekends.'),
          offer('Coffee', 'A light roast for filter and a darker one for the espresso machine.'),
        ]),
      ],
    ),
    quote([text('The rye loaf is the reason I walk this way to work.')], text('Jonas, who comes in every morning'), 'pull'),
    h(2, 'From the journal'),
    block('core/post-list', { count: 3, layout: 'grid', columns: 3 }),
    buttons([{ label: 'All journal posts', href: postLink(links.journal), variant: 'link' }]),
    block('core/divider', { style: 'dots' }),
    block('core/group', { layout: 'row', justify: 'space-between', align: 'center' }, [
      p(b('Open Tuesday to Sunday.'), ' Closed on Mondays.'),
      buttons([{ label: 'About us', href: postLink(links.about), variant: 'link' }]),
    ]),
    block('core/search', {}),
  );
}

export interface DemoPostSpec {
  key: 'sourdough' | 'film' | 'menu' | 'bell' | 'winter';
  title: string;
  excerpt: string;
  /** Which account writes it: a role of DEMO_ACCOUNTS. */
  author: 'administrator' | 'editor' | 'author' | 'contributor';
  status: 'published' | 'pending';
  daysAgo: number;
  sticky?: boolean;
  featured?: keyof Pick<DemoMedia, 'hero' | 'autumn' | 'dusk'>;
  doc(m: DemoMedia): FolioDoc;
}

export const POSTS: readonly DemoPostSpec[] = [
  {
    key: 'menu',
    title: 'The autumn menu',
    excerpt: 'Apple cake is back, the soup changes every week, and the menu is now a file you can download.',
    author: 'administrator',
    status: 'published',
    daysAgo: 16,
    featured: 'autumn',
    doc: (m) =>
      doc(
        p('The leaves on the bank have turned, so the menu has too. ', b('Apple cake'), ' is back from Thursday.'),
        block('core/gallery', {
          items: [
            { mediaId: m.autumn, alt: 'Birch trunks with yellow and orange leaves above a dark brook', caption: text('The bank in October') },
            { mediaId: m.hero, alt: 'White birch trunks on a green bank above a blue brook', caption: text('The same view in May') },
            { mediaId: m.dusk, alt: 'Pale birch trunks against a purple evening sky', caption: text('Closing time') },
          ],
          columns: 3,
          caption: text('The view from the back room through the year.'),
        }),
        h(2, 'This week'),
        table([
          ['Dish', 'Price'],
          ['Pumpkin soup with rye bread', '95'],
          ['Apple cake with cream', '55'],
          ['Cardamom bun', '35'],
        ]),
        block('core/file', { mediaId: m.menuPdf, label: text('The autumn menu (PDF)') }),
      ),
  },
  {
    key: 'sourdough',
    title: 'Sourdough on Saturdays',
    excerpt: 'From this week the big rye loaves come out on Saturdays too. Here is how the starter keeps up.',
    author: 'editor',
    status: 'published',
    daysAgo: 2,
    sticky: true,
    featured: 'hero',
    doc: () =>
      doc(
        p('From this week the big rye loaves come out on ', b('Saturdays'), ' as well as on weekdays. Come early.'),
        h(2, 'How the starter keeps up'),
        p('The starter is fed twice a day. These are the amounts for one feed:'),
        block('core/code', { code: 'starter   100 g\nrye flour 200 g\nwater     200 g\nrest      8 hours at 24 °C' }),
        list('orderedList', [
          text('Mix the starter, flour and water the evening before.'),
          text('Leave it covered overnight.'),
          text('Use half for the dough and feed the rest again.'),
        ]),
        p(i('Elin'), ' wrote this one. Ask her about the starter and you will be there a while.'),
      ),
  },
  {
    key: 'film',
    title: 'A short film for a slow morning',
    excerpt: 'On rainy mornings we play an open film in the back room. Here it is if you want to watch it at home.',
    author: 'author',
    status: 'published',
    daysAgo: 9,
    featured: 'dusk',
    doc: () =>
      doc(
        p('On rainy mornings we put a short film on the screen in the back room. This is the one people ask about.'),
        block('core/embed', {
          url: VIDEO_URL,
          title: 'Big Buck Bunny',
          caption: text('Big Buck Bunny, an open film by the Blender Foundation (CC BY 3.0).'),
        }),
        p('The video loads from YouTube only when you press the button, so nothing is sent there before that.'),
      ),
  },
  {
    key: 'bell',
    title: 'The bell over the door',
    excerpt: 'The old bell cracked in the frost. The new one is a little brighter.',
    author: 'author',
    status: 'published',
    daysAgo: 30,
    doc: (m) =>
      doc(
        p('The old bell over the door cracked in the frost last winter. The new one came from a boat yard down the river.'),
        block('core/audio', { mediaId: m.bell, caption: text('The new bell, recorded at opening time.') }),
        quote([text('It sounds like a small boat leaving.')], text('Nils')),
      ),
  },
  {
    key: 'winter',
    title: 'Notes for the winter menu',
    excerpt: 'Ideas for December, waiting for a second opinion.',
    author: 'contributor',
    status: 'pending',
    daysAgo: 1,
    doc: () =>
      doc(
        p('A few ideas for December. Please add yours before Friday.'),
        list('bulletList', [text('Saffron buns from the first Sunday of Advent'), text('A darker rye with molasses'), text('Hot chocolate on the terrace')]),
      ),
  },
];
