/* Connects the page to the real search. Used only when the server says the page is live.
   The page draws every picture from T (seconds) and from K.S4, the moment the answer arrives.
   While we wait, that moment is far away. When the answer comes, it becomes "now". */

import { $, state } from '../state.js';
import { READ } from '../animation/timeline.js';
import { enter, send } from './server.js';
import { clearStory, hint, hush, longEnough } from './story-form.js';
import { click, problem, track } from './track.js';

export const FAR = 1e6;
// The page always fills in a first result, also when there is none to show.
export const EMPTY = { title: '', author: '', place: '', grade: 2, reason: ' ', text: '' };
export const WRONG = {
  blocked: 'The model that reads the scenes refused this story. Its filter is strict, and it can be wrong. You can try other words.',
  broken: 'The search did not work this time. Your story is still here, so you can try again.',
  offline: 'The library could not be reached. Check your connection, then try again.',
  full: 'The friends have read as many stories as they can today. Please come back tomorrow.',
  you: 'You have told many stories today. Please come back tomorrow.',
  closed: 'The library does not know this browser any more. Please open your invite link again.',
};
export const LIVE_NOTE = 'Google’s Gemini reads your story. I keep it for 6 months to improve the search, without your name.';

// Splits a stream of text chunks into complete NDJSON lines. Returns the parsed steps and the unfinished rest.
export function splitLines(rest, chunk) {
  const parts = (rest + chunk).split('\n');
  const left = parts.pop();
  return { steps: parts.map(p => JSON.parse(p)), rest: left };
}

// Reads every step from a search reply. A broken connection ends the same way as an answer that stops early.
export async function* readSteps(reply) {
  const lines = reply.body.pipeThrough(new TextDecoderStream()).getReader();
  for (let rest = ''; ;) {
    const { done, value } = await lines.read().catch(() => ({ done: true }));
    if (done) break;
    const out = splitLines(rest, value);
    rest = out.rest;
    yield* out.steps;
  }
}

// Why the server refused a story before it started to search.
export async function refusal(reply) {
  if (reply.status === 403) return 'closed';
  if (reply.status !== 429) return 'broken';
  const { detail } = await reply.json().catch(() => ({}));
  return detail === 'you' ? 'you' : 'full';
}

export const CLOSED = 'The friends only search for invited people for now. If you have an invite link, please open it again.';

const examples = () => state.data.stories.filter(s => s.name).map(s => s.story.trim());

export function initLive(page, sendImpl = send) {
  const slot = state.data.stories.length;
  const live = state.live;
  let asked = 0; // when the search began
  let leaving = false;
  const seconds = () => Math.round((performance.now() - asked) / 1000);
  live.active = true;

  const setEnding = value => {
    $('#ending').value = value;
  };

  // The bar moves the preview by hand, which makes no sense while a real search runs.
  document.body.classList.add('bare');
  $('#show').style.display = 'none';
  $('#play').disabled = true;
  $('.note p').textContent = LIVE_NOTE;
  $('#private').hidden = false;
  $('#unsaved').onchange = e => click('don’t keep mine', { ticked: e.target.checked });
  $('#help .x').onclick = () => offerHelp(false);
  clearStory();
  page.layout();
  let closed = false;
  enter().then(door => {
    closed = door === 'closed';
    if (closed && !$('#story').value) hint(CLOSED);
  });

  const offerHelp = yes => {
    $('#help').hidden = !yes;
  };

  function begin(story) {
    offerHelp(false);
    state.data.stories[slot] = { name: '', story, seconds: FAR, results: [EMPTY] };
    state.data.none = story;
    state.chosen = slot;
    state.own = '';
    live.busy = true;
    live.found = false;
    live.id = null;
    setEnding('found');
    state.T = 0;
    page.plan();
    page.start();
  }

  function answer(results, id = null) {
    track(results.length ? 'found' : 'nothing fits', { scenes: results.length, seconds: seconds() });
    const entry = state.data.stories[slot];
    // A moment later than now, so that what the friends are doing can end softly.
    entry.seconds = state.T + 0.8 - 1.5;
    entry.results = results.length ? results : [EMPTY];
    live.busy = false;
    live.id = id;
    setEnding(results.length ? 'found' : 'none');
    page.plan();
    page.fill();
  }

  function fail(why) {
    if (!leaving) problem('search', { why, seconds: seconds() });
    live.busy = false;
    setEnding('found');
    page.home();
    hint(WRONG[why] || WRONG.broken);
  }

  async function ask(story) {
    if (closed) {
      problem('search', { why: 'no invite' });
      hint(CLOSED);
      return;
    }
    const save = !$('#unsaved').checked;
    const kind = examples().includes(story) ? 'example' : 'own';
    asked = performance.now();
    begin(story);
    track('search', { saved: save, story: kind });
    const door = await enter(); // the server may still be waking up
    closed = door === 'closed';
    if (door !== 'open') return fail(door);
    let reply;
    try {
      reply = await sendImpl('/api/search', { story, save });
    } catch {
      return fail('offline');
    }
    if (!reply.ok) return fail(await refusal(reply));
    for await (const step of readSteps(reply)) {
      if (step.step === 'found') {
        state.data.stories[slot].books = step.books;
        live.found = true;
      }
      if (step.help) offerHelp(true);
      if (step.step === 'done') answer(step.results, step.id);
      if (step.step === 'failed') fail(step.why);
    }
    if (live.busy) fail('broken');
  }

  // The page moves T by at most 0.05 seconds a picture, so on a slow computer it falls behind the
  // real clock, and people would wait longer than the search takes. This adds the missing time.
  let before = performance.now();
  (function keepTime(now = before) {
    const late = Math.min((now - before) / 1000, 1) - 0.05;
    before = now;
    if (state.playing && late > 0) state.T = Math.min(state.K.END, state.T + late);
    // Nobody reads the twenty before they are really found.
    if (live.busy && !live.found && state.T > READ - 1) state.T = READ - 1;
    requestAnimationFrame(keepTime);
  })();

  addEventListener('pagehide', () => {
    if (live.busy) problem('left while waiting', { seconds: seconds() });
    leaving = true; // the browser now cuts the connection, which is not a failed search
  });
  addEventListener('pageshow', () => {
    leaving = false;
  });

  $('#ask').onsubmit = e => {
    e.preventDefault();
    if (live.busy || !longEnough()) return;
    hush();
    ask($('#story').value.trim());
  };

  return { ask, begin, answer, fail };
}
