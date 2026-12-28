import { html } from '../../vendor/preact.js';
import { act, ask } from '../store.js';
import { competitions, distanceText, markText } from '../scoring.js';
import { Basket, Disc, Icon } from '../art.js';

export function Comps({ data, me }) {
  const { units } = data.event;
  const boards = ['ctp', 'ld'].flatMap((kind) => competitions(data, kind).map((b) => ({ ...b, kind })));
  const remove = async (row, kind, hole) => {
    if (await ask({ title: `Delete ${row.user.name}'s mark?`, body: `This removes ${markText(row, kind, units)} on hole ${hole.number}.`, action: 'Delete mark' })) {
      act('PUT', '/api/entries', { userId: row.userId, round: row.round, holeId: hole.id, kind, metres: null }, 'Deleted');
    }
  };
  return html`<h1>Mini competitions</h1>
    ${boards.length === 0 && html`<p class="panel">No holes have a competition yet. An organiser can add them in the course editor.</p>`}
    <div class="comp-grid">${boards.map(({ kind, hole, rows }) => {
      // Closest to the pin is drawn from the basket out, longest drive from the tee.
      const far = Math.max(...rows.map((r) => r.metres), 0.01);
      return html`<section key=${`${kind}${hole.id}`} class=${`comp ${kind}`}>
        <header><div><h2>${kind === 'ctp' ? 'Closest to the pin' : 'Longest drive'}</h2><p>Hole ${hole.number}${hole.name ? `, ${hole.name}` : ''}</p></div><${Basket} size=${64}/></header>
        ${rows.length === 0 && html`<p class="comp-empty">Nobody has set a mark yet. Add yours on the Score page when you play hole ${hole.number}.</p>`}
        <ol>${rows.map((r) => html`<li key=${r.userId} class=${r.position === 1 ? 'first' : ''}>
          <span class="pos">${r.position}</span><${Disc} ...${r.user} size=${34}/>
          <span class="comp-who"><b>${r.user.name}</b>${r.gps != null && html`<small>GPS${r.gps ? `, within ${distanceText(r.gps, units)}` : ''}</small>`}<i class="reach" style=${{ width: `${(r.metres / far) * 100}%` }}/></span>
          <b class="num">${markText(r, kind, units)}</b>
          ${me.admin && html`<button class="icon" aria-label=${`Delete ${r.user.name}'s mark`} onClick=${() => remove(r, kind, hole)}><${Icon} name="close" size=${18}/></button>`}
        </li>`)}</ol></section>`;
    })}</div>`;
}
