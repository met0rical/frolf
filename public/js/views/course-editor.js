import { html, useEffect, useState } from '../../vendor/preact.js';
import { act, ask, toast } from '../store.js';
import { distanceText, fromFeet, toFeet } from '../scoring.js';
import { Icon } from '../art.js';
import { CourseMap } from '../course-map.js';
import { LocateButton } from './throws.js';

const SCENERY = { trees: 'Trees', water: 'Water', clubhouse: 'Building', parking: 'Parking' };
const pick = ({ holes, map }) => ({ holes, features: map.features, height: map.height });

const imageSize = (file) => new Promise((resolve, reject) => {
  const image = new Image();
  const url = URL.createObjectURL(file);
  image.onload = () => { URL.revokeObjectURL(url); resolve([image.naturalWidth, image.naturalHeight]); };
  image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('That file is not an image this browser can read.')); };
  image.src = url;
});

export function CourseEditor({ data }) {
  const { units } = data.event;
  const [draft, setDraft] = useState(() => pick(data));
  const [changed, setChanged] = useState(false);
  const [selected, setSelected] = useState(data.holes[0].id);
  const [feature, setFeature] = useState(null);
  const saved = JSON.stringify(pick(data));
  useEffect(() => { if (!changed) setDraft(JSON.parse(saved)); }, [saved, changed]);
  useEffect(() => {
    if (!changed) return undefined;
    const warn = (event) => event.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [changed]);

  const edit = (change) => { setDraft((d) => ({ ...d, ...change(d) })); setChanged(true); };
  const index = Math.max(0, draft.holes.findIndex((h) => h.id === selected));
  const hole = draft.holes[index];
  const editHole = (patch) => edit((d) => ({ holes: d.holes.map((h) => (h.id === hole.id ? { ...h, ...patch } : h)) }));
  const editFeature = (patch) => edit((d) => ({ features: d.features.map((f, i) => (i === feature ? { ...f, ...patch } : f)) }));

  const move = (target, [x, y]) => {
    if (target.feature !== undefined) edit((d) => ({ features: d.features.map((f, i) => (i === target.feature ? { ...f, x, y } : f)) }));
    else editHole({ [target.part]: [x, y] });
  };
  const addHole = () => {
    // Below zero until the server gives the new hole a real id.
    const id = Math.min(0, ...draft.holes.map((h) => h.id)) - 1;
    const y = draft.height / 2;
    edit((d) => ({ holes: [...d.holes, { id, name: '', par: 3, distance: units === 'ft' ? fromFeet(250) : 75, ctp: false, ld: false, tee: [350, y], bend: [500, y - 40], basket: [650, y] }] }));
    setSelected(id);
    setFeature(null);
  };
  const shift = (step) => edit((d) => {
    const holes = [...d.holes];
    [holes[index], holes[index + step]] = [holes[index + step], holes[index]];
    return { holes };
  });
  const removeHole = async () => {
    const scored = data.scores.some((s) => s.holeId === hole.id);
    if (scored && !(await ask({ title: `Delete hole ${index + 1}?`, body: 'Scores on this hole are deleted for good when you save the course.', action: 'Delete hole' }))) return;
    edit((d) => ({ holes: d.holes.filter((h) => h.id !== hole.id) }));
    setSelected(draft.holes[index ? index - 1 : 1].id);
  };
  const save = async () => {
    if (await act('PUT', `/api/tournaments/${data.id}/course`, draft, 'Course saved')) setChanged(false);
  };
  const upload = async (event) => {
    const [file] = event.target.files;
    event.target.value = '';
    if (!file) return;
    try {
      const [w, h] = await imageSize(file);
      const height = Math.round((1000 * h) / w);
      if (height < 200 || height > 4000) throw new Error('That image is too long and thin for a map.');
      if (!(await act('PUT', `/api/tournaments/${data.id}/image`, file))) return;
      // Keep everything in the same relative place on the new shape.
      const scale = ([x, y]) => [x, Math.round((y * height) / draft.height)];
      const next = {
        height,
        holes: draft.holes.map((o) => ({ ...o, tee: scale(o.tee), bend: scale(o.bend), basket: scale(o.basket) })),
        features: draft.features.map((f) => ({ ...f, y: scale([0, f.y])[1] })),
      };
      setDraft(next);
      if (await act('PUT', `/api/tournaments/${data.id}/course`, next, 'Map image added. Drag the holes into place.')) setChanged(false);
    } catch (error) {
      toast(error.message, true);
    }
  };

  return html`<div class="map-grid editor">
    <div><div class="map-frame"><${CourseMap} tournamentId=${data.id} map=${{ ...data.map, height: draft.height, features: draft.features }}
        holes=${draft.holes.map((h, i) => ({ ...h, number: i + 1 }))} selected=${hole.id} onSelect=${(id) => { setSelected(id); setFeature(null); }}
        edit=${{ feature, move, pickFeature: setFeature }}/></div>
      <div class="savebar"><button class="primary" disabled=${!changed} onClick=${save}>${changed ? 'Save course' : 'All saved'}</button>
        ${changed && html`<button class="quiet" onClick=${() => setChanged(false)}>Discard changes</button>`}</div></div>
    <aside class="stack">
      <section class="panel"><div class="hole-dots" role="group" aria-label="Holes">${draft.holes.map((h, i) => html`<button key=${h.id} aria-pressed=${h.id === hole.id} aria-label=${`Hole ${i + 1}`} onClick=${() => { setSelected(h.id); setFeature(null); }}>${i + 1}</button>`)}
          ${draft.holes.length < 36 && html`<button aria-label="Add a hole" onClick=${addHole}><${Icon} name="plus" size=${18}/></button>`}</div>
        <h2>Hole ${index + 1}</h2><p>Drag the tee, the basket, and the dot between them to shape the flight.</p>
        <label>Name<input value=${hole.name} maxlength="30" onInput=${(e) => editHole({ name: e.target.value })}/></label>
        <div class="row"><label>Par<input type="number" min="2" max="7" value=${hole.par} onChange=${(e) => editHole({ par: Math.max(2, Math.min(7, Math.round(Number(e.target.value)) || 3)) })}/></label>
          <label>Distance (${units})<input type="number" min="0" max="3000" value=${Math.round(units === 'ft' ? toFeet(hole.distance) : hole.distance)}
            onChange=${(e) => { const n = Math.max(0, Number(e.target.value) || 0); editHole({ distance: Math.min(1000, units === 'ft' ? fromFeet(n) : n) }); }}/></label></div>
        <label class="check"><input type="checkbox" checked=${hole.ctp} onChange=${(e) => editHole({ ctp: e.target.checked })}/>Closest to the pin here</label>
        <label class="check"><input type="checkbox" checked=${hole.ld} onChange=${(e) => editHole({ ld: e.target.checked })}/>Longest drive here</label>
        <div class="pin"><h3>Basket position</h3>
          <p>${hole.pin ? `Saved by GPS, within ${distanceText(hole.pin.acc, units)}. Mark it again if the basket moves.` : 'Stand at the basket and mark it, so closest to the pin can be worked out by GPS as soon as a disc lands.'}</p>
          <${LocateButton} key=${hole.id} look="quiet" label=${hole.pin ? 'Mark it again' : 'I\'m at the basket'} onSpot=${(pin) => editHole({ pin })}/>
          ${hole.pin && html`<button class="quiet" onClick=${() => editHole({ pin: undefined })}>Forget position</button>`}</div>
        <div class="row"><button class="quiet" disabled=${index === 0} onClick=${() => shift(-1)}>Play earlier</button><button class="quiet" disabled=${index === draft.holes.length - 1} onClick=${() => shift(1)}>Play later</button>
          <button class="danger" disabled=${draft.holes.length === 1} onClick=${removeHole}>Delete hole</button></div></section>
      <section class="panel"><h2>Scenery</h2><p>Add a piece, then drag it into place.</p>
        <div class="row">${Object.entries(SCENERY).map(([kind, label]) => html`<button key=${kind} class="quiet" onClick=${() => {
          setFeature(draft.features.length);
          edit((d) => ({ features: [...d.features, { kind, x: 500, y: Math.round(d.height / 2), size: kind === 'water' ? 90 : kind === 'trees' ? 60 : 42 }] }));
        }}>${label}</button>`)}</div>
        ${draft.features[feature] && html`<label>Size of the selected ${SCENERY[draft.features[feature].kind].toLowerCase()}<input type="range" min="15" max="250" value=${draft.features[feature].size} onInput=${(e) => editFeature({ size: Number(e.target.value) })}/></label>
          <button class="danger" onClick=${() => { edit((d) => ({ features: d.features.filter((_, i) => i !== feature) })); setFeature(null); }}>Delete it</button>`}</section>
      <section class="panel"><h2>Your own map</h2><p>Use a satellite screenshot, a photo or a drawing as the background, then drag the holes to match.</p>
        <label class="button quiet">Choose an image<input type="file" accept="image/png,image/jpeg,image/webp" class="hidden-file" onChange=${upload}/></label>
        ${data.map.image && html`<button class="quiet" onClick=${() => act('DELETE', `/api/tournaments/${data.id}/image`, undefined, 'Back to the drawn map')}>Go back to the drawn map</button>`}</section>
    </aside></div>`;
}
