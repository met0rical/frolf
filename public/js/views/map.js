import { html, useState } from '../../vendor/preact.js';
import { competitions, distanceText, markText, toParText, whereabouts } from '../scoring.js';
import { CourseMap } from '../course-map.js';
import { HoleMap } from './hole-map.js';

export function MapPage({ data, me }) {
  const { holes, event } = data;
  const [picked, setPicked] = useState(null);
  const hole = holes.find((h) => h.id === picked);
  const pick = (id) => {
    setPicked(id === picked ? null : id);
    scrollTo({ top: 0 }); // on a phone the map is above the list
  };
  const played = hole ? data.scores.filter((s) => s.holeId === hole.id) : [];
  const average = played.length ? played.reduce((n, s) => n + s.strokes, 0) / played.length : null;
  const marks = hole ? ['ctp', 'ld'].filter((k) => hole[k]).map((k) => [k, competitions(data, k).find((c) => c.hole.id === hole.id).rows[0]]) : [];
  return html`<div class="map-grid">
    ${hole
      ? html`<${HoleMap} data=${data} me=${me} hole=${hole} round=${event.currentRound} onSelect=${pick}
          players=${event.status === 'live' ? whereabouts(data) : null} label=${`Map of hole ${hole.number}`}/>`
      : html`<div class="map-frame"><${CourseMap} tournamentId=${data.id} map=${data.map} holes=${holes} focus=${picked} selected=${picked} onSelect=${pick}
          players=${event.status === 'live' ? whereabouts(data) : null}/></div>`}
    <aside>
      ${hole
        ? html`<div class="tee-sign flat"><div class="tee-num">${hole.number}</div>
            <div class="tee-facts"><h1>${hole.name || `Hole ${hole.number}`}</h1><p><b>Par ${hole.par}</b><span>${distanceText(hole.distance, event.units)}</span></p></div></div>
          <dl class="facts"><div><dt>Average</dt><dd>${average ? `${average.toFixed(1)} (${average.toFixed(1) === hole.par.toFixed(1) ? 'E' : toParText(Number((average - hole.par).toFixed(1)))})` : 'No scores yet'}</dd></div>
            ${marks.map(([k, top]) => html`<div key=${k}><dt>${k === 'ctp' ? 'Closest to the pin' : 'Longest drive'}</dt><dd>${top ? `${top.user.name}, ${markText(top, k, event.units)}` : 'Nobody yet'}</dd></div>`)}</dl>`
        : html`<h1>The course</h1><p>${holes.length} holes, par ${holes.reduce((n, h) => n + h.par, 0)}, ${distanceText(holes.reduce((n, h) => n + h.distance, 0), event.units)}. Tap a hole for a closer look.</p>`}
      <ol class="hole-list">${holes.map((h) => html`<li key=${h.id}><button aria-pressed=${h.id === picked} onClick=${() => pick(h.id)}>
        <span class="hole-dot">${h.number}</span><span>${h.name || `Hole ${h.number}`}${h.ctp && html`<i class="tag ctp">CTP</i>`}${h.ld && html`<i class="tag ld">Drive</i>`}</span>
        <small>Par ${h.par} · ${distanceText(h.distance, event.units)}</small></button></li>`)}</ol>
    </aside></div>`;
}
