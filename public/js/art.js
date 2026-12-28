import { html } from '../vendor/preact.js';

export const COLORS = {
  tangerine: ['#ff6b2c', '#c9430c'], marigold: ['#ffc233', '#c98a00'], lime: ['#b5d92f', '#7d9b10'], mint: ['#4ecba0', '#1f8f68'],
  sky: ['#4fb3d9', '#1f7ca1'], violet: ['#9a7be0', '#6444b3'], pink: ['#ff7fae', '#cc3f74'], bone: ['#f3efe2', '#b5ab8c'],
};
export const STAMPS = ['rings', 'burst', 'swirl', 'chains', 'halves', 'bolt'];

const ray = (i, n, inner, outer) => {
  const at = (a, r) => `${50 + r * Math.cos(a)} ${50 + r * Math.sin(a)}`;
  const a = (i / n) * Math.PI * 2 - Math.PI / 2;
  return `M${at(a - Math.PI / n, inner)}L${at(a, outer)}L${at(a + Math.PI / n, inner)}Z`;
};

const stampArt = {
  rings: (c) => html`<g fill="none" stroke=${c} stroke-width="5"><circle cx="50" cy="50" r="28"/><circle cx="50" cy="50" r="17"/></g><circle cx="50" cy="50" r="6" fill=${c}/>`,
  burst: (c) => html`<path fill=${c} d=${Array.from({ length: 10 }, (_, i) => ray(i, 10, 13, 33)).join('')}/><circle cx="50" cy="50" r="13.5" fill=${c}/>`,
  swirl: (c) => html`<g fill="none" stroke=${c} stroke-width="7" stroke-linecap="round">${[0, 120, 240].map((a) => html`<path transform=${`rotate(${a} 50 50)`} d="M50 45C60 38 74 44 77 60"/>`)}</g><circle cx="50" cy="50" r="7" fill=${c}/>`,
  chains: (c) => html`<g fill="none" stroke=${c} stroke-width="4">${[34, 50, 66].map((x) => [32, 50, 68].map((y) => html`<ellipse cx=${x} cy=${y} rx="4.5" ry="8"/>`))}</g>`,
  halves: (c) => html`<path fill=${c} d="M22 66A33 33 0 0 1 66 22Z"/><path d="M78 34L34 78" stroke=${c} stroke-width="5"/>`,
  bolt: (c) => html`<path fill=${c} d="M57 18L30 55H47L41 82L70 43H52Z"/>`,
};

/** A player's disc. It stands in for a profile picture everywhere. */
export function Disc({ color, stamp, size = 36, label }) {
  const [base, dark] = COLORS[color] ?? COLORS.tangerine;
  return html`<svg class="disc" width=${size} height=${size} viewBox="0 0 100 100" role=${label ? 'img' : undefined} aria-label=${label} aria-hidden=${label ? undefined : 'true'}>
    <circle cx="50" cy="50" r="49" fill=${dark}/><circle cx="50" cy="50" r="46" fill=${base}/>
    <circle cx="50" cy="50" r="39" fill="none" stroke=${dark} stroke-width="1.5" opacity=".6"/>
    ${(stampArt[stamp] ?? stampArt.rings)(dark)}
    <path d="M17 37A36 36 0 0 1 42 14" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".55"/>
  </svg>`;
}

export const basketArt = html`
  <g>
    <path d="M50 12V112" stroke="#7d8a86" stroke-width="5" stroke-linecap="round"/>
    <g fill="none" stroke="#c5cfcb" stroke-width="2.6">
      <path d="M20 27C22 52 38 62 47 68M33 27C34 46 42 58 48 68M67 27C66 46 58 58 52 68M80 27C78 52 62 62 53 68M44 27L49 68M56 27L51 68"/>
    </g>
    <path d="M14 14H86V27H14Z" fill="#ffc233"/><path d="M14 23H86V27H14Z" fill="#d99a10"/>
    <path d="M16 72H84L77 92H23Z" fill="#aeb9b5"/><path d="M14 69H86V75H14Z" fill="#ffc233"/>
    <path d="M31 76L34 92M44 76L45 92M56 76L55 92M69 76L66 92" stroke="#7d8a86" stroke-width="2.5"/>
  </g>`;

export const Basket = ({ size = 40 }) =>
  html`<svg width=${size * 0.83} height=${size} viewBox="0 5 100 115" aria-hidden="true">${basketArt}</svg>`;

/** The three-stripe throw behind the page headings. */
export const Flight = () => html`<svg class="flight" viewBox="0 0 520 190" aria-hidden="true">
  <g fill="none" stroke-width="13">
    <path d="M-10 176C90 40 250 -10 425 50" stroke="#4fb3d9"/>
    <path d="M2 188C100 58 252 8 422 64" stroke="#ffc233"/>
    <path d="M16 200C112 76 256 26 419 78" stroke="#ff6b2c"/>
  </g>
  <g transform="translate(386 14) scale(1.4)">${basketArt}</g>
</svg>`;

const paths = {
  board: 'M4 20V11h5v9M9.5 20V4h5v16M15 20v-6h5v6M2 20h20',
  score: 'M6 3h12v18H6zM9 8h6M9 12h6M9 16h3',
  map: 'M3 6l6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15M15 6v15',
  comps: 'M6 21V3M6 4h12l-3 4 3 4H6',
  close: 'M5 5l14 14M19 5L5 19', left: 'M15 4l-8 8 8 8', right: 'M9 4l8 8-8 8', plus: 'M12 4v16M4 12h16', minus: 'M4 12h16',
  up: 'M5 15l7-7 7 7', down: 'M5 9l7 7 7-7',
};
export const Icon = ({ name, size = 24 }) => html`<svg width=${size} height=${size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d=${paths[name]}/></svg>`;
