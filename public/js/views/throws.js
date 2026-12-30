import { html, useEffect, useRef, useState } from '../../vendor/preact.js';
import { saveScore, saveShots } from '../store.js';
import { distanceText } from '../scoring.js';
import { throwLength } from '../gps.js';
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

/** Marks your own first throw with GPS, on holes with a competition. */
export function Throws({ hole, round, me, units, spots, strokes }) {
  const save = (next) => saveShots({ userId: me.id, round, holeId: hole.id, spots: next });
  const [tee, disc] = spots;
  const length = throwLength(spots);
  const ace = (spot) => {
    save([tee, { ...spot, holed: true }]);
    if (!strokes) saveScore({ userId: me.id, round, holeId: hole.id, strokes: 1 });
  };
  const counts = [hole.ld && 'longest drive', hole.ctp && 'closest to the pin'].filter(Boolean).join(' and ');
  return html`<section class="panel throws-gps"><h2>Track your first throw</h2>
    ${!tee && html`<p>For ${counts}. Tap at the tee, then again at your disc. Your browser will ask for your location: choose to allow it, with Precise Location on. It is only checked when you tap. Other players see distances, unless someone turns on the group throw layer on the map.</p>
      <${LocateButton} key="tee" label="I'm at the tee" onSpot=${(spot) => save([spot])}/>`}
    ${tee && !disc && html`<p>Tee marked. Throw, then walk to your disc.</p>
      <${LocateButton} key="disc" label="I'm at my disc" onSpot=${(spot) => save([tee, spot])}/>
      <${LocateButton} key="ace" look="quiet" label="Ace! It's in the basket" onSpot=${ace}/>`}
    ${disc && html`<p class="thrown"><span>${disc.holed ? 'Ace' : 'First throw'}</span> <b class="num">${distanceText(length.metres, units)}</b><small>± ${distanceText(length.gps, units)}</small></p>`}
    ${disc && hole.ctp && !hole.pin && !disc.holed && html`<p>Your closest to the pin distance will appear once an organiser marks this basket's position. You can also measure it and type it in below.</p>`}
    ${tee && html`<div class="row"><button class="quiet" onClick=${() => save(disc ? [tee] : null)}>${disc ? 'Mark my disc again' : 'Mark the tee again'}</button></div>`}
  </section>`;
}
