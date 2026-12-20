/* The card to share: the library above, the scene below. */

import { clamp, noise } from '../math.js';
import { $, currentStory, state } from '../state.js';
import { canvas, getGrain, star } from '../render/brush.js';
import { drawFriends, halo } from '../render/draw-scene.js';
import { rightToLeft } from '../render/glass.js';
import { H, W, getRoom } from '../render/library.js';
import { getQueue, setQueue } from '../render/stage-gl.js';
import { placeName } from './results-book.js';
import { click, problem, track } from './track.js';

export const SHAPES = { post: [1080, 1350], story: [1080, 1920], wide: [1200, 675] };
export const SERIF = 'Amiri,"Iowan Old Style",Palatino,serif';
export const UI = 'Vazirmatn,system-ui,sans-serif';

let card = { lines: [], at: 0 };
let cardFile = null;

// The model's quote comes first. The others, and all of them when there is no quote, are the
// sentences that share the most words with the reason and the story.
export function bestLines(r, story = currentStory().story) {
  const parts = [];
  for (const p of r.text.replace(/_/g, '').replace(/\s+/g, ' ').match(/[^.!?]+[.!?]+["'\u201d\u2019)]*\s*/g) || [r.text]) {
    if (parts.length && /\b(Mr|Mrs|Dr|St|Ms)\.\s*$/.test(parts.at(-1))) parts[parts.length - 1] += p;
    else parts.push(p);
  }
  const key = s => (s.toLowerCase().match(/[a-z]{4,}/g) || []).map(w => w.slice(0, 5));
  const want = new Set(key(r.reason + ' ' + story));
  const all = [];
  for (let i = 0; i < parts.length; i++) {
    for (let k = 1; k < 5 && i + k <= parts.length; k++) {
      const s = parts.slice(i, i + k).join('').trim();
      if (s.length < 70 || s.length > 230) continue;
      all.push({ i, k, s, v: new Set(key(s).filter(w => want.has(w))).size / Math.pow(s.length, 0.3) });
    }
  }
  const best = [];
  for (const a of all.sort((p, q) => q.v - p.v)) {
    if (best.length < 6 && best.every(b => a.i >= b.i + b.k || b.i >= a.i + a.k)) best.push(a);
  }
  const lines = best.map(b => b.s);
  if (r.quote) return [r.quote, ...lines.filter(s => !s.includes(r.quote) && !r.quote.includes(s))].slice(0, 6);
  return lines.length ? lines : [r.text.replace(/\s+/g, ' ').slice(0, 200).replace(/\s\S*$/, '') + ' \u2026'];
}

// The words as a quotation. Where someone speaks in them, the marks of the book stay, and only a
// mark that was cut off is added.
export function marked(quote) {
  const marks = quote.match(/["\u201c\u201d]/g) || [];
  if (!marks.length || marks.includes('"')) return '\u201c' + quote.replace(/^["\u201c]|["\u201d]$/g, '') + '\u201d';
  return (marks[0] === '\u201d' ? '\u201c' : '') + quote + (marks.at(-1) === '\u201c' ? '\u201d' : '');
}

export function wrap(g, text, width) {
  const rows = [''];
  for (const w of text.split(/\s+/)) {
    const t = rows.at(-1) ? rows.at(-1) + ' ' + w : w;
    if (g.measureText(t).width <= width) {
      rows[rows.length - 1] = t;
      continue;
    }
    if (rows.at(-1)) rows.push('');
    for (const ch of w) {
      if (g.measureText(rows.at(-1) + ch).width > width && rows.at(-1)) rows.push('');
      rows[rows.length - 1] += ch;
    }
  }
  return rows;
}

export function cardTagline(library = state.library) {
  return `Your life, in ${library.books} classic ${library.unit}`;
}

// A window into the library, with every friend in it. The paper shows around its torn edge.
export function paintView(g, x, y, w, h, cx, cy, z) {
  const q = 4;
  const ew = Math.ceil(w / q);
  const eh = Math.ceil(h / q);
  const torn = canvas(ew, eh);
  const tg = torn.getContext('2d');
  const d = tg.createImageData(ew, eh);
  const reach = Math.min(ew, eh) * 0.055;

  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.translate(x + w / 2 - cx * z, y + h / 2 - cy * z);
  g.scale(z, z);
  g.drawImage(getRoom(), 0, 0, W, H);

  const keep = [state.T, state.playing, state.lights, getQueue()];
  state.T = 0.5;
  state.playing = false;
  state.lights = [];
  setQueue([]);
  drawFriends(g, 0);
  halo(g, 1266, 917, 90, 0.3);
  [state.T, state.playing, state.lights] = keep;
  setQueue(keep[3]);
  g.restore();

  for (let b = 0; b < eh; b++) {
    for (let a = 0; a < ew; a++) {
      const m = Math.min(a, b, ew - 1 - a, eh - 1 - b);
      const v = m / reach - 0.1 - noise(a / 13, b / 13, 4) * 0.75 - noise(a / 4, b / 4, 6) * 0.32;
      const i = (b * ew + a) * 4;
      d.data[i] = 246;
      d.data[i + 1] = 233;
      d.data[i + 2] = 205;
      d.data[i + 3] = 255 * (1 - clamp(v * 2.6));
    }
  }
  tg.putImageData(d, 0, 0);
  g.drawImage(torn, x, y, w, h);
}

export function paintCard(shape, r, quote, mine) {
  const [w, h] = SHAPES[shape];
  const cv = $('#card');
  const g = cv.getContext('2d');
  cv.width = w;
  cv.height = h;
  g.fillStyle = '#f6e9cd';
  g.fillRect(0, 0, w, h);

  const textBox =
    shape === 'wide'
      ? [610, 52, 530, 571]
      : shape === 'story'
        ? [110, mine ? 880 : 1000, 860, mine ? 760 : 640]
        : [96, mine ? 520 : 640, 888, mine ? 760 : 640];

  if (shape === 'wide') paintView(g, 8, 8, 580, h - 16, 1205, 905, 1.06);
  else if (shape === 'story') paintView(g, 10, 10, w - 20, mine ? 850 : 970, 1215, mine ? 835 : 800, 1.0);
  else paintView(g, 10, 10, w - 20, mine ? 490 : 610, 1225, mine ? 960 : 920, 1.02);

  g.save();
  g.globalCompositeOperation = 'multiply';
  g.fillStyle = g.createPattern(getGrain(), 'repeat');
  g.globalAlpha = 0.5;
  g.fillRect(0, 0, w, h);
  g.restore();

  const [x, y, bw, bh] = textBox;
  const big = shape === 'wide' ? 0.74 : shape === 'story' ? 1.2 : 1.06;
  const place = `${r.author}, ${placeName(r.place)}`;
  const parts = [];

  if (mine) {
    const s = currentStory().story;
    const cutAt = 230;
    parts.push(
      { t: 'My story', s: 31, c: '#9c3f27', f: UI, b: 500, after: 8 },
      {
        t: [...s].length > cutAt ? [...s].slice(0, cutAt).join('').replace(/\s\S*$/, '') + ' \u2026' : s,
        s: 38,
        c: '#4a2c1c',
        f: SERIF,
        lh: 1.3,
        after: 40,
      },
      { t: 'A book that already told it', s: 31, c: '#9c3f27', f: UI, b: 500, after: 8 },
    );
  } else {
    parts.push({ t: 'A book already told my story', s: 34, c: '#9c3f27', f: UI, b: 500, after: 16 });
  }
  parts.push(
    { t: marked(quote), s: mine ? 42 : 52, c: '#4a2c1c', f: SERIF, lh: 1.26, after: 26 },
    { t: r.title, s: mine ? 40 : 46, c: '#4d3675', f: SERIF, b: 700, lh: 1.12, after: 6 },
    { t: place, s: 30, c: '#6b4d38', f: UI, lh: 1.4, after: 0 },
  );

  let z = big;
  let rows;
  let tall;
  for (;; z *= 0.96) {
    rows = [];
    tall = 0;
    for (const p of parts) {
      const s = p.s * z;
      g.font = `${p.b || 400} ${s}px ${p.f}`;
      for (const t of wrap(g, p.t, bw)) {
        rows.push([t, g.font, p.c, tall + s, rightToLeft(p.t)]);
        tall += s * (p.lh || 1.25);
      }
      tall += p.after * z;
    }
    if (tall <= bh || z < 0.35) break;
  }

  const y0 = y + ((bh - tall) / 2) * (shape === 'wide' ? 0.8 : 0.7);
  g.textBaseline = 'alphabetic';
  for (const [t, font, col, dy, rtl] of rows) {
    g.font = font;
    g.fillStyle = col;
    g.direction = rtl ? 'rtl' : 'ltr';
    g.textAlign = rtl ? 'right' : 'left';
    g.fillText(t, rtl ? x + bw : x, y0 + dy);
  }

  // The name, small, at the end.
  const fy = shape === 'story' ? h - 190 : h - (shape === 'wide' ? 42 : 52);
  const u = shape === 'wide' ? 0.8 : 1;
  g.direction = 'ltr';
  g.textAlign = 'left';
  star(g, x + 13 * u, fy - 10 * u, 15 * u, '#d99a2b');
  g.fillStyle = '#4a2c1c';
  g.font = `700 ${34 * u}px ${SERIF}`;
  g.fillText('Twice Told', x + 40 * u, fy);
  const tw = g.measureText('Twice Told').width;
  g.fillStyle = '#6b4d38';
  g.font = `400 ${23 * u}px ${UI}`;
  g.fillText(cardTagline(), x + 40 * u + tw + 18 * u, fy - 2);

  cv.setAttribute('aria-label', `Card: ${quote} ${r.title}, ${place}`);
}

export function refreshCard() {
  const r = currentStory().results[state.shown];
  paintCard($('[name=shape]:checked').value, r, card.lines[card.at], $('#mine').checked);
  $('#said').textContent = '';
  $('#line').hidden = card.lines.length < 2;
  // The file is made now, because a phone only opens its share sheet directly after a tap.
  cardFile = null;
  $('#card').toBlob(b => {
    cardFile = new File([b], 'twice-told.png', { type: 'image/png' });
    $('#send').hidden = !navigator.canShare?.({ files: [cardFile] });
  }, 'image/png');
}

export async function openShare() {
  card = { lines: bestLines(currentStory().results[state.shown]), at: 0 };
  $('#mine').checked = false;
  $('#share').showModal();
  refreshCard();
  await Promise.allSettled(
    ['400 40px Amiri', '700 40px Amiri', '400 30px Vazirmatn', '500 30px Vazirmatn'].map(f => document.fonts.load(f)),
  );
  if ($('#share').open) refreshCard();
}

export function shareText() {
  const r = currentStory().results[state.shown];
  return `A book already told my story: ${r.title} by ${r.author}. #TwiceTold`;
}

function savePicture() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(cardFile);
  a.download = 'twice-told.png';
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

export function initShare() {
  document.querySelectorAll('[name=shape],#mine').forEach(e => (e.onchange = () => {
    if (e.id === 'mine') click('my story on the card', { ticked: e.checked });
    else click('card shape', { shape: e.value });
    refreshCard();
  }));
  $('#line').onclick = () => {
    click('another line');
    card.at = (card.at + 1) % card.lines.length;
    refreshCard();
  };
  $('#send').onclick = async () => {
    if (!cardFile) return;
    try {
      await navigator.share({ files: [cardFile], text: shareText() });
      track('share', { how: 'share' });
    } catch (e) {
      if (e.name === 'AbortError') return; // the person changed their mind
      problem('share', { how: 'share', why: e.name });
      $('#said').textContent = 'Sharing did not open here. Save the picture instead.';
    }
  };
  $('#keep').onclick = () => {
    if (!cardFile) return;
    savePicture();
    track('share', { how: 'save' });
    $('#said').textContent = 'Saved. You can add it to a post on Instagram, X or anywhere else.';
  };
  // X cannot take a picture from a link, so the picture is copied and the person pastes it.
  $('#post').onclick = async () => {
    if (!cardFile) return;
    let copied = true;
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': cardFile })]);
    } catch (e) {
      problem('share', { how: 'copy', why: e?.name ?? 'unknown' });
      copied = false;
      savePicture();
    }
    $('#said').textContent = copied ? 'The picture is copied. Paste it into your post.' : 'The picture is saved. Add it to your post.';
    track('share', { how: 'x' });
    window.open('https://x.com/intent/post?text=' + encodeURIComponent(shareText()), '_blank', 'noopener');
  };
  $('#share .x').onclick = () => $('#share').close();
  $('#share').onclick = e => {
    if (e.target === $('#share')) $('#share').close();
  };
}
