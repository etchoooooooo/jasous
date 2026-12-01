/* شاشة الـHost — هي اللي كتسيّر اللعبة كاملة (الكاتب الوحيد ديال state) */
(function () {
  'use strict';

  const app = document.getElementById('app');
  const LS_ROOM = 'imposter_host_room';
  const DEFAULTS = { spies: 1, spiesAuto: true, duration: 120, rounds: 3, category: 'random', spyKnowsCategory: true };
  const GUESS_SECONDS = 45;
  const IN_ROUND = ['roles', 'discussion', 'voting', 'verdict', 'guess'];

  let code = null, room = null, secret = null;
  let view = null, viewKey = '';
  let knownPlayers = null;
  let lastTickSec = -1, autoFired = false, busy = false;

  /* ── helpers ── */
  const players = () => (room && room.players) || {};
  const kicked = () => (room && room.kicked) || {};
  const st = () => (room && room.state) || { phase: 'lobby', round: 0 };
  const settings = () => Object.assign({}, DEFAULTS, room && room.settings);
  const pname = (id) => (players()[id] && players()[id].name) || '(خرج)';
  const R = (p) => 'rooms/' + code + (p ? '/' + p : '');
  const activeIds = () => Object.keys(players())
    .filter((id) => !kicked()[id])
    .sort((a, b) => (players()[a].joinedAt || 0) - (players()[b].joinedAt || 0));
  const participants = () => (st().participants || []).filter((id) => players()[id]);
  const scoreOf = (id) => ((room && room.scores) || {})[id] || 0;
  const joinUrl = () => new URL('play.html?room=' + code, location.href).href;

  async function act(fn) {
    if (busy) return;
    busy = true;
    try { await fn(); }
    catch (e) { console.error(e); toast('وقع مشكل: ' + (e.message || e), 'error'); }
    finally { busy = false; }
  }

  async function loadSecret() {
    if (!secret || secret.round !== st().round) secret = await DB.get('secrets/' + code + '/_host');
    return secret || {};
  }

  /* ── boot ── */
  async function boot() {
    app.innerHTML = loadingHTML();
    try { await DB.init(); } catch (e) { app.innerHTML = errorHTML(e); return; }
    document.addEventListener('pointerdown', () => Sound.unlock(), { once: true });
    const saved = localStorage.getItem(LS_ROOM);
    if (saved) {
      try {
        const r = await DB.get('rooms/' + saved);
        if (r && r.hostUid === DB.uid && (!r.state || r.state.phase !== 'closed')) return attach(saved);
      } catch (e) { /* ignore */ }
    }
    renderWelcome();
  }

  function renderWelcome() {
    app.innerHTML = `
      <div class="welcome">
        <div class="logo-big float">🕵️</div>
        <h1 class="title-xl">الجاسوس</h1>
        <p class="lead">واحد فيكم ما عارفش الكلمة السرية… واش غادي تكتاشفوه؟</p>
        <button class="btn big" id="create">🎬 صاوب غرفة جديدة</button>
        <div class="welcome-links"><a href="admin.html">📋 لائحة المسجلين</a></div>
      </div>${modeBadge()}`;
    $('#create').onclick = () => act(createRoom);
  }

  async function createRoom() {
    let c = null;
    for (let i = 0; i < 15 && !c; i++) {
      const cand = randomCode();
      if (!(await DB.get('rooms/' + cand))) c = cand;
    }
    if (!c) throw new Error('ما لقيناش كود خاوي، عاود جرب');
    await DB.set('rooms/' + c, {
      hostUid: DB.uid, createdAt: Date.now(), settings: DEFAULTS, state: { phase: 'lobby', round: 0 }
    });
    Sound.start();
    await attach(c);
  }

  async function attach(c) {
    code = c;
    localStorage.setItem(LS_ROOM, c);
    try { secret = await DB.get('secrets/' + c + '/_host'); } catch (e) { secret = null; }
    renderShell();
    DB.on('rooms/' + c, (r) => {
      if (!r) { localStorage.removeItem(LS_ROOM); location.reload(); return; }
      room = r;
      onRoom();
    });
    setInterval(tick, 250);
  }

  /* ── shell ── */
  function renderShell() {
    app.innerHTML = `
      <header class="topbar">
        <div class="brand">🕵️ <b>الجاسوس</b></div>
        <div class="top-mid">
          <span class="code-chip">الكود: <b dir="ltr">${code}</b></span>
          <span class="round-chip" id="roundChip" hidden></span>
        </div>
        <div class="top-actions">
          <button class="icon-btn" id="btnPlayers" title="اللاعبين">👥 <span id="pc">0</span></button>
          <button class="icon-btn" id="btnSkip" title="دوز للجولة الجاية بلا نقط" hidden>⏭️ تخطّي الجولة</button>
          <button class="icon-btn" id="btnMute" title="الصوت">${Sound.muted ? '🔇' : '🔊'}</button>
          <button class="icon-btn" id="btnNew" title="سد هاد الغرفة وصاوب وحدة جديدة">✚ غرفة جديدة</button>
        </div>
      </header>
      <main id="stage" class="stage"></main>
      <div class="drawer-backdrop" id="backdrop"></div>
      <aside class="drawer" id="drawer">
        <div class="drawer-head"><h3>👥 اللاعبين</h3><button class="icon-btn" id="closeDrawer">✕</button></div>
        <div id="drawerList" class="drawer-list"></div>
      </aside>${modeBadge()}`;

    const toggleDrawer = (open) => document.body.classList.toggle('drawer-open', open);
    $('#btnPlayers').onclick = () => toggleDrawer(true);
    $('#closeDrawer').onclick = () => toggleDrawer(false);
    $('#backdrop').onclick = () => toggleDrawer(false);
    $('#btnMute').onclick = (e) => { e.currentTarget.textContent = Sound.toggle() ? '🔇' : '🔊'; };
    $('#btnSkip').onclick = skipRound;
    $('#btnNew').onclick = () => {
      if (!confirm('غادي تسدّ هاد الغرفة وتصاوب وحدة جديدة. متأكد؟')) return;
      act(async () => {
        await DB.update(R('state'), { phase: 'closed' });
        localStorage.removeItem(LS_ROOM);
        location.reload();
      });
    };
  }

  function updateTop() {
    const ids = activeIds();
    $('#pc').textContent = ids.length;
    const s = st();
    const chip = $('#roundChip');
    const showRound = s.round > 0 && s.phase !== 'lobby';
    chip.hidden = !showRound;
    if (showRound) chip.textContent = `الجولة ${s.round} / ${s.totalRounds}`;
    $('#btnSkip').hidden = !IN_ROUND.includes(s.phase);

    const parts = st().participants || [];
    $('#drawerList').innerHTML = ids.length ? ids.map((id) => `
      <div class="drow">
        ${avatar(pname(id))}
        <div class="dname">${esc(pname(id))}<small>${esc(players()[id].major || '')}${
          outs()[id] ? (outs()[id].reason === 'kick' ? ' · 🚫 محيّد حتى اللعبة الجاية' : ' · 🚪 تصوّت عليه، خارج حتى اللعبة الجاية')
          : parts.includes(id) || s.phase === 'lobby' ? '' : ' · كيتسنى الجولة الجاية'}</small></div>
        <span class="dscore">⭐ ${scoreOf(id)}</span>
        ${outs()[id]
          ? `<button class="mini" data-back="${id}">↩︎ رجّع</button>`
          : `<button class="mini danger" data-kick="${id}">حيّد</button>`}
      </div>`).join('') : '<p class="muted">ما كاين حتى لاعب.</p>';
    $$('[data-kick]', $('#drawerList')).forEach((b) => { b.onclick = () => kick(b.dataset.kick); });
    $$('[data-back]', $('#drawerList')).forEach((b) => { b.onclick = () => bringBack(b.dataset.back); });
  }

  /* ── on every DB change ── */
  function onRoom() {
    const ids = activeIds();
    if (knownPlayers && st().phase === 'lobby' && ids.some((id) => !knownPlayers.has(id))) Sound.join();
    knownPlayers = new Set(ids);

    // اقتراح 2 جواسيس أوتوماتيكياً إلا كانو كثر من 8
    const s = settings();
    if (st().phase === 'lobby' && s.spiesAuto) {
      const want = ids.length > 8 ? 2 : 1;
      if (s.spies !== want) DB.update(R('settings'), { spies: want });
    }

    const ph = VIEWS[st().phase] ? st().phase : 'lobby';
    const key = ph + ':' + (st().round || 0);
    if (key !== viewKey) {
      if (view && view.unmount) view.unmount();
      viewKey = key;
      view = VIEWS[ph];
      autoFired = false;
      lastTickSec = -1;
      const stage = $('#stage');
      stage.className = 'stage stage-' + ph;
      stage.innerHTML = '';
      view.mount(stage);
    }
    if (view.update) view.update();
    updateTop();
  }

  /* ── timer ── */
  const timerHTML = (big) => `
    <div class="timer ${big ? 'timer-big' : ''}" data-timer>
      <svg viewBox="0 0 120 120"><circle class="ring-bg" cx="60" cy="60" r="54"/><circle class="ring-fg" cx="60" cy="60" r="54"/></svg>
      <div class="t">0:00</div>
    </div>`;
  const RING = 2 * Math.PI * 54;

  function drawTimer(el, ms, total) {
    const frac = Math.max(0, Math.min(1, ms / total));
    el.querySelector('.ring-fg').style.strokeDashoffset = String(RING * (1 - frac));
    el.querySelector('.t').textContent = fmtTime(Math.ceil(ms / 1000));
    el.classList.toggle('danger', ms <= 10000);
  }

  function tick() {
    if (!room) return;
    const s = st();
    if ((s.phase === 'discussion' || s.phase === 'guess') && s.endsAt) {
      const ms = Math.max(0, s.endsAt - Date.now());
      const sec = Math.ceil(ms / 1000);
      $$('[data-timer]').forEach((el) => drawTimer(el, ms, (s.duration || 60) * 1000));
      if (sec <= 10 && sec > 0 && sec !== lastTickSec) { lastTickSec = sec; Sound.tick(); }
      if (ms <= 0 && !autoFired) {
        autoFired = true;
        Sound.buzz();
        act(s.phase === 'discussion' ? startVoting : finalize);
      }
      if (view && view.onTick) view.onTick(ms);
    }
  }

  /* ── actions ── */
  // خارج اللعبة (تصوّت عليه ولا تحيّد) حتى اللعبة الجاية
  const outs = () => (room && room.out) || {};
  const eligibleIds = (ignoreOut) => activeIds().filter((id) => ignoreOut || !outs()[id]);

  function kick(id) {
    const name = pname(id);
    const s = st();
    const inLobby = s.phase === 'lobby';
    if (!confirm(inLobby
      ? `تحيّد "${name}" من الغرفة؟ (يقدر يعاود يدخل)`
      : `تخرّج "${name}" من هاد اللعبة؟\nغادي يرجع فاللعبة الجاية، وتقدر ترجعو قبل من 👥.`)) return;
    act(async () => {
      const u = {};
      if (inLobby) {
        u['players/' + id] = null;          // ماشي حذر نهائي: يقدر يعاود يدخل
      } else {
        u['out/' + id] = { reason: 'kick', round: s.round || 0 };
        u['votes/' + id] = null;
        if ((s.participants || []).includes(id)) {
          u['state/participants'] = s.participants.filter((x) => x !== id);
          u['state/order'] = (s.order || []).filter((x) => x !== id);
        }
      }
      await DB.update(R(), u);
      toast(inLobby ? `تحيّد ${name}` : `${name} خرج حتى اللعبة الجاية`);
    });
  }

  function bringBack(id) {
    act(async () => {
      await DB.update(R(), { ['out/' + id]: null });
      toast(`${pname(id)} رجع للعبة (من الجولة الجاية) 👋`);
    });
  }

  async function startGame() {
    const ids = activeIds();
    if (ids.length < 3) { toast('خاص 3 لاعبين على الأقل باش تبدا اللعبة', 'error'); return; }
    const sc = {};
    ids.forEach((id) => { sc[id] = 0; });
    await DB.update(R(), { scores: sc, out: null });
    await startRound(1, true);
  }

  async function startRound(n, fresh) {
    const ids = eligibleIds(fresh);
    if (ids.length < 3) { toast('بقاو أقل من 3 لاعبين فاللعبة', 'error'); return; }
    const s = settings();
    const catKeys = Object.keys(CATEGORIES);
    const catKey = (s.category === 'random' || !CATEGORIES[s.category]) ? pick(catKeys) : s.category;
    const prev = await DB.get('secrets/' + code + '/_host').catch(() => null);
    const used = (prev && prev.used) || [];
    const pending = fresh ? {} : ((prev && prev.pending) || {});
    let pool = CATEGORIES[catKey].words.filter((w) => !used.includes(w));
    if (!pool.length) pool = CATEGORIES[catKey].words;
    const word = pick(pool);
    const nSpies = (s.spies >= 2 && ids.length >= 5) ? 2 : 1;
    const spies = shuffle(ids).slice(0, nSpies);
    const order = shuffle(ids);

    const sec = {};
    ids.forEach((id) => {
      sec[id] = spies.includes(id)
        ? { role: 'spy', round: n, category: s.spyKnowsCategory ? catKey : '' }
        : { role: 'civ', round: n, word, category: catKey };
    });
    secret = { round: n, word, category: catKey, spies, used: used.concat(word).slice(-300), pending };
    sec._host = secret;
    await DB.set('secrets/' + code, sec);
    await DB.update(R(), {
      votes: null, guesses: null, seen: null, result: null, final: null,
      state: {
        phase: 'roles', round: n, totalRounds: s.rounds, participants: ids, order,
        spyCount: nSpies, category: s.spyKnowsCategory ? catKey : ''
      }
    });
    Sound.start();
  }

  async function startDiscussion() {
    const d = settings().duration;
    await DB.update(R('state'), { phase: 'discussion', endsAt: Date.now() + d * 1000, duration: d });
    Sound.start();
  }

  async function startVoting() {
    if (st().phase !== 'discussion') return;
    await DB.update(R('state'), { phase: 'voting', endsAt: null });
    Sound.start();
  }

  async function endVoting() {
    const s = st();
    if (s.phase !== 'voting') return;
    const sec = await loadSecret();
    const parts = participants();
    const votes = room.votes || {};
    const tally = {};
    let voters = 0;
    parts.forEach((id) => {
      const v = votes[id];
      if (v && v.round === s.round && parts.includes(v.target) && v.target !== id) {
        tally[v.target] = (tally[v.target] || 0) + 1;
        voters++;
      }
    });
    const spies = (sec.spies || []).filter((id) => players()[id]);
    const N = Math.max(1, spies.length);
    const sorted = parts.map((id) => [id, tally[id] || 0]).sort((a, b) => b[1] - a[1]);
    const cutoff = sorted[N] ? sorted[N][1] : 0;
    // المتهمين: اللي خداو أكثر الأصوات بلا تعادل عند الحد → كيخرجو من اللعبة حتى اللعبة الجاية
    const accused = sorted.filter(([, c]) => c > 0 && c > cutoff).map((x) => x[0]);
    const caught = spies.filter((id) => accused.includes(id));
    const u = {
      // ⚠️ ما كنكتبوش لائحة الجواسيس: غير اللي تشدّو (caught) كيتعرفو
      result: { tally, accused, caught, spyCount: spies.length, voters, round: s.round },
      'state/phase': 'verdict'
    };
    accused.forEach((id) => { u['out/' + id] = { reason: 'vote', round: s.round }; });
    await DB.update(R(), u);
  }

  async function startGuess() {
    await DB.update(R('state'), { phase: 'guess', endsAt: Date.now() + GUESS_SECONDS * 1000, duration: GUESS_SECONDS });
  }

  async function finalize() {
    const s = st();
    if (!['verdict', 'guess'].includes(s.phase)) return;
    const sec = await loadSecret();
    const res = room.result || {};
    const caught = res.caught || [];
    const spies = sec.spies || [];
    const votes = room.votes || {};
    const guesses = room.guesses || {};
    // النقط اللي كتفضح جاسوس هرب كتتخبى وكتتزاد غير فالأخير (Podium)
    const now = {}, later = {};
    const add = (bag, id, n) => { if (players()[id]) bag[id] = (bag[id] || 0) + n; };

    participants().forEach((id) => {
      if (spies.includes(id)) return;
      const v = votes[id];
      if (v && v.round === s.round && spies.includes(v.target)) {
        add(caught.includes(v.target) ? now : later, id, 1);           // صوّت صح
      }
    });
    const guessResults = {};
    spies.forEach((id) => {
      if (!caught.includes(id)) { add(later, id, 3); return; }         // ما تشدّش (سر حتى للأخير)
      const g = guesses[id];
      const text = g && g.round === s.round ? String(g.text || '') : '';
      const ok = !!text && matchWord(text, sec.word);
      guessResults[id] = { text, correct: ok };
      if (ok) add(now, id, 2);                                         // تشدّ وخمّن صح
    });

    const escaped = spies.some((id) => !caught.includes(id));
    const pending = Object.assign({}, sec.pending || {});
    Object.keys(later).forEach((id) => { pending[id] = (pending[id] || 0) + later[id]; });
    secret = Object.assign({}, sec, { pending });
    await DB.set('secrets/' + code + '/_host/pending', pending);
    // كل لاعب كيشوف غير النقط ديالو فالتيليفون (خاص بيه)
    const pu = {};
    participants().forEach((id) => { pu[id + '/delta'] = (now[id] || 0) + (later[id] || 0); });
    await DB.update('secrets/' + code, pu);

    const u = {
      final: { word: sec.word, category: sec.category, guessResults, deltas: now, escaped, round: s.round },
      'state/phase': 'final',
      'state/endsAt': null
    };
    Object.keys(now).forEach((id) => { u['scores/' + id] = scoreOf(id) + now[id]; });
    await DB.update(R(), u);
  }

  async function toggleGuess(id) {
    const f = room.final || {};
    const g = (f.guessResults || {})[id];
    if (!g) return;
    const nc = !g.correct;
    const d = nc ? 2 : -2;
    const u = {};
    u['final/guessResults/' + id + '/correct'] = nc;
    u['final/deltas/' + id] = ((f.deltas || {})[id] || 0) + d;
    u['scores/' + id] = scoreOf(id) + d;
    await DB.update(R(), u);
    const cur = await DB.get('secrets/' + code + '/' + id + '/delta').catch(() => 0);
    await DB.set('secrets/' + code + '/' + id + '/delta', (cur || 0) + d);
  }

  const hasPending = () => Object.keys((secret && secret.pending) || {}).length > 0;

  async function nextRound() { await startRound(st().round + 1); }
  async function showScores() { await DB.update(R('state'), { phase: 'scores' }); }
  async function showPodium() {
    const sec = await DB.get('secrets/' + code + '/_host').catch(() => null);
    const pending = (sec && sec.pending) || {};
    const u = { 'state/phase': 'podium' };
    Object.keys(pending).forEach((id) => { if (players()[id]) u['scores/' + id] = scoreOf(id) + pending[id]; });
    await DB.update(R(), u);
    await DB.set('secrets/' + code + '/_host/pending', null);
    if (secret) secret.pending = {};
  }

  async function newGame() {
    await DB.remove('secrets/' + code);
    secret = null;
    await DB.update(R(), {
      scores: null, votes: null, guesses: null, seen: null, result: null, final: null, out: null,
      state: { phase: 'lobby', round: 0 }
    });
  }

  function skipRound() {
    const s = st();
    const last = s.round >= s.totalRounds || eligibleIds().length < 3;
    if (!confirm(last ? 'تسالي هاد الجولة بلا نقط وتدوز للترتيب؟' : 'تخطّي هاد الجولة بلا نقط وتدوز للجولة الجاية؟')) return;
    act(() => (last ? showScores() : nextRound()));
  }

  /* ───────────────────────── VIEWS ───────────────────────── */
  const VIEWS = {};

  /* 1) Lobby */
  VIEWS.lobby = {
    mount(el) {
      this.chips = new Map();
      const url = joinUrl();
      const catBtns = [['random', RANDOM_CATEGORY]].concat(Object.entries(CATEGORIES))
        .map(([k, c]) => `<button data-v="${k}">${c.emoji} ${c.name}</button>`).join('');
      el.innerHTML = `
        <div class="lobby-grid">
          <section class="card join-card">
            <div class="join-title">📱 سكاني باش تدخل وتتسجل</div>
            <div class="qr-box" id="qr"></div>
            <div class="join-or">ولا دخل لـ <b dir="ltr">${esc(url.replace(/^https?:\/\//, '').replace(/\?.*$/, ''))}</b> وكتب الكود:</div>
            <div class="code-big" dir="ltr">${code.split('').map((c) => `<span>${c}</span>`).join('')}</div>
          </section>

          <section class="card players-card">
            <div class="card-head"><h2>اللاعبين</h2><span class="count-badge" id="pcount">0</span></div>
            <div class="player-grid" id="pgrid"></div>
            <div class="empty" id="pempty"><div class="float">👀</div>كنتسناو اللاعبين يدخلو…</div>
          </section>

          <section class="card settings-card">
            <h2>⚙️ الإعدادات</h2>
            <div class="field"><label>عدد الجواسيس</label>
              <div class="seg" id="sSpies"><button data-v="1">🕵️ 1</button><button data-v="2">🕵️🕵️ 2</button></div>
              <small class="hint" id="spiesHint"></small></div>
            <div class="field"><label>مدة النقاش</label>
              <div class="seg wrap" id="sDur">${[60, 90, 120, 180, 240].map((v) => `<button data-v="${v}">${fmtTime(v)}</button>`).join('')}</div></div>
            <div class="field"><label>عدد الجولات</label>
              <div class="stepper"><button id="rMinus">−</button><span id="rVal">3</span><button id="rPlus">+</button></div></div>
            <div class="field"><label>الفئة</label><div class="chips" id="sCat">${catBtns}</div></div>
            <div class="field row"><label>الجاسوس كيعرف الفئة</label><button class="switch" id="sKnow" aria-label="الجاسوس كيعرف الفئة"><span></span></button></div>
            <button class="btn big full" id="startBtn">🚀 يلاه نبداو</button>
            <div class="hint center-text" id="startHint"></div>
          </section>
        </div>`;
      renderQR($('#qr'), url);

      const save = (o) => act(() => DB.update(R('settings'), o));
      $$('#sSpies button').forEach((b) => { b.onclick = () => save({ spies: +b.dataset.v, spiesAuto: false }); });
      $$('#sDur button').forEach((b) => { b.onclick = () => save({ duration: +b.dataset.v }); });
      $$('#sCat button').forEach((b) => { b.onclick = () => save({ category: b.dataset.v }); });
      $('#rMinus').onclick = () => save({ rounds: Math.max(1, settings().rounds - 1) });
      $('#rPlus').onclick = () => save({ rounds: Math.min(10, settings().rounds + 1) });
      $('#sKnow').onclick = () => save({ spyKnowsCategory: !settings().spyKnowsCategory });
      $('#startBtn').onclick = () => act(startGame);
    },
    update() {
      const ids = activeIds();
      const grid = $('#pgrid');
      ids.forEach((id) => {
        if (this.chips.has(id)) return;
        const d = document.createElement('div');
        d.className = 'pchip pop';
        d.innerHTML = `${avatar(pname(id))}<span class="pn">${esc(pname(id))}</span><button class="kick" title="حيّد">✕</button>`;
        d.querySelector('.kick').onclick = () => kick(id);
        grid.appendChild(d);
        this.chips.set(id, d);
      });
      for (const [id, d] of this.chips) {
        if (!ids.includes(id)) {
          d.classList.add('out');
          setTimeout(() => d.remove(), 300);
          this.chips.delete(id);
        }
      }
      $('#pcount').textContent = ids.length;
      $('#pempty').hidden = ids.length > 0;

      const s = settings();
      $$('#sSpies button').forEach((b) => b.classList.toggle('active', +b.dataset.v === s.spies));
      $$('#sDur button').forEach((b) => b.classList.toggle('active', +b.dataset.v === s.duration));
      $$('#sCat button').forEach((b) => b.classList.toggle('active', b.dataset.v === s.category));
      $('#rVal').textContent = s.rounds;
      $('#sKnow').classList.toggle('on', !!s.spyKnowsCategory);

      let hint = '';
      if (s.spies === 2 && ids.length < 5) hint = '⚠️ خاص 5 لاعبين على الأقل لجوج جواسيس (غادي يكون واحد).';
      else if (ids.length > 8 && s.spiesAuto) hint = '💡 تقترحو 2 حيت كاينين كثر من 8 لاعبين.';
      else if (ids.length > 8 && s.spies === 1) hint = '💡 كننصحو بـ 2 جواسيس حيت كثر من 8 لاعبين.';
      $('#spiesHint').textContent = hint;

      const missing = 3 - ids.length;
      $('#startBtn').disabled = missing > 0;
      $('#startHint').textContent = missing > 0 ? `خاص 3 لاعبين على الأقل (باقي ${missing})` : `${ids.length} لاعبين واجدين 💪`;
    }
  };

  /* 2) توزيع الأدوار */
  VIEWS.roles = {
    mount(el) {
      const s = st();
      el.innerHTML = `
        <div class="center">
          <div class="round-pill">الجولة ${s.round} / ${s.totalRounds}</div>
          <div class="mega-emoji wiggle">📱</div>
          <h1 class="mega">شوفو التيليفونات ديالكم!</h1>
          <p class="lead">برك على <b>"اضغط باش تشوف"</b>… وما توري الكلمة لحتى واحد 🤫</p>
          ${s.category ? `<div class="cat-chip big">الفئة: ${catLabel(s.category)}</div>` : ''}
          <div class="spy-count">فهاد الجولة: ${'🕵️'.repeat(s.spyCount || 1)} ${(s.spyCount || 1) > 1 ? 'جوج جواسيس' : 'جاسوس واحد'}</div>
          <div class="seen"><div class="progress"><div class="bar" id="seenBar"></div></div><div id="seenTxt" class="muted"></div></div>
          <button class="btn big" id="go">🗣️ نبداو النقاش</button>
        </div>`;
      $('#go').onclick = () => act(startDiscussion);
    },
    update() {
      const parts = participants();
      const seen = room.seen || {};
      const n = parts.filter((id) => seen[id] === st().round).length;
      $('#seenBar').style.width = (parts.length ? (n / parts.length) * 100 : 0) + '%';
      $('#seenTxt').textContent = `شافو الدور ديالهم: ${n} / ${parts.length}`;
    }
  };

  /* 3) النقاش */
  VIEWS.discussion = {
    mount(el) {
      el.innerHTML = `
        <div class="disc-grid">
          <div class="disc-timer">
            ${timerHTML(true)}
            <div class="disc-actions">
              <button class="btn secondary" id="plus">+30 ثانية</button>
              <button class="btn yellow" id="toVote">🗳️ للتصويت دابا</button>
            </div>
          </div>
          <div class="card order-card">
            <h2>🎤 شكون يهضر الأول؟</h2>
            <p class="muted">كل واحد يقول كلمة ولا جملة على الكلمة السرية… بلا ما يفضحها! والجاسوس يحاول ما يبانش 😏</p>
            <ol class="order" id="order"></ol>
          </div>
        </div>`;
      $('#plus').onclick = () => act(() => DB.update(R('state'), {
        endsAt: Math.max(Date.now(), st().endsAt) + 30000, duration: (st().duration || 60) + 30
      }));
      $('#toVote').onclick = () => act(startVoting);
      this.cur = -1;
    },
    update() {
      const order = (st().order || []).filter((id) => players()[id]);
      $('#order').innerHTML = order.map((id, i) =>
        `<li style="--d:${i * 70}ms"><span class="num">${i + 1}</span>${avatar(pname(id))}<span>${esc(pname(id))}</span></li>`).join('');
      this.cur = -1;
    },
    onTick(ms) {
      const items = $$('#order li');
      if (!items.length) return;
      const total = (st().duration || 60) * 1000;
      const idx = Math.min(items.length - 1, Math.floor(((total - ms) / total) * items.length));
      if (idx === this.cur) return;
      this.cur = idx;
      items.forEach((li, i) => li.classList.toggle('current', i === idx));
    }
  };

  /* 4) التصويت */
  VIEWS.voting = {
    mount(el) {
      this.last = 0;
      clearTimeout(this.auto);
      this.auto = null;
      el.innerHTML = `
        <div class="center">
          <div class="mega-emoji pulse">🗳️</div>
          <h1 class="mega">وقت التصويت!</h1>
          <p class="lead">شكون هو الجاسوس؟ صوّتو من التيليفون</p>
          <div class="vote-count"><span id="vc">0</span><small>/</small><span id="vt">0</span></div>
          <div class="ballots" id="ballots"></div>
          <button class="btn danger big" id="endV">⏹️ إنهاء التصويت</button>
        </div>`;
      $('#endV').onclick = () => act(endVoting);
    },
    update() {
      const parts = participants();
      const votes = room.votes || {};
      const n = parts.filter((id) => votes[id] && votes[id].round === st().round).length;
      if (n > this.last) Sound.vote();
      this.last = n;
      $('#vc').textContent = n;
      $('#vt').textContent = parts.length;
      $('#ballots').innerHTML = parts.map((_, i) => `<span class="ballot ${i < n ? 'in' : ''}">✉️</span>`).join('');
      if (n === parts.length && n > 0 && !this.auto) this.auto = setTimeout(() => act(endVoting), 1500);
    },
    unmount() { clearTimeout(this.auto); this.auto = null; }
  };

  /* 5) الكشف (نتيجة التصويت + شكون كان الجاسوس) */
  VIEWS.verdict = {
    mount(el) {
      this.t = [];
      const T = (ms, fn) => this.t.push(setTimeout(fn, ms));
      const res = room.result || {};
      const tally = res.tally || {};
      const accused = res.accused || [];
      const caught = res.caught || [];
      const spyCount = res.spyCount || 1;
      const innocent = accused.filter((id) => !caught.includes(id));
      const rows = participants().map((id) => [id, tally[id] || 0]).sort((a, b) => b[1] - a[1]);
      const max = Math.max(1, ...rows.map((r) => r[1]));
      const names = (ids) => ids.map((id) => esc(pname(id))).join(' و ');

      el.innerHTML = `
        <div class="verdict">
          <h1 class="mega" id="vHead">🥁 النتيجة…</h1>
          <div class="tally" id="tally">${rows.map(([id, c], i) => `
            <div class="trow ${accused.includes(id) ? 'acc' : ''}" style="--d:${i * 120}ms">
              <div class="tname">${avatar(pname(id))}<span>${esc(pname(id))}</span></div>
              <div class="tbar"><div class="tfill" style="--w:${(c / max) * 100}%"></div></div>
              <div class="tnum">${c}</div>
            </div>`).join('')}</div>
          <div class="accused" id="accused"></div>
          <div class="spy-reveal" id="spyReveal"></div>
          <div class="actions" id="vActions"></div>
        </div>`;

      Sound.drum();
      T(1700, () => { $('#tally').classList.add('show'); $('#vHead').textContent = '🗳️ نتيجة التصويت'; });
      T(3600, () => {
        Sound.vote();
        $('#accused').innerHTML = accused.length
          ? `👉 الأغلبية صوّتات على: <b>${names(accused)}</b><br><small class="muted">🚪 خرج من اللعبة حتى اللعبة الجاية</small>`
          : '🤷 ما كاينش اتفاق! (تعادل ولا حتى واحد ما صوّت) — حتى واحد ما خرج';
        $('#accused').classList.add('show');
      });
      T(5200, () => {
        // الجاسوس كيبان غير إلا تشدّ — اللي هرب كيبقى سر
        const allCaught = caught.length >= spyCount;
        const none = caught.length === 0;
        const back = none
          ? `<small>${spyCount > 1 ? 'الجواسيس هربو' : 'الجاسوس هرب'}… وشكون؟</small><div class="spy-names">🤫 سر!</div>`
          : `<small>${caught.length > 1 ? 'تشدّو الجواسيس' : 'تشدّ الجاسوس'}</small><div class="spy-names">🕵️ ${names(caught)}</div>`;
        $('#spyReveal').innerHTML = `
          <div class="flip ${none ? 'secret' : ''}" id="flip"><div class="flip-inner">
            <div class="flip-front">❓</div>
            <div class="flip-back">${back}</div>
          </div></div>
          ${innocent.length ? `<div class="accused show">😬 ${names(innocent)} ماشي جاسوس!</div>` : ''}
          <div class="outcome ${none ? 'bad' : 'good'}" id="outcome">${
            allCaught ? '🎯 شدّيتوه! برافو' : none ? '😈 الجاسوس هرب… وغادي يبقى سر حتى للأخير!' : '🎯 شدّيتو واحد… والآخر هرب 🤫'}</div>`;
        requestAnimationFrame(() => requestAnimationFrame(() => $('#flip').classList.add('on')));
        Sound.reveal();
        T(900, () => { $('#outcome').classList.add('show'); none ? Sound.evil() : Sound.win(); });
      });
      T(6800, () => {
        $('#vActions').innerHTML = caught.length
          ? `<button class="btn big yellow" id="toGuess">⏳ فرصة أخيرة للجاسوس</button>`
          : `<button class="btn big" id="toFinal">🔑 اكشف الكلمة</button>`;
        const g = $('#toGuess'); if (g) g.onclick = () => act(startGuess);
        $('#vActions').scrollIntoView({ behavior: 'smooth', block: 'end' });
        const f = $('#toFinal'); if (f) f.onclick = () => act(finalize);
      });
    },
    unmount() { (this.t || []).forEach(clearTimeout); }
  };

  /* 6) فرصة أخيرة للجاسوس */
  VIEWS.guess = {
    mount(el) {
      clearTimeout(this.auto);
      this.auto = null;
      const caught = (room.result || {}).caught || [];
      el.innerHTML = `
        <div class="center">
          <div class="round-pill danger">⏳ فرصة أخيرة!</div>
          <h1 class="mega">${caught.map((id) => esc(pname(id))).join(' و ')} كيخمّن الكلمة…</h1>
          <p class="lead">إلا صاب الكلمة السرية من التيليفون كياخد <b dir="ltr">+2</b> نقط 😱</p>
          ${timerHTML(false)}
          <div class="gstatus" id="gStatus"></div>
          <button class="btn big" id="rev">🔑 اكشف الكلمة</button>
        </div>`;
      $('#rev').onclick = () => act(finalize);
    },
    update() {
      const caught = (room.result || {}).caught || [];
      const g = room.guesses || {};
      const done = caught.filter((id) => g[id] && g[id].round === st().round);
      $('#gStatus').innerHTML = caught.map((id) => `<span class="gs ${done.includes(id) ? 'done' : ''}">${avatar(pname(id))} ${esc(pname(id))}: ${done.includes(id) ? 'صيفط التخمين ✍️' : 'كيفكّر… 🤔'}</span>`).join('');
      if (caught.length && done.length === caught.length && !this.auto) this.auto = setTimeout(() => act(finalize), 1500);
    },
    unmount() { clearTimeout(this.auto); this.auto = null; }
  };

  /* 7) الكلمة السرية + النقط ديال الجولة */
  VIEWS.final = {
    mount(el) {
      const f = room.final || {};
      el.innerHTML = `
        <div class="center final">
          <div class="lead">الكلمة السرية كانت…</div>
          <div class="word-reveal">${esc(f.word)}</div>
          <div class="cat-chip big">${catLabel(f.category)}</div>
          <div class="gres" id="gres"></div>
          <div class="deltas" id="deltas"></div>
          <button class="btn big" id="toScores">📊 الترتيب</button>
        </div>`;
      $('#toScores').onclick = () => act(showScores);
      Sound.reveal();
      setTimeout(() => Sound.win(), 700);
    },
    update() {
      const f = room.final || {};
      const gr = f.guessResults || {};
      $('#gres').innerHTML = Object.keys(gr).map((id) => {
        const g = gr[id];
        return `<div class="gline ${g.correct ? 'ok' : 'no'}">🕵️ <b>${esc(pname(id))}</b> خمّن: «${esc(g.text || '—')}»
          <span class="verdict-tag">${g.correct ? '✅ صحيح! <bdi dir="ltr">+2</bdi>' : '❌ غلط'}</span>
          <button class="mini" data-tg="${id}" title="بدّل الحكم إلا كان التخمين صحيح بطريقة أخرى">بدّل الحكم</button></div>`;
      }).join('');
      $$('[data-tg]').forEach((b) => { b.onclick = () => act(() => toggleGuess(b.dataset.tg)); });

      const d = f.deltas || {};
      const winners = Object.keys(d).filter((id) => d[id] > 0).sort((a, b) => d[b] - d[a]);
      $('#deltas').innerHTML = winners.length
        ? winners.map((id, i) => `<span class="dchip" style="--d:${i * 90}ms">${avatar(pname(id))}${esc(pname(id))} <b dir="ltr">+${d[id]}</b></span>`).join('')
        : (f.escaped ? '' : '<span class="muted">حتى واحد ما ربح نقط فهاد الجولة 😅</span>');
      if (f.escaped) $('#deltas').insertAdjacentHTML('beforeend', '<span class="dchip secret-chip">🤫 كاين نقط مخبية… غادي تبان فالنتيجة النهائية</span>');
    }
  };

  /* 8) الترتيب بين الجولات */
  VIEWS.scores = {
    mount(el) {
      const s = st();
      const few = eligibleIds().length < 3;
      const last = s.round >= s.totalRounds || few;
      el.innerHTML = `
        <div class="scores">
          <h1 class="mega">📊 الترتيب ${last ? 'قبل النتيجة النهائية' : `بعد الجولة ${s.round}`}</h1>
          ${few && s.round < s.totalRounds ? '<p class="lead">بقاو أقل من 3 لاعبين فاللعبة، كنمشيو للنتيجة النهائية 🏁</p>' : ''}
          ${hasPending() ? '<p class="lead">🤫 كاين نقط مخبية (ديال جاسوس هرب) غادي تتزاد فالنتيجة النهائية</p>' : ''}
          <div class="board" id="board"></div>
          <div class="actions">
            ${last
              ? '<button class="btn big yellow" id="podium">🏆 شوف الأبطال</button>'
              : `<button class="btn big" id="next">▶️ الجولة ${s.round + 1}</button>
                 <button class="btn secondary" id="podium">🏁 سالي اللعبة دابا</button>`}
          </div>
        </div>`;
      const n = $('#next'); if (n) n.onclick = () => act(nextRound);
      $('#podium').onclick = () => act(showPodium);
    },
    update() {
      const d = (room.final && room.final.round === st().round && room.final.deltas) || {};
      const ids = activeIds().sort((a, b) => scoreOf(b) - scoreOf(a));
      const max = Math.max(1, ...ids.map(scoreOf));
      const medal = (i) => ['🥇', '🥈', '🥉'][i] || (i + 1);
      $('#board').innerHTML = ids.map((id, i) => `
        <div class="brow" style="--d:${i * 80}ms">
          <span class="rank">${medal(i)}</span>
          ${avatar(pname(id))}
          <span class="bn">${esc(pname(id))}</span>
          <div class="bbar"><div style="--w:${(scoreOf(id) / max) * 100}%"></div></div>
          <span class="bs">${scoreOf(id)}</span>
          <span class="delta" dir="ltr">${d[id] ? '+' + d[id] : ''}</span>
        </div>`).join('');
    }
  };

  /* 9) Podium */
  VIEWS.podium = {
    mount(el) {
      const ids = activeIds().sort((a, b) => scoreOf(b) - scoreOf(a));
      const top = ids.slice(0, 3);
      const rest = ids.slice(3);
      const medals = ['🥇', '🥈', '🥉'];
      el.innerHTML = `
        <div class="podium-wrap">
          <h1 class="mega shine">🏆 الأبطال</h1>
          <div class="podium">${[1, 0, 2].map((i) => top[i] ? `
            <div class="pod p${i + 1}">
              <div class="pod-name">${avatar(pname(top[i]))}<span>${esc(pname(top[i]))}</span></div>
              <div class="pod-score">${scoreOf(top[i])} نقطة</div>
              <div class="pod-block"><span>${medals[i]}</span></div>
            </div>` : '').join('')}</div>
          ${rest.length ? `<div class="rest">${rest.map((id, i) => `<span class="dchip">${i + 4}. ${esc(pname(id))} · ${scoreOf(id)}</span>`).join('')}</div>` : ''}
          <p class="lead">شكراً للجميع 💜 مرحبا بيكم فالنادي!</p>
          <div class="actions"><button class="btn big" id="again">🔁 لعبة جديدة (نفس اللاعبين)</button></div>
        </div>`;
      $('#again').onclick = () => { if (confirm('تبدا لعبة جديدة؟ النقط غادي ترجع لـ 0.')) act(newGame); };
      setTimeout(() => { confetti(); Sound.fanfare(); }, 1300);
    }
  };

  boot();
})();
