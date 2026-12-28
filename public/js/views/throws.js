import { html, useEffect, useRef, useState } from '../../vendor/preact.js';
import { ask, saveScore, saveShots } from '../store.js';
import { distanceText } from '../scoring.js';
import { isHoled, throwLengths } from '../gps.js';
import { locate } from '../locate.js';

/** A button that finds the player, then hands over the spot. */
export function LocateButton({ label, onSpot, disabled, look = 'primary' }) {
  const [accuracy, setAccuracy] = useState(null); // null: idle, 0: no fix yet
  const [problem, setProblem] = useState('');
  const search = useRef(null);
  const latest = useRef(onSpot);
  latest.current = onSpot;
  useEffect(() => () => { search.current?.stop(); search.current = null; }, []);
  const stop = () => { search.current?.stop(); search.current = null; setAccuracy(null); };
  const find = async () => {
    setProblem('');
    setAccuracy(0);
    const mine = locate(setAccuracy);
    search.current = mine;
    try {
      const spot = await mine.promise;
      if (search.current === mine) latest.current(spot);
    } catch (error) {
      if (search.current === mine) setProblem(error.message);
    }
    if (search.current === mine) stop();
  };
  return html`<div class="locate">
    ${accuracy === null
      ? html`<button type="button" class=${look} disabled=${disabled} onClick=${find}>${label}</button>`
      : html`<button type="button" class="quiet" onClick=${stop}>Stop</button>
        <span role="status">${accuracy ? `Stand still. Within ${Math.round(accuracy)} m so far` : 'Finding you'}</span>`}
    ${problem && html`<p class="error" role="alert">${problem}</p>`}</div>`;
}

/** Marks each of your own throws with GPS as you walk the hole. */
export function Throws({ hole, round, me, units, spots, strokes }) {
  const save = (next) => saveShots({ userId: me.id, round, holeId: hole.id, spots: next });
  const holed = isHoled(spots);
  const lengths = throwLengths(spots);
  const score = (throws) => saveScore({ userId: me.id, round, holeId: hole.id, strokes: throws });
  const add = (spot) => {
    const next = [...spots, spot];
    save(next);
    if (spot.holed && !strokes) score(next.length - 1);
  };
  const restart = async () => {
    if (await ask({ title: 'Clear your throws?', body: `This removes the GPS spots you marked on hole ${hole.number}. Your score stays.`, action: 'Clear throws' })) save(null);
  };
  return html`<section class="panel throws-gps"><h2>Track your throws</h2>
    ${spots.length === 0 && html`<p>Tap at the tee, at your disc after each throw, and at the basket. Your browser will ask for your location: choose to allow it, with Precise Location on. It is only checked when you tap, and other players see distances, not where you were.</p>`}
    ${lengths.length > 0 && html`<ol>${lengths.map((t, i) => html`<li key=${i}><span>Throw ${i + 1}${spots[i + 1].holed ? ', in the basket' : ''}</span>
      <b class="num">${distanceText(t.metres, units)}</b><small>± ${distanceText(t.gps, units)}</small></li>`)}</ol>`}
    ${spots.length === 0 ? html`<${LocateButton} key="tee" label="I'm at the tee" onSpot=${add}/>`
      : !holed && spots.length <= 20 && html`<p>${spots.length === 1 ? 'Tee marked. Throw, then walk to your disc.' : 'Walk to your disc after your next throw.'}</p>
        <${LocateButton} key=${`disc${spots.length}`} label=${`I'm at my disc (throw ${spots.length})`} onSpot=${add}/>
        <${LocateButton} key=${`in${spots.length}`} look="quiet" label=${`It's in the basket (throw ${spots.length})`} onSpot=${(spot) => add({ ...spot, holed: true })}/>`}
    ${holed && strokes !== spots.length - 1 && html`<p>You marked ${spots.length - 1} ${spots.length === 2 ? 'throw' : 'throws'}, but your score is ${strokes ?? 'not set'}. That is right if you had a penalty.</p>
      <button class="quiet" onClick=${() => score(spots.length - 1)}>Change my score to ${spots.length - 1}</button>`}
    ${spots.length > 0 && html`<div class="row"><button class="quiet" onClick=${() => save(spots.length > 1 ? spots.slice(0, -1) : null)}>Undo last spot</button>
      ${spots.length > 1 && html`<button class="quiet" onClick=${restart}>Start again</button>`}</div>`}
  </section>`;
}
