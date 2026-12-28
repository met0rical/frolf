import { html, useEffect, useState } from '../../vendor/preact.js';
import { act, ask, openTournament } from '../store.js';
import { Disc } from '../art.js';
import { CardPicker } from './me.js';
import { CourseEditor } from './course-editor.js';

const TABS = { tournaments: ['Tournaments', Tournaments], settings: ['Settings', Settings], players: ['Players', Players], course: ['Course', CourseEditor] };
const STATUS = { upcoming: 'Not started', live: 'Live', finished: 'Finished' };

export function Organise({ data, me, route }) {
  if (!me.admin) return html`<p class="panel narrow">Only an organiser can open this page.</p>`;
  const tab = TABS[route[0]] ? route[0] : 'tournaments';
  const Tab = TABS[tab][1];
  return html`<h1>Organise</h1>
    <nav class="segments" aria-label="Organise">${Object.entries(TABS).map(([key, [label]]) => html`<a key=${key} href=${`#/organise/${key}`} aria-current=${tab === key ? 'page' : undefined}>${label}</a>`)}</nav>
    ${tab !== 'tournaments' && data.tournaments.length > 1 && html`<p class="note">You are changing <b>${data.event.name}</b>. Pick another tournament at the top of the page.</p>`}
    <${Tab} data=${data} me=${me}/>`;
}

function Tournaments({ data }) {
  const blank = { name: '', date: '', place: '', copyFrom: data.id, bringPlayers: true };
  const [form, setForm] = useState(blank);
  const field = (name) => ({ value: form[name], onInput: (e) => setForm({ ...form, [name]: e.target.value }) });
  const create = async (event) => {
    event.preventDefault();
    const result = await act('POST', '/api/tournaments', { ...form, copyFrom: Number(form.copyFrom) }, 'Tournament created');
    if (!result) return;
    setForm(blank);
    await openTournament(result.id);
    location.hash = '#/organise/settings';
  };
  const remove = async (t) => {
    if (!(await ask({ title: `Delete ${t.name}?`, body: 'Its scores, competition marks and course are deleted for good. Player logins stay.', action: 'Delete tournament' }))) return;
    if (await act('DELETE', `/api/tournaments/${t.id}`, undefined, 'Tournament deleted') && t.id === data.id) openTournament(data.current);
  };
  return html`<div class="two">
    <section class="panel"><h2>All tournaments</h2><p>Everyone lands on the main tournament when they open the site.</p>
      <ul class="rows">${data.tournaments.toSorted((a, b) => b.id - a.id).map((t) => html`<li key=${t.id}>
        <div class="grow"><b>${t.name}</b><small>${[t.date, STATUS[t.status]].filter(Boolean).join(' · ')}</small></div>
        ${t.id === data.current ? html`<i class="tag ctp">Main</i>` : html`
          <button class="quiet" onClick=${async () => { if (await act('POST', `/api/tournaments/${t.id}/current`, {}, `${t.name} is now the main tournament`)) openTournament(t.id); }}>Make main</button>
          <button class="danger" onClick=${() => remove(t)}>Delete</button>`}
      </li>`)}</ul></section>
    <form class="panel" onSubmit=${create}><h2>New tournament</h2>
      <label>Name<input ...${field('name')} required maxlength="40"/></label>
      <label>Date<input type="date" ...${field('date')}/></label>
      <label>Place<input ...${field('place')} maxlength="60"/></label>
      <label>Copy the course from<select value=${form.copyFrom} onChange=${(e) => setForm({ ...form, copyFrom: e.target.value })}>${data.tournaments.map((t) => html`<option key=${t.id} value=${t.id}>${t.name}</option>`)}</select></label>
      <label class="check"><input type="checkbox" checked=${form.bringPlayers} onChange=${(e) => setForm({ ...form, bringPlayers: e.target.checked })}/>Bring its players too</label>
      <button class="primary">Create tournament</button></form>
  </div>`;
}

function Settings({ data }) {
  const [form, setForm] = useState(data.event);
  useEffect(() => setForm(data.event), [JSON.stringify(data.event)]);
  const field = (name) => ({ value: form[name], onInput: (e) => setForm({ ...form, [name]: e.target.value }) });
  const select = (name, options) => html`<select value=${form[name]} onChange=${(e) => setForm({ ...form, [name]: typeof form[name] === 'number' ? Number(e.target.value) : e.target.value })}>
    ${options.map(([value, label]) => html`<option key=${value} value=${value}>${label}</option>`)}</select>`;
  const upTo = (n) => Array.from({ length: n }, (_, i) => [i + 1, i + 1]);
  const setStatus = (status) => act('PATCH', `/api/tournaments/${data.id}`, { status }, 'Saved');
  const clear = async () => {
    if (await ask({ title: 'Clear every score?', body: `All scores and competition marks in ${data.event.name} are deleted for good. Players and the course stay.`, action: 'Clear scores' })) {
      act('DELETE', `/api/tournaments/${data.id}/scores`, undefined, 'Scores cleared');
    }
  };
  return html`<div class="two">
    <form class="panel" onSubmit=${(e) => {
      e.preventDefault();
      const { status, ...details } = form;
      act('PATCH', `/api/tournaments/${data.id}`, details, 'Saved');
    }}>
      <h2>Details</h2>
      <label>Name<input ...${field('name')} required maxlength="40"/></label>
      <label>Date<input type="date" ...${field('date')}/></label>
      <label>Place<input ...${field('place')} maxlength="60"/></label>
      <div class="row"><label>Rounds${select('rounds', upTo(6))}</label><label>Playing now${select('currentRound', upTo(form.rounds).map(([v]) => [v, `Round ${v}`]))}</label>
        <label>Distances${select('units', [['ft', 'Feet'], ['m', 'Metres']])}</label></div>
      <button class="primary">Save details</button></form>
    <div class="stack">
      <section class="panel"><h2>Scoring</h2><p>Players can enter scores only while the tournament is live. Finishing it shows the final results.</p>
        <div class="segments" role="group" aria-label="Status">${Object.entries(STATUS).map(([key, label]) => html`<button key=${key} aria-pressed=${data.event.status === key} onClick=${() => setStatus(key)}>${label}</button>`)}</div></section>
      <section class="panel"><h2>Start over</h2><p>Handy after a test run.</p><button class="danger" onClick=${clear}>Clear every score</button></section>
    </div></div>`;
}

function Players({ data, me }) {
  const [name, setName] = useState('');
  const link = `${location.origin}/#/join/${data.joinCode}`;
  const base = `/api/tournaments/${data.id}/players`;
  const add = async (event) => {
    event.preventDefault();
    if (await act('POST', '/api/users', { name, tournamentId: data.id }, `${name} added`)) setName('');
  };
  const confirmThen = async (question, method, path, done) => { if (await ask(question)) act(method, path, undefined, done); };
  const row = (u) => html`<li key=${u.id}>
    <${Disc} ...${u} size=${38}/><div class="grow"><b>${u.name}</b><small>${[u.admin && 'Organiser', !u.hasLogin && 'No login, scored by others'].filter(Boolean).join(' · ')}</small></div>
    ${u.playing ? html`<${CardPicker} label=${`${u.name}'s card`} value=${u.card} onChange=${(card) => act('PUT', `${base}/${u.id}`, { card })}/>`
      : html`<button class="quiet" onClick=${() => act('PUT', `${base}/${u.id}`, { card: null }, `${u.name} added`)}>Add to tournament</button>`}
    <details><summary>More</summary><div class="menu">
      ${u.playing && html`<a class="button quiet" href=${`#/score/${u.id}`}>Edit scores</a>
        <button class="quiet" onClick=${() => confirmThen({ title: `Clear ${u.name}'s scores?`, body: `Every score and competition mark they have in ${data.event.name} is deleted for good.`, action: 'Clear scores' }, 'DELETE', `${base}/${u.id}/scores`, 'Scores cleared')}>Clear their scores</button>
        <button class="quiet" onClick=${() => confirmThen({ title: `Take ${u.name} out of this tournament?`, body: `Their scores in ${data.event.name} are deleted for good. Their login and other tournaments stay.`, action: 'Take out' }, 'DELETE', `${base}/${u.id}`, `${u.name} removed`)}>Take out of this tournament</button>`}
      ${u.id !== me.id && html`
        ${u.hasLogin && html`<button class="quiet" onClick=${() => act('PATCH', `/api/users/${u.id}`, { admin: !u.admin }, 'Saved')}>${u.admin ? 'Remove as organiser' : 'Make organiser'}</button>`}
        <${NewPassword} user=${u}/>
        <button class="danger" onClick=${() => confirmThen({ title: `Delete ${u.name} completely?`, body: 'Their login and their scores in every tournament, past ones included, are deleted for good.', action: 'Delete person' }, 'DELETE', `/api/users/${u.id}`, `${u.name} deleted`)}>Delete person</button>`}
    </div></details></li>`;
  const playing = data.users.filter((u) => u.playing);
  const others = data.users.filter((u) => !u.playing);
  return html`<div class="two">
    <section class="panel"><h2>Players (${playing.length})</h2><p>People on the same card can score for each other.</p><ul class="rows">${playing.map(row)}</ul>
      ${others.length > 0 && html`<h2>Not in this tournament</h2><ul class="rows">${others.map(row)}</ul>`}</section>
    <div class="stack">
      <section class="panel"><h2>Invite friends</h2><p>Send them this link, or tell them the code.</p><p class="code">${data.joinCode}</p>
        <input readonly aria-label="Invite link" value=${link} onFocus=${(e) => e.target.select()}/>
        <button class="quiet" onClick=${() => act('POST', '/api/join-code', {}, 'The old code no longer works')}>Make a new code</button></section>
      <form class="panel" onSubmit=${add}><h2>Add someone without a login</h2><p>For anyone playing without a phone. Someone on their card keeps their score.</p>
        <label>Name<input value=${name} required maxlength="24" onInput=${(e) => setName(e.target.value)}/></label><button class="primary">Add player</button></form>
    </div></div>`;
}

function NewPassword({ user }) {
  const [password, setPassword] = useState('');
  return html`<form class="inline" onSubmit=${async (e) => {
    e.preventDefault();
    if (await act('POST', `/api/users/${user.id}/password`, { password }, `Password set for ${user.name}`)) setPassword('');
  }}><input aria-label=${`New password for ${user.name}`} placeholder="New password" minlength="6" required autocomplete="off" value=${password} onInput=${(e) => setPassword(e.target.value)}/><button class="quiet">Set</button></form>`;
}
