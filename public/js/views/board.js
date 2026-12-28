import { html, useLayoutEffect, useRef, useState } from '../../vendor/preact.js';
import { competitions, distanceText, highlights, leaderboard, resultName, toParText } from '../scoring.js';
import { Disc, Flight } from '../art.js';
import { longDate } from './welcome.js';

/** Slides rows to their new place when the order changes. */
function useSlide(order) {
  const list = useRef();
  const tops = useRef(new Map());
  useLayoutEffect(() => {
    const next = new Map();
    const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
    for (const row of list.current?.querySelectorAll('[data-player]') ?? []) {
      const id = row.dataset.player;
      next.set(id, row.offsetTop);
      const moved = (tops.current.get(id) ?? row.offsetTop) - row.offsetTop;
      if (moved && !still) row.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], { duration: 500, easing: 'cubic-bezier(.2,.8,.2,1)' });
    }
    tops.current = next;
  }, [order]);
  return list;
}

export function ScoreMark({ strokes, par }) {
  if (!strokes) return html`<span class="mark empty">·</span>`;
  const diff = strokes === 1 ? -2 : strokes - par;
  const kind = diff <= -2 ? 'eagle' : diff === -1 ? 'birdie' : diff === 0 ? '' : diff === 1 ? 'bogey' : 'double';
  return html`<span class=${`mark ${kind}`} title=${resultName(strokes, par)}>${strokes}</span>`;
}

export function Scorecard({ data, userId, round }) {
  const scores = new Map(data.scores.filter((s) => s.userId === userId && s.round === round).map((s) => [s.holeId, s.strokes]));
  const halves = data.holes.length > 9 ? [data.holes.slice(0, 9), data.holes.slice(9)] : [data.holes];
  return html`${halves.map((holes) => html`<div class="scroll"><table class="card-table">
    <thead><tr><th scope="row">Hole</th>${holes.map((h) => html`<th key=${h.id} scope="col">${h.number}</th>`)}<th scope="col">Total</th></tr></thead>
    <tbody>
      <tr class="pars"><th scope="row">Par</th>${holes.map((h) => html`<td key=${h.id}>${h.par}</td>`)}<td>${holes.reduce((n, h) => n + h.par, 0)}</td></tr>
      <tr><th scope="row">Throws</th>${holes.map((h) => html`<td key=${h.id}><${ScoreMark} strokes=${scores.get(h.id)} par=${h.par}/></td>`)}
        <td><b>${holes.reduce((n, h) => n + (scores.get(h.id) ?? 0), 0) || '–'}</b></td></tr>
    </tbody></table></div>`)}`;
}

const parClass = (n) => (n < 0 ? 'under' : n > 0 ? 'over' : '');

export function Board({ data, me }) {
  const { event } = data;
  const [open, setOpen] = useState(null);
  const rows = leaderboard(data);
  const list = useSlide(rows.map((r) => r.user.id).join());
  const news = highlights(data);
  const winners = event.status === 'finished' ? rows.filter((r) => r.position === 1) : [];
  const leads = ['ctp', 'ld'].flatMap((kind) => competitions(data, kind).map((c) => ({ ...c, kind })));

  return html`
    <section class="hero">
      <div>
        <h1>${event.name}</h1>
        <p class="when"><span>${longDate(event.date)}</span><span>${event.place}</span></p>
        <p class=${`status ${event.status}`}>${event.status === 'live'
          ? (event.rounds > 1 ? `Live · round ${event.currentRound} of ${event.rounds}` : 'Live')
          : event.status === 'finished' ? 'Final results' : 'Not started yet'}</p>
      </div>
      <${Flight}/>
    </section>
    <div class="board-grid">
      <section aria-label="Leaderboard">
        ${winners.length > 0 && html`<div class="winner">
          ${winners.map((w) => html`<${Disc} key=${w.user.id} ...${w.user} size=${72}/>`)}
          <div><p>${winners.length > 1 ? 'Tied for the win' : 'Champion'}</p><h2>${winners.map((w) => w.user.name).join(' & ')}</h2></div>
          <b class="big">${toParText(winners[0].toPar)}</b></div>`}
        ${rows.length === 0 && html`<p class="panel">Nobody has joined this tournament yet.</p>`}
        ${rows.length > 0 && html`<div class="lb-head" aria-hidden="true"><span>Pos</span><span>Player</span>${event.rounds > 1 && html`<span>Round</span>`}<span>Thru</span><span>Score</span></div>`}
        <ol class=${`lb ${event.rounds > 1 ? 'rounds' : ''}`} ref=${list}>
          ${rows.map((r) => html`<li key=${r.user.id} data-player=${r.user.id} class=${`${r.position === 1 ? 'first' : ''} ${r.user.id === me.id ? 'mine' : ''}`}>
            <button aria-expanded=${open === r.user.id} onClick=${() => setOpen(open === r.user.id ? null : r.user.id)}>
              <span class="pos">${r.position ? `${r.tied ? 'T' : ''}${r.position}` : r.incomplete ? 'DNF' : '–'}</span>
              <span class="who"><${Disc} ...${r.user} size=${40}/><span>${r.user.name}</span></span>
              ${event.rounds > 1 && html`<span class="num">${r.thru ? toParText(r.today) : '–'}</span>`}
              <span class="num">${r.done ? 'F' : r.thru || '–'}</span>
              <span class=${`par ${parClass(r.toPar)}`}>${r.played ? toParText(r.toPar) : '–'}</span>
            </button>
            ${open === r.user.id && html`<div class="lb-card">
              ${Array.from({ length: event.rounds }, (_, i) => html`<div key=${i}>${event.rounds > 1 && html`<h3>Round ${i + 1}</h3>`}<${Scorecard} data=${data} userId=${r.user.id} round=${i + 1}/></div>`)}
              ${(me.admin || r.user.id === me.id) && html`<a class="button quiet" href=${`#/score/${r.user.id}`}>Edit scores</a>`}
            </div>`}
          </li>`)}
        </ol>
      </section>
      <aside class="stack">
        ${leads.length > 0 && html`<section class="leads"><h2>To beat</h2>
          ${leads.map(({ kind, hole, rows: [top] }) => html`<a key=${`${kind}${hole.id}`} href="#/comps">
            <span class="hole-dot">${hole.number}</span>
            <span><b>${kind === 'ctp' ? 'Closest to the pin' : 'Longest drive'}</b><small>${top ? top.user.name : 'Nobody yet'}</small></span>
            <b class="num">${top ? distanceText(top.metres, event.units, kind === 'ctp') : ''}</b></a>`)}
        </section>`}
        ${news.length > 0 && html`<section class="news"><h2>Highlights</h2><ul>
          ${news.map((n) => html`<li key=${`${n.kind}${n.user.id}${n.hole.id}${n.at}`}><${Disc} ...${n.user} size=${30}/>
            <span><b>${n.user.name}</b> ${n.kind === 'score'
              ? html`made ${/^[AE]/.test(n.result) ? 'an' : 'a'} <em>${n.result.toLowerCase()}</em> on hole ${n.hole.number}`
              : html`leads ${n.kind === 'ctp' ? 'closest to the pin' : 'longest drive'} on hole ${n.hole.number}`}</span></li>`)}
        </ul></section>`}
      </aside>
    </div>`;
}
