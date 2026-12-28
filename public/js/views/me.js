import { html, useState } from '../../vendor/preact.js';
import { act, logOut } from '../store.js';
import { COLORS, STAMPS, Disc } from '../art.js';

export function DiscPicker({ value, onChange }) {
  const { color, stamp } = value;
  const choice = (key, name, look) => html`<button type="button" key=${name} aria-pressed=${value[key] === name}
    aria-label=${`${name} ${key === 'color' ? 'disc' : 'stamp'}`} onClick=${() => onChange({ color, stamp, [key]: name })}><${Disc} ...${look} size=${40}/></button>`;
  return html`<fieldset class="picker"><legend>Your disc</legend>
    <div class="picker-big"><${Disc} color=${color} stamp=${stamp} size=${104}/></div>
    <div><div class="picks">${Object.keys(COLORS).map((c) => choice('color', c, { color: c, stamp }))}</div>
    <div class="picks">${STAMPS.map((s) => choice('stamp', s, { color, stamp: s }))}</div></div>
  </fieldset>`;
}

export function CardPicker({ value, onChange, label }) {
  return html`<select aria-label=${label} value=${value ?? ''} onChange=${(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
    <option value="">No card</option>${Array.from({ length: 12 }, (_, i) => html`<option key=${i} value=${i + 1}>Card ${i + 1}</option>`)}
  </select>`;
}

export function Me({ data, me }) {
  const [form, setForm] = useState({ name: me.name, color: me.color, stamp: me.stamp });
  const [pass, setPass] = useState({ current: '', next: '' });
  return html`<div class="narrow stack">
    <h1>${me.name}</h1>
    ${me.admin && html`<a class="button primary" href="#/organise">Organise tournaments, players and the course</a>`}
    <form class="panel" onSubmit=${(e) => { e.preventDefault(); act('PATCH', '/api/me', form, 'Saved'); }}>
      <label>Name<input value=${form.name} maxlength="24" required onInput=${(e) => setForm({ ...form, name: e.target.value })}/></label>
      <${DiscPicker} value=${form} onChange=${(look) => setForm({ ...form, ...look })}/>
      <button class="primary">Save</button>
    </form>
    ${data.event.status !== 'finished' && html`<section class="panel">
      <h2>Your card</h2>
      <p>Everyone on the same card can keep score for each other.</p>
      <${CardPicker} label="Your card" value=${me.card} onChange=${(card) => act('PUT', `/api/tournaments/${data.id}/me`, { card }, 'Saved')}/>
    </section>`}
    <form class="panel" onSubmit=${async (e) => {
      e.preventDefault();
      if (await act('POST', '/api/me/password', pass, 'Password changed')) setPass({ current: '', next: '' });
    }}>
      <h2>Change password</h2>
      <label>Current password<input type="password" autocomplete="current-password" required value=${pass.current} onInput=${(e) => setPass({ ...pass, current: e.target.value })}/></label>
      <label>New password<input type="password" autocomplete="new-password" minlength="6" required value=${pass.next} onInput=${(e) => setPass({ ...pass, next: e.target.value })}/></label>
      <button class="quiet">Change password</button>
    </form>
    <button class="quiet" onClick=${logOut}>Log out</button>
  </div>`;
}
