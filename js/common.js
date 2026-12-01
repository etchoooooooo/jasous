/* أدوات مشتركة بين الصفحات */
'use strict';

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function shuffle(a) {
  a = a.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

const pick = (a) => a[Math.floor(Math.random() * a.length)];

function randomCode() {
  const L = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // بلا I و O باش ما يتخلطوش
  let s = '';
  for (let i = 0; i < 4; i++) s += L[Math.floor(Math.random() * L.length)];
  return s;
}

const param = (n) => new URLSearchParams(location.search).get(n);

function fmtTime(sec) {
  sec = Math.max(0, Math.round(sec));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}

function hue(str) {
  let h = 0;
  for (const ch of String(str)) h = (h * 31 + ch.codePointAt(0)) % 360;
  return h;
}

function avatar(name) {
  const first = Array.from(String(name || '?').trim())[0] || '?';
  return `<span class="av" style="--h:${hue(name)}">${esc(first)}</span>`;
}

function catLabel(key) {
  if (key === 'random') return `${RANDOM_CATEGORY.emoji} ${RANDOM_CATEGORY.name}`;
  const c = window.CATEGORIES && CATEGORIES[key];
  return c ? `${c.emoji} ${c.name}` : '';
}

/* ── مقارنة تخمين الجاسوس مع الكلمة (متسامحة مع الهمزات والتاء المربوطة و"ال") ── */
function normAr(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[ً-ٰٟـ]/g, '')
    .replace(/[إأآٱ]/g, 'ا')
    .replace(/ى/g, 'ي')
    .replace(/ة/g, 'ه')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/[^ء-يa-z0-9\s]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => (w.length > 3 ? w.replace(/^(وال|بال|ال)/, '') : w))
    .join('');
}

function matchWord(guess, word) {
  const g = normAr(guess);
  if (!g) return false;
  const alts = (String(word).match(/\(([^)]+)\)/g) || []).map((x) => x.slice(1, -1));
  const variants = [word, String(word).replace(/\(.*?\)/g, ''), ...alts].map(normAr).filter(Boolean);
  return variants.some((v) => v === g || (g.length >= 4 && (v.includes(g) || g.includes(v))));
}

/* ── QR ── */
function renderQR(el, text) {
  try {
    if (window.qrcode) {
      const q = qrcode(0, 'M');
      q.addData(text);
      q.make();
      el.innerHTML = q.createSvgTag({ cellSize: 8, margin: 2, scalable: true });
      return;
    }
  } catch (e) { console.warn(e); }
  el.innerHTML = `<img alt="QR" src="https://api.qrserver.com/v1/create-qr-code/?size=400x400&margin=10&data=${encodeURIComponent(text)}">`;
}

/* ── Toast ── */
function toast(msg, type) {
  let box = $('#toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    document.body.appendChild(box);
  }
  const t = document.createElement('div');
  t.className = 'toast ' + (type || '');
  t.textContent = msg;
  box.appendChild(t);
  setTimeout(() => t.classList.add('bye'), 2800);
  setTimeout(() => t.remove(), 3300);
}

function modeBadge() {
  return window.DB && DB.mode === 'local'
    ? '<div class="mode-badge" title="config.js خاوي: كلشي كيتخزن فهاد المتصفح فقط">🧪 وضع تجريبي محلي</div>'
    : '';
}

function loadingHTML(msg) {
  return `<div class="loading"><div class="spinner"></div><div>${esc(msg || 'كنحمّلو…')}</div></div>`;
}

function errorHTML(e) {
  return `<div class="loading"><div style="font-size:3rem">⚠️</div><div>${esc(e && e.message ? e.message : e)}</div>
  <button class="btn" onclick="location.reload()">عاود جرب</button></div>`;
}

/* ── Confetti ── */
function confetti(n = 140) {
  const colors = ['#ff2e88', '#ffd23f', '#2de2e6', '#3ddc97', '#8b5cf6', '#ffffff'];
  for (let i = 0; i < n; i++) {
    const d = document.createElement('div');
    d.className = 'confetti';
    d.style.left = Math.random() * 100 + 'vw';
    d.style.background = pick(colors);
    d.style.animationDuration = 2.5 + Math.random() * 2.5 + 's';
    d.style.animationDelay = Math.random() * 0.8 + 's';
    d.style.transform = `rotate(${Math.random() * 360}deg)`;
    if (Math.random() > 0.5) d.style.borderRadius = '50%';
    document.body.appendChild(d);
    setTimeout(() => d.remove(), 6000);
  }
}

/* ── أصوات خفيفة بـ WebAudio (بلا ملفات) ── */
const Sound = (() => {
  let ctx = null;
  let muted = localStorage.getItem('imposter_muted') === '1';

  function ac() {
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  function tone(freq, dur = 0.15, type = 'sine', vol = 0.15, when = 0, slideTo = 0) {
    if (muted) return;
    try {
      const c = ac();
      const t = c.currentTime + when;
      const o = c.createOscillator();
      const g = c.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slideTo) o.frequency.exponentialRampToValueAtTime(slideTo, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(c.destination);
      o.start(t);
      o.stop(t + dur + 0.05);
    } catch (e) { /* ignore */ }
  }

  return {
    get muted() { return muted; },
    toggle() {
      muted = !muted;
      localStorage.setItem('imposter_muted', muted ? '1' : '0');
      return muted;
    },
    unlock() { try { ac(); } catch (e) { /* ignore */ } },
    join() { tone(660, 0.12, 'triangle', 0.18); tone(990, 0.16, 'triangle', 0.18, 0.09); },
    tick() { tone(1250, 0.05, 'square', 0.05); },
    vote() { tone(520, 0.08, 'sine', 0.14); tone(780, 0.1, 'sine', 0.1, 0.06); },
    start() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.18, 'triangle', 0.14, i * 0.08)); },
    drum() { for (let i = 0; i < 18; i++) tone(85 + (i % 2) * 15, 0.08, 'sawtooth', 0.04 + i * 0.006, i * 0.09); },
    reveal() { tone(220, 0.6, 'sawtooth', 0.12, 0, 70); tone(330, 0.7, 'square', 0.06, 0.04, 110); },
    win() { [523, 659, 784, 1047, 1319].forEach((f, i) => tone(f, 0.25, 'triangle', 0.15, i * 0.11)); },
    evil() { [392, 370, 349, 262].forEach((f, i) => tone(f, 0.3, 'sawtooth', 0.09, i * 0.2)); },
    buzz() { tone(160, 0.45, 'square', 0.1); },
    fanfare() {
      [[523, 0], [523, 0.15], [523, 0.3], [698, 0.45], [880, 0.75], [784, 1.0], [1047, 1.2]].forEach(([f, w]) => {
        tone(f, 0.3, 'triangle', 0.16, w); tone(f / 2, 0.3, 'sine', 0.08, w);
      });
    }
  };
})();
