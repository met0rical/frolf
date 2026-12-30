import { html, useEffect, useMemo, useRef, useState } from '../vendor/preact.js';
import { Disc, basketArt } from './art.js';

// A hole's bend is a point the flight line passes through, which is easier to
// drag than a curve's control point.
const control = ({ tee, bend, basket }) => [0, 1].map((i) => 2 * bend[i] - (tee[i] + basket[i]) / 2);
export const flightPath = (hole) => `M${hole.tee}Q${control(hole)} ${hole.basket}`;

/** Repeatable randomness, so scenery keeps its shape between visits. */
function seeded(seed) {
  let a = Math.floor(seed) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function Trees({ size, seed }) {
  const trees = useMemo(() => {
    const random = seeded(seed);
    const count = Math.max(4, Math.round((size * size) / 330));
    return Array.from({ length: count }, () => {
      const angle = random() * Math.PI * 2;
      const away = Math.sqrt(random()) * size * 0.85;
      return { x: Math.cos(angle) * away, y: Math.sin(angle) * away, r: 11 + random() * 9, tone: Math.floor(random() * 3) };
    }).sort((a, b) => a.y - b.y);
  }, [size, seed]);
  return html`${trees.map((t) => html`<ellipse cx=${t.x + 4} cy=${t.y + 6} rx=${t.r} ry=${t.r * 0.9} fill="#1f4a2f" opacity=".28"/>`)}
    ${trees.map((t) => html`<circle cx=${t.x} cy=${t.y} r=${t.r} fill=${['#2e6b43', '#397d4c', '#245a3a'][t.tone]}/><circle cx=${t.x - t.r * 0.28} cy=${t.y - t.r * 0.3} r=${t.r * 0.5} fill="#5c9f5b" opacity=".55"/>`)}`;
}

function Water({ size, seed }) {
  const shape = useMemo(() => {
    const random = seeded(seed);
    const points = Array.from({ length: 9 }, (_, i) => {
      const angle = (i / 9) * Math.PI * 2;
      const r = size * (0.78 + random() * 0.3);
      return [Math.cos(angle) * r * 1.1, Math.sin(angle) * r * 0.85];
    });
    const middle = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
    return `M${middle(points[8], points[0])}` + points.map((p, i) => `Q${p} ${middle(p, points[(i + 1) % 9])}`).join('') + 'Z';
  }, [size, seed]);
  return html`<path d=${shape} fill="#8fd0e6" stroke="#d9e8b4" stroke-width="9"/>
    <path d=${shape} fill="#4fb3d9" transform="scale(.86)"/>
    <g fill="none" stroke="#c9ecf7" stroke-width="3" stroke-linecap="round">
      <path d=${`M${-size * 0.4} ${-size * 0.2}q${size * 0.1} -7 ${size * 0.2} 0t${size * 0.2} 0`}/>
      <path d=${`M${-size * 0.05} ${size * 0.22}q${size * 0.1} -7 ${size * 0.2} 0t${size * 0.2} 0`}/>
    </g>`;
}

const Clubhouse = ({ size: s }) => html`<rect x=${-s * 0.85} y=${-s * 0.5 + 6} width=${s * 1.8} height=${s * 1.1} rx="4" fill="#1f4a2f" opacity=".3"/>
  <rect x=${-s * 0.9} y=${-s * 0.55} width=${s * 1.8} height=${s * 1.1} rx="4" fill="#ff6b2c"/>
  <path d=${`M${-s * 0.9} 0H${s * 0.9}V${s * 0.51}a4 4 0 0 1 -4 4H${-s * 0.9 + 4}a4 4 0 0 1 -4 -4Z`} fill="#d95218"/>
  <path d=${`M${-s * 0.9} 0H${s * 0.9}`} stroke="#ffc233" stroke-width="5"/>`;
const Parking = ({ size: s }) => html`<rect x=${-s} y=${-s * 0.7} width=${s * 2} height=${s * 1.4} rx="8" fill="#6d7a76"/>
  <text y=${s * 0.35} text-anchor="middle" font-size=${s} font-weight="700" fill="#fff">P</text>`;

const SCENERY = { trees: Trees, water: Water, clubhouse: Clubhouse, parking: Parking };
const byDepth = ['water', 'parking', 'clubhouse', 'trees'];

function boxFor(hole, height) {
  const [cx, cy] = control(hole);
  const xs = [hole.tee[0], hole.basket[0], (hole.tee[0] + hole.basket[0] + 2 * cx) / 4];
  const ys = [hole.tee[1], hole.basket[1], (hole.tee[1] + hole.basket[1] + 2 * cy) / 4];
  const size = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) + 250;
  const w = Math.min(size, 1000, height);
  const clamp = (v, max) => Math.max(0, Math.min(v, max));
  return [
    clamp((Math.max(...xs) + Math.min(...xs)) / 2 - w / 2, 1000 - w),
    clamp((Math.max(...ys) + Math.min(...ys)) / 2 - w / 2, height - w), w, w,
  ];
}

/** Glides the view to a new area, or jumps if the player prefers less motion. */
function useGlide(target) {
  const [box, setBox] = useState(target);
  const now = useRef(target);
  useEffect(() => {
    const from = now.current;
    if (from.join() === target.join()) return undefined;
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const began = performance.now();
    let frame;
    const step = (time) => {
      const t = still ? 1 : Math.min(1, Math.max(0, time - began) / 450);
      const eased = 1 - (1 - t) ** 3;
      now.current = target.map((v, i) => from[i] + (v - from[i]) * eased);
      setBox(now.current);
      if (t < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [target.join()]);
  return box;
}

/**
 * The course, drawn from its data.
 *   focus     hole id to zoom to
 *   selected  hole id to highlight
 *   track     points to join up, showing where someone's throws landed
 *   history   past throws: { key, points, colour, dashed, mine }
 *   wind      { dx, dy } unit vector the wind is blowing, in map space
 *   players   Map of hole id to the players there
 *   edit      { feature, move(target, point), pickFeature(index) } turns on dragging
 */
export function CourseMap({ tournamentId, map, holes, focus, selected, onSelect, players, track = [], history = [], wind, edit, label = 'Course map' }) {
  const svg = useRef();
  const drag = useRef(null);
  const { height, image } = map;
  const focused = holes.find((h) => h.id === focus);
  const box = useGlide(focused ? boxFor(focused, height) : [0, 0, 1000, height]);

  const pointAt = (event) => {
    const p = new DOMPoint(event.clientX, event.clientY).matrixTransform(svg.current.getScreenCTM().inverse());
    return [Math.round(Math.max(0, Math.min(1000, p.x))), Math.round(Math.max(0, Math.min(height, p.y)))];
  };
  const grab = (target, position) => !edit ? {} : {
    class: 'grab',
    tabIndex: 0,
    role: 'button',
    'aria-label': `Move ${target.part ?? 'scenery'}. Use the arrow keys or drag.`,
    onPointerDown: (event) => {
      event.preventDefault();
      event.stopPropagation();
      const [x, y] = pointAt(event);
      drag.current = { target, dx: position[0] - x, dy: position[1] - y };
      svg.current.setPointerCapture(event.pointerId);
      if (target.feature !== undefined) edit.pickFeature(target.feature);
    },
    onKeyDown: (event) => {
      const by = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
      if (!by) return;
      event.preventDefault();
      edit.move(target, [Math.max(0, Math.min(1000, position[0] + by[0])), Math.max(0, Math.min(height, position[1] + by[1]))]);
    },
  };
  const onPointerMove = (event) => {
    if (!drag.current) return;
    const { target, dx, dy } = drag.current;
    const [x, y] = pointAt(event);
    edit.move(target, [Math.max(0, Math.min(1000, x + dx)), Math.max(0, Math.min(height, y + dy))]);
  };
  const drop = () => { drag.current = null; };

  const features = map.features.map((f, index) => ({ ...f, index }))
    .sort((a, b) => byDepth.indexOf(a.kind) - byDepth.indexOf(b.kind));
  const chosen = holes.find((h) => h.id === selected);

  return html`<svg ref=${svg} class=${`course ${edit ? 'editing' : ''}`} viewBox=${box.join(' ')} role="group" aria-label=${label}
      onPointerMove=${edit && onPointerMove} onPointerUp=${edit && drop} onPointerCancel=${edit && drop}>
    ${image
      ? html`<image href=${`/api/tournaments/${tournamentId}/image?v=${image.version}`} width="1000" height=${height} preserveAspectRatio="none"/>`
      : html`<rect width="1000" height=${height} fill="#8fbf6a"/>
        <g fill="none" stroke="#83b45f" stroke-width="26">
          ${Array.from({ length: Math.ceil(height / 90) + 3 }, (_, i) => html`<path d=${`M-20 ${i * 90 - 60}C250 ${i * 90 - 150} 420 ${i * 90 + 90} 700 ${i * 90 - 20}S960 ${i * 90 - 90} 1040 ${i * 90 - 60}`}/>`)}
        </g>`}
    ${holes.map((h) => html`<path key=${`f${h.id}`} d=${flightPath(h)} fill="none" stroke=${image ? '#ffffff' : '#b9dc8b'} opacity=${image ? 0.28 : 1} stroke-width="58" stroke-linecap="round"/>`)}
    ${features.map((f) => html`<g key=${`s${f.index}`} transform=${`translate(${f.x} ${f.y})`} ...${grab({ feature: f.index }, [f.x, f.y])}>
      <${SCENERY[f.kind]} size=${f.size} seed=${f.index * 97 + 13}/>
      ${edit?.feature === f.index && html`<circle r=${f.size + 8} fill="none" stroke="#fff" stroke-width="4" stroke-dasharray="12 9"/>`}
    </g>`)}
    ${holes.map((h) => {
      const active = h.id === selected;
      return html`<path key=${`l${h.id}`} d=${flightPath(h)} fill="none" stroke=${active ? '#ff6b2c' : '#fff'} stroke-width=${active ? 8 : 5} stroke-dasharray="4 15" stroke-linecap="round"/>`;
    })}
    ${history.map((shot) => shot.points.length > 1 && html`<polyline key=${shot.key} points=${shot.points.map((p) => p.join()).join(' ')} fill="none"
      stroke=${shot.colour} stroke-width=${shot.mine ? 5 : 4} stroke-linejoin="round" stroke-linecap="round"
      stroke-dasharray=${shot.dashed ? '10 8' : undefined} opacity=${shot.mine ? 0.95 : 0.8}/>`)}
    ${history.map((shot) => shot.points.length > 1 && html`<circle key=${`${shot.key}-end`} cx=${shot.points.at(-1)[0]} cy=${shot.points.at(-1)[1]} r=${shot.mine ? 9 : 7}
      fill=${shot.colour} stroke="#fff" stroke-width="2"/>`)}
    ${track.length > 0 && html`<polyline points=${track.map((p) => p.join()).join(' ')} fill="none" stroke="#10362b" stroke-width="5" stroke-linejoin="round"/>`}
    ${holes.map((h, i) => {
      const active = h.id === selected;
      const angle = (Math.atan2(control(h)[1] - h.tee[1], control(h)[0] - h.tee[0]) * 180) / Math.PI;
      const pick = onSelect ? {
        onClick: () => onSelect(h.id), role: 'button', tabIndex: 0, class: 'pick', 'aria-label': `Hole ${i + 1}, par ${h.par}`,
        onKeyDown: (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onSelect(h.id); } },
      } : {};
      return html`<g key=${`h${h.id}`} ...${pick}>
        ${onSelect && html`<path d=${flightPath(h)} fill="none" stroke="transparent" stroke-width="64"/>`}
        <rect x="-22" y="-13" width="44" height="26" rx="4" fill="#5c6a64" transform=${`translate(${h.tee}) rotate(${angle})`}/>
        <g transform=${`translate(${h.basket[0] - 32} ${h.basket[1] - 68}) scale(.64)`}><ellipse cx="50" cy="113" rx="26" ry="8" fill="#1f4a2f" opacity=".35"/>${basketArt}</g>
        <g transform=${`translate(${h.tee})`}>
          <circle r="23" fill=${active ? '#ff6b2c' : '#10362b'} stroke="#fff" stroke-width="4"/>
          <text y="8.5" text-anchor="middle" font-size="24" font-weight="700" fill="#fff">${i + 1}</text>
        </g>
      </g>`;
    })}
    ${track.length > 0 && html`<g>
      ${track.slice(1).map(([x, y], i) => html`<g key=${`t${i}`} transform=${`translate(${x} ${y})`}><circle r="14" fill="#ffc233" stroke="#10362b" stroke-width="3"/>
        <text y="6" text-anchor="middle" font-size="17" font-weight="700" fill="#10362b">${i + 1}</text></g>`)}</g>`}
    ${players && holes.map((h) => (players.get(h.id) ?? []).slice(0, 6).map((user, i, all) => html`
      <g key=${`p${user.id}`} transform=${`translate(${h.tee[0] - 21 + (i - (all.length - 1) / 2) * 30} ${h.tee[1] + 22})`}>
        <circle cx="21" cy="21" r="23" fill="#fff"/><${Disc} ...${user} size=${42} label=${`${user.name} is on hole ${h.number}`}/>
      </g>`))}
    ${edit && chosen && ['tee', 'bend', 'basket'].map((part) => html`
      <g key=${part} transform=${`translate(${chosen[part]})`} ...${grab({ part }, chosen[part])}>
        <circle r="38" fill="#ff6b2c" opacity=".25"/><circle r=${part === 'bend' ? 13 : 30} fill=${part === 'bend' ? '#ff6b2c' : 'none'} stroke=${part === 'bend' ? '#fff' : '#ff6b2c'} stroke-width="5"/>
      </g>`)}
    ${wind && focused && html`<g class="wind-arrow" transform=${`translate(${focused.tee[0]} ${focused.tee[1] - 78})`} aria-hidden="true">
      <circle r="28" fill="#10362b" opacity=".82"/>
      <g transform=${`rotate(${(Math.atan2(wind.dy, wind.dx) * 180) / Math.PI})`}>
        <path d="M-14 0H12" stroke="#ffc233" stroke-width="5" stroke-linecap="round"/>
        <path d="M6 -8L16 0 6 8" fill="#ffc233"/>
      </g>
    </g>`}
  </svg>`;
}
