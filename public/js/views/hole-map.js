import { html, useEffect, useState } from '../../vendor/preact.js';
import { api } from '../store.js';
import { COLORS } from '../art.js';
import { CourseMap } from '../course-map.js';
import { trackOnMap } from '../gps.js';
import { historyColour, historyLegend, pastThrows } from '../history.js';
import { bearing, windOnHole, windOnMap } from '../wind.js';

const readFlag = (key, fallback = false) => {
  const saved = sessionStorage.getItem(key);
  return saved == null ? fallback : saved === '1';
};

const playerColour = (user) => COLORS[user?.color]?.[0] ?? '#ff6b2c';

/** Course map for one hole, with optional throw history and live wind. */
export function HoleMap({ data, me, hole, round, track = [], label, onSelect, players }) {
  const [mine, setMine] = useState(() => readFlag('frolf.history'));
  const [group, setGroup] = useState(() => readFlag('frolf.group'));
  const [throws, setThrows] = useState([]);
  const [wind, setWind] = useState(null);
  const [historyNote, setHistoryNote] = useState('');

  useEffect(() => { sessionStorage.setItem('frolf.history', mine ? '1' : '0'); }, [mine]);
  useEffect(() => { sessionStorage.setItem('frolf.group', group ? '1' : '0'); }, [group]);

  useEffect(() => {
    if (!mine && !group) { setThrows([]); setHistoryNote(''); return undefined; }
    let gone = false;
    api('GET', `/api/history?t=${data.id}&hole=${hole.id}${group ? '&group=1' : ''}`)
      .then((body) => { if (!gone) { setThrows(body.throws ?? []); setHistoryNote(''); } })
      .catch((error) => { if (!gone) setHistoryNote(error.message); });
    return () => { gone = true; };
  }, [data.id, hole.id, mine, group, data.shots]);

  useEffect(() => {
    let gone = false;
    api('GET', `/api/wind?t=${data.id}`)
      .then((body) => { if (!gone) setWind(body); })
      .catch(() => { if (!gone) setWind({ error: 'Wind is not available right now.' }); });
    return () => { gone = true; };
  }, [data.id]);

  const shown = pastThrows(throws, {
    me: me.id, holeNumber: hole.number, mine, group, tournamentId: data.id, round,
  }).map((shot) => {
    const user = data.users.find((u) => u.id === shot.userId);
    return {
      ...shot,
      key: `${shot.userId}-${shot.tournamentId}-${shot.round}`,
      points: trackOnMap(hole, shot.spots),
      colour: shot.userId === me.id ? historyColour((shot.tournamentId === data.id ? shot.round : shot.round + 3) - 1) : playerColour(user),
      dashed: shot.userId !== me.id || shot.tournamentId !== data.id,
      mine: shot.userId === me.id,
      label: shot.tournamentId === data.id ? `Round ${shot.round}` : (shot.eventName || shot.date || 'Earlier event'),
    };
  }).filter((shot) => shot.points.length > 1);

  const teeGps = shown[0]?.spots?.[0]
    ?? (data.shots ?? []).find((s) => s.userId === me.id && s.holeId === hole.id && s.spots?.[0])?.spots[0]
    ?? null;
  const heading = hole.pin && teeGps ? bearing(teeGps, hole.pin) : null;
  const relative = wind && !wind.error ? windOnHole({
    speedKmh: wind.speedKmh, gustKmh: wind.gustKmh, fromDeg: wind.fromDeg, heading,
  }) : null;
  const arrow = relative && windOnMap(hole, teeGps, relative);
  const legend = historyLegend(shown, data.users);
  const groupPlayers = group
    ? [...new Map(shown.filter((s) => s.userId !== me.id).map((s) => [s.userId, data.users.find((u) => u.id === s.userId)])).values()].filter(Boolean)
    : [];

  return html`<div class="hole-map">
    <div class="map-frame square">
      <${CourseMap} tournamentId=${data.id} map=${data.map} holes=${data.holes} focus=${hole.id} selected=${hole.id}
        track=${track} history=${shown} wind=${arrow} onSelect=${onSelect} players=${players} label=${label ?? `Map of hole ${hole.number}`}/>
      ${onSelect && html`<button class="map-back" onClick=${() => onSelect(null)}>Show whole course</button>`}
    </div>
    <div class="map-tools">
      <label class="check"><input type="checkbox" checked=${mine} onChange=${(e) => setMine(e.target.checked)}/>My past throws</label>
      <label class="check"><input type="checkbox" checked=${group} onChange=${(e) => setGroup(e.target.checked)}/>Other players' throws</label>
    </div>
    ${historyNote && html`<p class="error" role="alert">${historyNote}</p>`}
    ${(mine || group) && !shown.length && !historyNote && html`<p class="map-note">${hole.pin ? 'No past throws on this hole yet. Throws are tracked on competition holes.' : 'Past throws can be drawn once this basket is marked by GPS.'}</p>`}
    ${legend.length > 0 && html`<ul class="map-legend">${legend.map((row) => html`<li key=${row.key}><i style=${`background:${row.colour}`}></i>${row.label}</li>`)}</ul>`}
    ${groupPlayers.length > 0 && html`<ul class="map-legend">${groupPlayers.map((p) => html`<li key=${p.id}><i style=${`background:${playerColour(p)}`}></i>${p.name}</li>`)}</ul>`}
    <${WindCard} wind=${wind} relative=${relative} aligned=${!!arrow}/>
  </div>`;
}

function WindCard({ wind, relative, aligned }) {
  if (!wind) return html`<p class="map-note">Checking the wind…</p>`;
  if (wind.error) return html`<p class="map-note">${wind.error}</p>`;
  const gust = relative?.gustKmh ? ` · gusts ${Math.round(relative.gustKmh)} km/h` : '';
  const speed = `${Math.round(relative?.speedKmh ?? wind.speedKmh)} km/h${gust}`;
  const from = relative?.from && relative.from !== 'CALM' ? ` from the ${relative.from}` : '';
  return html`<section class="wind-card" aria-live="polite">
    <h2>Wind</h2>
    <p class="wind-read"><b>${relative?.label ?? 'Wind'}</b> <span>${speed}${from}</span></p>
    ${relative?.tip && html`<p class="caddy">${relative.tip}</p>`}
    ${!aligned && html`<p class="map-note">Mark this basket, and a tee, by GPS to line the arrow up with the hole.</p>`}
    <small>${wind.sourceName}${wind.station ? ` · ${wind.station}` : ''}${wind.fallback ? ' · BoM was not available, so this is a forecast' : ''}. ${wind.attribution}</small>
  </section>`;
}
