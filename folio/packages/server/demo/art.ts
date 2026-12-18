// Files the demo seed makes on the spot, so the repository ships no binary art and nothing with an unclear
// licence: three landscapes drawn as SVG and rasterized to JPEG by sharp (birch trunks by a brook, no people), the
// autumn menu as a one-page PDF, and the shop bell as a short WAV tone. Each comes out the same on every run.
import sharp from 'sharp';

export interface ArtSpec {
  /** The file name the upload keeps as its original name. */
  name: string;
  title: string;
  alt: string;
  seed: number;
  sky: [string, string];
  hill: string;
  water: [string, string];
  leaves: string[];
}

export const ART: readonly ArtSpec[] = [
  {
    name: 'birches-by-the-brook.jpg',
    title: 'Birches by the brook',
    alt: 'White birch trunks on a green bank above a blue brook, under a pale morning sky',
    seed: 7,
    sky: ['#cfe3ef', '#f6efe1'],
    hill: '#7d9a5b',
    water: ['#4f86a8', '#2f5f7f'],
    leaves: ['#a8c46a', '#d8c25a', '#8fb35b'],
  },
  {
    name: 'autumn-bank.jpg',
    title: 'The bank in autumn',
    alt: 'Birch trunks with yellow and orange leaves above a dark brook',
    seed: 23,
    sky: ['#f2d7b6', '#f7ecdc'],
    hill: '#9a7b45',
    water: ['#3e6478', '#27465a'],
    leaves: ['#e0a43a', '#c9682c', '#ecc95a'],
  },
  {
    name: 'brook-at-dusk.jpg',
    title: 'The brook at dusk',
    alt: 'Pale birch trunks against a purple evening sky, with the last light on the water',
    seed: 41,
    sky: ['#3a3f6b', '#e59a6b'],
    hill: '#3f4a3a',
    water: ['#8f6e7c', '#3b3552'],
    leaves: ['#55663f', '#6d7a45', '#4b5a37'],
  },
];

export const ART_WIDTH = 1600;
export const ART_HEIGHT = 1000;

/** A small linear congruential generator: the same seed draws the same picture. */
function random(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 0x1_0000_0000;
  };
}

const r1 = (n: number): string => n.toFixed(1);

/** The SVG of one landscape. */
export function artSvg(spec: ArtSpec): string {
  const rnd = random(spec.seed);
  const W = ART_WIDTH;
  const H = ART_HEIGHT;
  const parts: string[] = [];
  parts.push(
    `<defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${spec.sky[0]}"/>` +
      `<stop offset="1" stop-color="${spec.sky[1]}"/></linearGradient>` +
      `<linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${spec.water[0]}"/>` +
      `<stop offset="1" stop-color="${spec.water[1]}"/></linearGradient></defs>`,
  );
  parts.push(`<rect width="${W}" height="${H}" fill="url(#sky)"/>`);
  // Far bank: a soft ridge.
  let ridge = `M0 ${H * 0.55}`;
  for (let x = 0; x <= W; x += 100) ridge += ` L${x} ${r1(H * 0.5 + Math.sin(x / 180 + spec.seed) * 25 + rnd() * 15)}`;
  parts.push(`<path d="${ridge} L${W} ${H} L0 ${H} Z" fill="${spec.hill}" opacity="0.55"/>`);
  // Near bank.
  parts.push(`<path d="M0 ${H * 0.62} C ${W * 0.3} ${H * 0.58}, ${W * 0.6} ${H * 0.66}, ${W} ${H * 0.6} L${W} ${H} L0 ${H} Z" fill="${spec.hill}"/>`);
  // The brook, with a few lighter ripples.
  parts.push(`<path d="M0 ${H * 0.78} C ${W * 0.25} ${H * 0.72}, ${W * 0.55} ${H * 0.84}, ${W} ${H * 0.76} L${W} ${H} L0 ${H} Z" fill="url(#water)"/>`);
  for (let k = 0; k < 14; k++) {
    const x = rnd() * W;
    const y = H * 0.82 + rnd() * H * 0.15;
    const w = 40 + rnd() * 120;
    parts.push(`<rect x="${r1(x)}" y="${r1(y)}" width="${r1(w)}" height="3" rx="1.5" fill="#ffffff" opacity="0.35"/>`);
  }
  // Birch trunks, back to front, each with dark marks across the bark.
  const trunks = 9;
  for (let k = 0; k < trunks; k++) {
    const x = (k + 0.3 + rnd() * 0.4) * (W / trunks);
    const w = 16 + rnd() * 26;
    const base = H * (0.66 + rnd() * 0.08);
    parts.push(`<rect x="${r1(x)}" y="-20" width="${r1(w)}" height="${r1(base + 20)}" fill="#f4f1ea"/>`);
    for (let m = 0; m < 10; m++) {
      const my = rnd() * base;
      const mw = w * (0.3 + rnd() * 0.6);
      const mx = x + rnd() * (w - mw);
      parts.push(`<rect x="${r1(mx)}" y="${r1(my)}" width="${r1(mw)}" height="${r1(3 + rnd() * 5)}" fill="#2b2a28" opacity="0.8"/>`);
    }
  }
  // Leaves along the top.
  for (let k = 0; k < 90; k++) {
    const colour = spec.leaves[k % spec.leaves.length] ?? spec.hill;
    const cx = rnd() * W;
    const cy = rnd() * H * 0.28;
    parts.push(`<circle cx="${r1(cx)}" cy="${r1(cy)}" r="${r1(14 + rnd() * 34)}" fill="${colour}" opacity="0.75"/>`);
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${parts.join('')}</svg>`;
}

/** One landscape as a JPEG. */
export async function artJpeg(spec: ArtSpec): Promise<Buffer> {
  return sharp(Buffer.from(artSvg(spec))).jpeg({ quality: 84 }).toBuffer();
}

/** A string for a PDF text object: backslashes and parentheses escaped, ASCII only. */
function pdfString(s: string): string {
  return `(${s.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, (c) => `\\${c}`)})`;
}

/** A one-page A4 PDF with a title and lines of text in Helvetica. */
export function menuPdf(title: string, lines: readonly string[]): Buffer {
  const content = [
    'BT',
    `/F1 22 Tf 72 770 Td ${pdfString(title)} Tj`,
    '/F1 12 Tf 0 -36 Td 16 TL',
    ...lines.map((line) => `${pdfString(line)} Tj T*`),
    'ET',
  ].join('\n');
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    `<< /Length ${Buffer.byteLength(content, 'latin1')} >>\nstream\n${content}\nendstream`,
  ];
  let out = '%PDF-1.4\n';
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(Buffer.byteLength(out, 'latin1'));
    out += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) out += `${String(offset).padStart(10, '0')} 00000 n \n`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

/** A shop bell: a few decaying partials, 16-bit mono PCM at 22,050 Hz. */
export function bellWav(seconds = 1.4): Buffer {
  const rate = 22_050;
  const samples = Math.round(rate * seconds);
  const data = Buffer.alloc(samples * 2);
  const partials: Array<[number, number, number]> = [
    [1318.5, 0.5, 3.2],
    [2637, 0.22, 5],
    [3520, 0.12, 7],
    [987.8, 0.16, 2.4],
  ];
  for (let n = 0; n < samples; n++) {
    const t = n / rate;
    let v = 0;
    for (const [freq, amp, decay] of partials) v += amp * Math.exp(-decay * t) * Math.sin(2 * Math.PI * freq * t);
    const attack = Math.min(1, n / 60);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v * attack)) * 32_000), n * 2);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
