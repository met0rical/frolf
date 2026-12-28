import { html, useEffect, useState } from '../../vendor/preact.js';
import { act, saveEntry, saveScore } from '../store.js';
import { competitions, distanceText, fromFeet, markText, resultName, toFeet, toParText } from '../scoring.js';
import { Disc, Icon } from '../art.js';
import { CourseMap } from '../course-map.js';
import { Scorecard } from './board.js';
import { CardPicker } from './me.js';
import { Throws } from './throws.js';
import { trackOnMap } from '../gps.js';

/** The hole to open on: one with a tracked throw but no score yet, or the first gap after the last hole this player scored. */
function nextHole(data, userId, round) {
  const scored = (holeId) => data.scores.some((s) => s.userId === userId && s.round === round && s.holeId === holeId);
  const open = (data.shots ?? []).filter((s) => s.userId === userId && s.round === round && !scored(s.holeId));
  const current = open.length ? data.holes.findIndex((h) => h.id === open.reduce((a, b) => (b.at > a.at ? b : a)).holeId) : -1;
  if (current >= 0) return current;
  const mine = data.scores.filter((s) => s.userId === userId && s.round === round);
  if (!mine.length) return 0;
  const last = data.holes.findIndex((h) => h.id === mine.reduce((a, b) => (b.at > a.at ? b : a)).holeId);
  const played = new Set(mine.map((s) => s.holeId));
  for (let i = 1; i <= data.holes.length; i++) {
    const index = (last + i) % data.holes.length;
    if (!played.has(data.holes[index].id)) return index;
  }
  return 0;
}

export function Score({ data, me, route }) {
  const { event, holes, users } = data;
  const chosen = Number(route[0]) || null;
  const subject = users.find((u) => u.id === (chosen ?? me.id));
  const alone = chosen !== null;
  const [round, setRound] = useState(event.currentRound);
  const [index, setIndex] = useState(() => (alone ? 0 : nextHole(data, me.id, event.currentRound)));
  useEffect(() => { setRound(event.currentRound); }, [event.currentRound]);

  if (!subject?.playing) {
    if (alone || event.status === 'finished') return html`<div class="narrow panel"><h1>Score</h1><p>${alone ? 'That player is' : 'You are'} not in this tournament.</p></div>`;
    return html`<div class="narrow panel"><h1>Score</h1><p>You have not joined ${event.name} yet.</p>
      <button class="primary" onClick=${() => act('PUT', `/api/tournaments/${data.id}/me`, { card: null }, 'You are in')}>Join this tournament</button></div>`;
  }

  const players = alone ? [subject] : [me, ...users.filter((u) => u.playing && u.id !== me.id && me.card !== null && u.card === me.card)];
  const locked = !me.admin && event.status !== 'live';
  const hole = holes[Math.min(index, holes.length - 1)];
  const rounds = me.admin ? event.rounds : event.currentRound;
  const strokesFor = (id) => data.scores.find((s) => s.userId === id && s.holeId === hole.id && s.round === round)?.strokes;
  // GPS comes from the phone in your hand, so you can only track yourself.
  const spots = (data.shots ?? []).find((s) => s.userId === me.id && s.holeId === hole.id && s.round === round)?.spots ?? [];
  const mine = players.some((p) => p.id === me.id);
  const go = (step) => setIndex((index + step + holes.length) % holes.length);

  return html`<div class="score-grid">
    <section>
      ${alone && html`<p class="note">Editing ${subject.id === me.id ? 'your' : `${subject.name}'s`} scores. <a href="#/">Back to the leaderboard</a></p>`}
      ${locked && html`<p class="note">${event.status === 'finished' ? 'This tournament has finished, so scores are locked.' : 'Scoring opens when the organiser starts the tournament.'}</p>`}
      ${rounds > 1 && html`<div class="segments" role="group" aria-label="Round">${Array.from({ length: rounds }, (_, i) =>
        html`<button key=${i} aria-pressed=${round === i + 1} onClick=${() => setRound(i + 1)}>Round ${i + 1}</button>`)}</div>`}
      <div class="tee-sign">
        <button class="step" aria-label="Previous hole" onClick=${() => go(-1)}><${Icon} name="left" size=${30}/></button>
        <div class="tee-num">${hole.number}</div>
        <div class="tee-facts"><h1>${hole.name || `Hole ${hole.number}`}</h1><p><b>Par ${hole.par}</b><span>${distanceText(hole.distance, event.units)}</span></p></div>
        <button class="step" aria-label="Next hole" onClick=${() => go(1)}><${Icon} name="right" size=${30}/></button>
      </div>
      <ul class="throws">
        ${players.map((p) => html`<${Stepper} key=${p.id} player=${p} strokes=${strokesFor(p.id)} par=${hole.par} disabled=${locked}
          onChange=${(strokes) => saveScore({ userId: p.id, round, holeId: hole.id, strokes })}/>`)}
      </ul>
      ${mine && !locked && (hole.ctp || hole.ld) && html`<${Throws} key=${`gps${hole.id}${round}`} ...${{ hole, round, me, spots }} units=${event.units} strokes=${strokesFor(me.id)}/>`}
      ${['ctp', 'ld'].filter((kind) => hole[kind]).map((kind) => html`<${CompEntry} key=${`${kind}${hole.id}${round}`} ...${{ data, kind, hole, round, players, locked }}/>`)}
      <button class="primary next" onClick=${() => go(1)}>Next: hole ${holes[(index + 1) % holes.length].number}</button>
      ${!alone && players.length === 1 && !locked && html`<div class="panel">
        <h2>Playing with others?</h2><p>Pick the same card as your group and you can keep score for each other.</p>
        <${CardPicker} label="Your card" value=${me.card} onChange=${(card) => act('PUT', `/api/tournaments/${data.id}/me`, { card }, 'Saved')}/></div>`}
    </section>
    <aside class="stack">
      <div class="map-frame square"><${CourseMap} tournamentId=${data.id} map=${data.map} holes=${holes} focus=${hole.id} selected=${hole.id} track=${mine && (hole.ctp || hole.ld) ? trackOnMap(hole, spots) : []} label=${`Map of hole ${hole.number}`}/></div>
      <div class="hole-dots" role="group" aria-label="Holes">${holes.map((h, i) => html`<button key=${h.id} aria-label=${`Hole ${h.number}`} aria-pressed=${h.id === hole.id}
        class=${players.every((p) => data.scores.some((s) => s.userId === p.id && s.holeId === h.id && s.round === round)) ? 'done' : ''} onClick=${() => setIndex(i)}>${h.number}</button>`)}</div>
      ${players.map((p) => html`<div key=${p.id} class="mini-card"><h3><${Disc} ...${p} size=${24}/>${p.name}</h3><${Scorecard} data=${data} userId=${p.id} round=${round}/></div>`)}
    </aside>
  </div>`;
}

function Stepper({ player, strokes, par, onChange, disabled }) {
  const result = strokes ? resultName(strokes, par) : '';
  return html`<li>
    <${Disc} ...${player} size=${44}/>
    <div class="throw-name"><b>${player.name}</b><small class=${strokes && strokes < par ? 'under' : ''}>${strokes ? `${result}${strokes === par ? '' : ` (${toParText(strokes - par)})`}` : 'Tap to score'}${strokes && !disabled ? html`<button class="clear" aria-label=${`Clear ${player.name}'s score`} onClick=${() => onChange(null)}>Clear</button>` : ''}</small></div>
    <div class="stepper">
      <button aria-label=${`One less for ${player.name}`} disabled=${disabled || strokes === 1} onClick=${() => onChange(strokes ? strokes - 1 : par - 1)}><${Icon} name="minus"/></button>
      ${strokes ? html`<output class="count">${strokes}</output>`
        : html`<button class="count unset" aria-label=${`Give ${player.name} par`} disabled=${disabled} onClick=${() => onChange(par)}>${par}</button>`}
      <button aria-label=${`One more for ${player.name}`} disabled=${disabled || strokes === 20} onClick=${() => onChange(strokes ? strokes + 1 : par + 1)}><${Icon} name="plus"/></button>
    </div></li>`;
}

function CompEntry({ data, kind, hole, round, players, locked }) {
  const { units } = data.event;
  const best = competitions(data, kind).find((c) => c.hole.id === hole.id).rows[0];
  return html`<section class="comp-entry"><h2>${kind === 'ctp' ? 'Closest to the pin' : 'Longest drive'}</h2>
    <p>${best ? html`To beat: <b>${markText(best, kind, units)}</b> by ${best.user.name}` : 'Nobody has set a mark yet.'}</p>
    ${players.map((p) => html`<${Measure} key=${p.id} player=${p} kind=${kind} units=${units} locked=${locked}
      entry=${data.entries.find((e) => e.userId === p.id && e.holeId === hole.id && e.round === round && e.kind === kind)}
      onSave=${(metres) => saveEntry({ userId: p.id, round, holeId: hole.id, kind, metres })}/>`)}
  </section>`;
}

function Measure({ player, kind, units, entry, onSave, locked }) {
  const split = () => {
    if (!entry) return ['', ''];
    if (units === 'm') return [entry.metres.toFixed(kind === 'ctp' ? 2 : 1).replace(/\.0+$/, ''), ''];
    if (kind === 'ld') return [String(Math.round(toFeet(entry.metres))), ''];
    const inches = Math.round(toFeet(entry.metres) * 12);
    return [String(Math.floor(inches / 12)), String(inches % 12)];
  };
  const [value, setValue] = useState(split);
  useEffect(() => setValue(split()), [entry?.metres, units]);
  const [big, small] = value;
  const clean = [big, small].join() === split().join();
  const save = (event) => {
    event.preventDefault();
    if (big === '' && small === '') return onSave(null);
    onSave(units === 'm' ? Number(big) : fromFeet(Number(big) + Number(small) / 12));
  };
  const input = (i, label, max, step) => html`<label><input type="number" inputmode=${step ? 'decimal' : 'numeric'} min="0" max=${max} step=${step ?? 1} disabled=${locked}
    aria-label=${`${player.name}, ${label}`} value=${value[i]} onInput=${(e) => setValue(value.map((v, j) => (j === i ? e.target.value : v)))}/>${label}</label>`;
  return html`<form class="measure" onSubmit=${save}><span><${Disc} ...${player} size=${26}/>${player.name}</span>
    ${units === 'm' ? input(0, 'm', 400, 0.01) : input(0, 'ft', 1300)}
    ${units === 'ft' && kind === 'ctp' && input(1, 'in', 11)}
    <button class=${clean ? 'quiet' : 'primary'} disabled=${locked || clean}>${clean && entry ? 'Saved' : 'Save'}</button></form>
    ${entry?.gps > 0 && html`<small>${player.name}'s mark is from GPS and could be ${distanceText(entry.gps, units)} out. ${kind === 'ctp' ? 'If it is close, measure it and type it in.' : 'Type in a measured distance to replace it.'}</small>`}`;
}
