/* Every word to the server goes through here. On GitHub Pages the page and the server have different addresses.
   Many browsers block cookies between two addresses, so the page shows a pass itself. It gets the pass
   for the code in the invite link, and keeps it in this browser. */

const PASS = 'twice-told pass';
const CODE = 'twice-told invite';

const elsewhere = () => document.body.dataset.server ?? '';

// Some browsers refuse to keep anything. Then the invite link has to be opened again next time.
const kept = {
  get(name) {
    try {
      return localStorage.getItem(name) ?? '';
    } catch {
      return '';
    }
  },
  set(name, value) {
    try {
      if (value) localStorage.setItem(name, value);
      else localStorage.removeItem(name);
    } catch {
      // Nothing to do: the pass still works until the page closes.
    }
  },
};

let pass = '';
let code = '';
let asking = null;

export function send(path, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (pass) headers.Authorization = `Bearer ${pass}`;
  return fetch(elsewhere() + path, { method: 'POST', headers, body: JSON.stringify(body) });
}

async function knock() {
  if (!elsewhere()) return 'open'; // the server gave us this page, so it already let us in
  code ||= window.invite || kept.get(CODE);
  pass ||= kept.get(PASS);
  if (!code && !pass) return 'closed';
  kept.set(CODE, code); // so that a reload before the answer does not lose the invite
  let reply;
  try {
    reply = await send('/api/join', { code });
    if (reply.ok) pass = (await reply.json()).pass;
    else if (reply.status !== 403) return 'broken';
  } catch {
    return 'offline';
  }
  if (!reply.ok) pass = '';
  code = window.invite = '';
  kept.set(CODE, '');
  kept.set(PASS, pass);
  return pass ? 'open' : 'closed';
}

// May this browser search? The question also wakes the server, while the person is still writing.
export function enter() {
  asking ??= knock().then(answer => {
    if (answer === 'offline' || answer === 'broken') asking = null; // ask again next time
    return answer;
  });
  return asking;
}
