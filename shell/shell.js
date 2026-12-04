// App shell (jury-owned). One tab per folder under teams/; the active tab's page runs in an iframe
// with mic access. Only the active tab is loaded, so switching tabs releases the previous tab's microphone.
const TAB_LIST = window.TABS; // from shell/tabs.js
const frame = document.getElementById('frame');
const tabs = document.getElementById('tabs');
const versionEl = document.getElementById('version');
const direct = document.getElementById('direct');
let version = null;

// Cache-bust each tab with its own commit, so a team's new version shows as soon as it is deployed.
function bust(url, id) {
  const tv = version && version.teams && version.teams[id];
  return tv ? `${url}?v=${tv.sha}` : url;
}

function show(id) {
  const tab = TAB_LIST.find(t => t.id === id) || TAB_LIST[0];
  for (const b of tabs.children) b.setAttribute('aria-selected', String(b.dataset.id === tab.id));
  frame.src = 'about:blank';
  frame.src = bust(`teams/${tab.id}/index.html`, tab.id);
  direct.href = bust(`teams/${tab.id}/index.html`, tab.id);
  const tv = version && version.teams && version.teams[tab.id];
  versionEl.textContent = tv ? `${tab.name}: versio ${tv.sha} · klo ${new Date(tv.date).toLocaleTimeString('fi-FI', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Helsinki' })}` +
    (version.ref === 'final' ? ' · LOPULLINEN' : '') : `${tab.name}: versio –`;
  if (location.hash !== `#${tab.id}`) history.replaceState(null, '', `#${tab.id}`);
}

for (const t of TAB_LIST) {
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

// Tapping the heading folds the box so the tuner gets the whole screen; a new message unfolds it.
const msgBox = document.getElementById('messages');
let msgCount = 0;
msgBox.querySelector('h2').addEventListener('click', () => msgBox.classList.toggle('folded'));

async function refreshMessages() {
  try {
    const msgs = await loadJSON(window.MESSAGES);
    const list = document.getElementById('message-list');
    list.replaceChildren(...msgs.map(m => {
      const li = document.createElement('li');
      li.textContent = m.time ? `${m.time} – ${m.text}` : m.text;
      return li;
    }));
    msgBox.hidden = msgs.length === 0;
    if (msgs.length > msgCount) msgBox.classList.remove('folded');
    msgCount = msgs.length;
  } catch (e) { /* no messages yet */ }
}

(async () => {
  try { version = await loadJSON('version.json'); } catch (e) { /* local run: no version.json */ }
  show(location.hash.slice(1));
  refreshMessages();
  setInterval(refreshMessages, 30000);
})();
window.addEventListener('hashchange', () => show(location.hash.slice(1)));
