// App shell (jury-owned). One tab per team; the active team's page runs in an iframe with mic access.
// Only the active tab is loaded, so switching tabs releases the previous team's microphone.
const TEAMS = window.TABS; // from shell/tabs.js
const frame = document.getElementById('frame');
const tabs = document.getElementById('tabs');
const versionEl = document.getElementById('version');
const direct = document.getElementById('direct');
let version = null;

function bust(url) { return version ? `${url}?v=${version.sha.slice(0, 7)}` : url; }

function show(id) {
  const team = TEAMS.find(t => t.id === id) || TEAMS[0];
  for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.id === team.id));
  frame.src = 'about:blank';
  frame.src = bust(`teams/${team.id}/index.html`);
  direct.href = bust(`teams/${team.id}/index.html`);
  const tv = version && version.teams && version.teams[team.id];
  versionEl.textContent = tv ? `${team.name}: versio ${tv.sha} · ${tv.date.slice(11, 16)}` +
    (version.ref === 'final' ? ' · LOPULLINEN' : '') : `${team.name}: versio –`;
  if (location.hash !== `#${team.id}`) history.replaceState(null, '', `#${team.id}`);
}

for (const t of TEAMS) {
  const b = document.createElement('button');
  b.textContent = t.name;
  b.dataset.id = t.id;
  b.setAttribute('role', 'tab');
  b.addEventListener('click', () => show(t.id));
  tabs.appendChild(b);
}

async function loadJSON(path) {
  const r = await fetch(`${path}?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(r.status);
  return r.json();
}

async function refreshMessages() {
  try {
    const msgs = await loadJSON('customer/messages.json');
    const list = document.getElementById('message-list');
    list.replaceChildren(...msgs.map(m => {
      const li = document.createElement('li');
      li.textContent = m.time ? `${m.time} – ${m.text}` : m.text;
      return li;
    }));
    document.getElementById('messages').hidden = msgs.length === 0;
  } catch (e) { /* no messages yet */ }
}

(async () => {
  try { version = await loadJSON('version.json'); } catch (e) { /* local run: no version.json */ }
  show(location.hash.slice(1));
  refreshMessages();
  setInterval(refreshMessages, 30000);
})();
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
