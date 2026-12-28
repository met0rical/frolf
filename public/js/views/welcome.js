import { html, useEffect, useState } from '../../vendor/preact.js';
import { api, refresh } from '../store.js';
import { Flight } from '../art.js';
import { DiscPicker } from './me.js';

export const longDate = (date) => date
  ? new Date(`${date}T12:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : '';

export function Welcome({ code, online }) {
  const [info, setInfo] = useState(null);
  const [joining, setJoining] = useState(!!code);
  const [form, setForm] = useState({ code, name: '', password: '', color: 'tangerine', stamp: 'burst' });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    api('GET', '/api/welcome').then((w) => { setInfo(w); if (w.firstRun) setJoining(true); }).catch(() => {});
  }, [online]);
  const field = (name) => ({ value: form[name], onInput: (e) => setForm({ ...form, [name]: e.target.value }), required: true });

  const submit = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('POST', joining ? '/api/signup' : '/api/login', form);
      if (location.hash.startsWith('#/join')) history.replaceState(null, '', '#/');
      await refresh();
    } catch (problem) {
      setError(problem.status ? problem.message : 'No connection. Try again when you have signal.');
      setBusy(false);
    }
  };

  return html`<div class="welcome">
    <div class="hero">
      <div><p class="hero-brand">Frolf</p><h1>${info?.name ?? 'Disc golf day'}</h1>
      <p class="when"><span>${longDate(info?.date)}</span><span>${info?.place}</span></p></div>
      <${Flight}/>
    </div>
    <form class="panel" onSubmit=${submit}>
      <h2>${joining ? 'Join the tournament' : 'Log in'}</h2>
      ${info?.firstRun && html`<p class="note">You are the first one here, so you will be the organiser. The join code is in the container's log.</p>`}
      ${joining && html`<label>Join code<input ...${field('code')} autocomplete="off" autocapitalize="characters" spellcheck=${false} maxlength="20"/></label>`}
      <label>Your name<input ...${field('name')} autocomplete="username" maxlength="24"/></label>
      <label>Password<input ...${field('password')} type="password" minlength=${joining ? 6 : undefined} autocomplete=${joining ? 'new-password' : 'current-password'}/></label>
      ${joining && html`<${DiscPicker} value=${form} onChange=${(look) => setForm({ ...form, ...look })}/>`}
      ${error && html`<p class="error" role="alert">${error}</p>`}
      <button class="primary" disabled=${busy}>${joining ? 'Join' : 'Log in'}</button>
      ${!info?.firstRun && html`<button type="button" class="link" onClick=${() => { setJoining(!joining); setError(''); }}>
        ${joining ? 'I already have a login' : 'I have a join code'}</button>`}
    </form>
  </div>`;
}
