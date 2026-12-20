/* Every word to the server goes through here. On GitHub Pages the page and the server have different addresses.
   Many browsers block cookies between two addresses, so the page shows a pass itself. It gets the pass
   for the code in the invite link, and keeps it in this browser.

   There can be two servers: first Kimia's own computer, which is not always on, and then the one at Google,
   which does not answer everywhere. The page uses the first one that lets it in. */

const PASS = 'twice-told pass';
const CODE = 'twice-told invite';

const servers = () => (document.body.dataset.server ?? '').split(' ').filter(Boolean);
const PATIENCE = 8000; // how long to wait for a server when there is another one to ask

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

let here = ''; // the server that let us in
let pass = '';
let code = '';
let asking = null;

function post(server, path, body, signal) {
  const headers = { 'Content-Type': 'application/json' };
  if (pass) headers.Authorization = `Bearer ${pass}`;
  return fetch(server + path, { method: 'POST', headers, body: JSON.stringify(body), signal });
}

export async function send(path, body) {
  try {
    return await post(here, path, body);
  } catch (e) {
    asking = null; // this server is gone: look for one again next time
    throw e;
  }
}

async function knock() {
  if (!servers().length) return 'open'; // the server gave us this page, so it already let us in
  code ||= window.invite || kept.get(CODE);
  pass ||= kept.get(PASS);
  if (!code && !pass) return 'closed';
  kept.set(CODE, code); // so that a reload before the answer does not lose the invite
  let answer = 'offline';
  for (const [i, server] of servers().entries()) {
    const last = i === servers().length - 1; // it may need time to wake up, so it gets all the time
    answer = await ask(server, last ? undefined : AbortSignal.timeout?.(PATIENCE));
    if (answer === 'open' || answer === 'closed') break;
  }
  if (answer !== 'open' && answer !== 'closed') return answer;
  if (answer === 'closed') pass = '';
  code = window.invite = '';
  kept.set(CODE, '');
  kept.set(PASS, pass);
  return answer;
}

async function ask(server, signal) {
  try {
    const reply = await post(server, '/api/join', { code }, signal);
    if (!reply.ok) return reply.status === 403 ? 'closed' : 'broken';
    pass = (await reply.json()).pass;
    here = server;
    return 'open';
  } catch {
    return 'offline';
  }
}

// May this browser search? The question also wakes the server, while the person is still writing.
export function enter() {
  asking ??= knock().then(answer => {
    if (answer === 'offline' || answer === 'broken') asking = null; // ask again next time
    return answer;
  });
  return asking;
}
