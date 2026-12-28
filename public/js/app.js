import { html, render, useEffect, useRef, useState } from '../vendor/preact.js';
import { useStore, start, openTournament, updateApp } from './store.js';
import { Disc, Icon } from './art.js';
import { Welcome } from './views/welcome.js';
import { Board } from './views/board.js';
import { Score } from './views/score.js';
import { MapPage } from './views/map.js';
import { Comps } from './views/comps.js';
import { Me } from './views/me.js';
import { Organise } from './views/organise.js';

const TABS = [
  ['', 'board', 'Leaderboard', Board],
  ['score', 'score', 'Score', Score],
  ['map', 'map', 'Course', MapPage],
  ['comps', 'comps', 'Comps', Comps],
];
const PAGES = { me: Me, organise: Organise, ...Object.fromEntries(TABS.map(([path, , , page]) => [path, page])) };

const readRoute = () => decodeURIComponent(location.hash.replace(/^#\/?/, '')).split('/');

function App() {
  const store = useStore();
  const [route, setRoute] = useState(readRoute);
  useEffect(() => {
    const onHash = () => { setRoute(readRoute()); scrollTo(0, 0); };
    addEventListener('hashchange', onHash);
    start();
    return () => removeEventListener('hashchange', onHash);
  }, []);
  const { data, auth } = store;
  useEffect(() => { if (data) document.title = `${data.event.name} · Frolf`; }, [data?.event.name]);

  if (auth === 'loading') return null;
  if (auth === 'out' || !data) return html`<${UpdateNotice} ...${store}/><${Welcome} code=${route[0] === 'join' ? route[1] : ''} online=${store.online}/><${Overlays} ...${store}/>`;

  const page = route[0] === 'join' ? '' : route[0];
  const Page = PAGES[page] ?? Board;
  const me = data.users.find((u) => u.id === data.me);
  return html`
    <header class="bar">
      <a class="brand" href="#/">Frolf</a>
      ${data.tournaments.length > 1
        ? html`<select class="switch" aria-label="Tournament" value=${data.id} onChange=${(e) => openTournament(Number(e.target.value))}>
            ${data.tournaments.toSorted((a, b) => (b.date || '9999').localeCompare(a.date || '9999') || b.id - a.id)
              .map((t) => html`<option key=${t.id} value=${t.id}>${t.name}${t.date ? ` (${t.date.slice(0, 4)})` : ''}</option>`)}
          </select>`
        : html`<span class="switch-off">${data.event.name}</span>`}
      <nav class="tabs" aria-label="Main">
        ${TABS.map(([path, icon, label]) => html`<a key=${path} href=${`#/${path}`} aria-current=${page === path ? 'page' : undefined}><${Icon} name=${icon}/><span>${label}</span></a>`)}
      </nav>
      <a class="me" href="#/me" aria-label=${`${me.name}, your account`}><${Disc} ...${me} size=${38}/></a>
    </header>
    <${UpdateNotice} ...${store}/>
    ${(!store.online || store.outbox.length > 0) && html`<p class="offline" role="status">
      ${store.outbox.length > 0
        ? `${store.outbox.length} ${store.outbox.length === 1 ? 'change is' : 'changes are'} saved on this phone and will send when you have signal.`
        : 'No connection. Showing the last scores we had.'}</p>`}
    <main class=${`page-${page || 'board'}`}><${Page} key=${`${data.id}-${page}`} data=${data} me=${me} route=${route.slice(1)}/></main>
    <${Overlays} ...${store}/>`;
}

function UpdateNotice({ outdated, online }) {
  const [busy, setBusy] = useState(false);
  if (!outdated || !online) return null;
  const update = async () => { setBusy(true); await updateApp(); setBusy(false); };
  return html`<div class="update" role="status"><span>You're using an old version of Frolf.</span>
    <button class="primary" disabled=${busy} onClick=${update}>${busy ? 'Updating' : 'Update now'}</button></div>`;
}

function Overlays({ toast, dialog }) {
  const ref = useRef();
  useEffect(() => { if (dialog && !ref.current.open) ref.current.showModal(); }, [dialog]);
  return html`
    <div class="toasts" aria-live="polite">${toast && html`<p class=${toast.bad ? 'toast bad' : 'toast'}>${toast.message}</p>`}</div>
    ${dialog && html`<dialog ref=${ref} aria-labelledby="ask" onCancel=${(e) => { e.preventDefault(); dialog.answer(false); }}>
      <h2 id="ask">${dialog.title}</h2>
      <p>${dialog.body}</p>
      <div class="row end">
        <button class="quiet" onClick=${() => dialog.answer(false)}>Cancel</button>
        <button class="danger" onClick=${() => dialog.answer(true)}>${dialog.action}</button>
      </div>
    </dialog>`}`;
}

render(html`<${App}/>`, document.getElementById('app'));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
