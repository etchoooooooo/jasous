/* واجهة اللاعب (فالتيليفون) */
(function () {
  'use strict';

  const app = document.getElementById('app');
  const TEST = new URLSearchParams(location.search).has('test'); // ?test → كل tab لاعب بوحدو حتى مع Firebase
  const LS_ROOM = 'imposter_last_room';
  const LS_PROFILE = 'imposter_profile';
  const IN_ROUND = ['roles', 'discussion', 'voting', 'verdict', 'guess', 'final'];

  let code = null, room = null, mine = null, uid = null;
  let key = '';
  let unsubs = [];
  const ui = { round: -1, revealed: false, hideT: null, sel: null };

  const me = () => (room && room.players && room.players[uid]) || null;
  const pname = (id) => (room && room.players && room.players[id] && room.players[id].name) || '(خرج)';
  const st = () => (room && room.state) || { phase: 'lobby', round: 0 };
  const myScore = () => ((room && room.scores) || {})[uid] || 0;

  async function boot() {
    app.innerHTML = loadingHTML();
    try { await DB.init({ sessionPersistence: TEST }); } catch (e) { app.innerHTML = errorHTML(e); return; }
    uid = DB.uid;
    let offT = null;
    DB.onConnection((ok) => {
      clearTimeout(offT);
      if (ok) document.body.classList.remove('offline');
      else offT = setTimeout(() => document.body.classList.add('offline'), 2500);
    });
    const c = (param('room') || localStorage.getItem(LS_ROOM) || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (c.length === 4) enter(c); else renderCode();
  }

  /* ── إدخال الكود ── */
  function renderCode(err) {
    unsubs.forEach((f) => f()); unsubs = []; key = '';
    app.innerHTML = `
      <div class="phone">
        <div class="hero-mini"><div class="logo float">🕵️</div><h1>الجاسوس</h1><p class="muted">دخل الكود اللي باين فالشاشة الكبيرة</p></div>
        <form class="card form" id="f" autocomplete="off">
          <label for="c">كود الغرفة</label>
          <input id="c" class="code-input" maxlength="4" dir="ltr" placeholder="ABCD" autocapitalize="characters" required>
          <div class="err">${esc(err || '')}</div>
          <button class="btn big full">دخول ←</button>
        </form>
      </div>`;
    $('#c').focus();
    $('#f').onsubmit = (e) => {
      e.preventDefault();
      const c = $('#c').value.toUpperCase().replace(/[^A-Z]/g, '');
      if (c.length !== 4) { $('.err').textContent = 'الكود فيه 4 حروف'; return; }
      enter(c);
    };
  }

  async function enter(c) {
    app.innerHTML = loadingHTML('كندخلو للغرفة…');
    let r;
    try { r = await DB.get('rooms/' + c); } catch (e) { return renderCode('مشكل فالاتصال، عاود جرب'); }
    if (!r || (r.state && r.state.phase === 'closed')) {
      localStorage.removeItem(LS_ROOM);
      return renderCode('ما كايناش شي غرفة مفتوحة بهاد الكود 🤔');
    }
    code = c;
    room = r;
    localStorage.setItem(LS_ROOM, c);
    history.replaceState(null, '', '?room=' + c + (TEST ? '&test' : ''));
    if (r.kicked && r.kicked[uid]) return subscribe();
    if (r.players && r.players[uid]) return subscribe();   // رجع لنفس البلاصة
    renderJoin();
  }

  /* ── التسجيل ── */
  function renderJoin(err) {
    unsubs.forEach((f) => f()); unsubs = []; key = '';
    let prof = {};
    try { prof = JSON.parse(localStorage.getItem(LS_PROFILE)) || {}; } catch (e) { /* ignore */ }
    app.innerHTML = `
      <div class="phone">
        <div class="hero-mini"><div class="logo float">🕵️</div><h1>الجاسوس</h1>
          <p class="muted">الغرفة <b dir="ltr">${code}</b> · سجّل راسك فالنادي وبدا اللعب!</p></div>
        <form class="card form" id="f" autocomplete="on" novalidate>
          <label for="n">الاسم الكامل</label>
          <input id="n" name="name" maxlength="30" placeholder="مثلاً: سلمى بناني" value="${esc(prof.name || '')}" required>
          <label for="p">رقم الهاتف</label>
          <input id="p" name="tel" type="tel" inputmode="tel" dir="ltr" placeholder="06 12 34 56 78" value="${esc(prof.phone || '')}" required>
          <label for="m">الشعبة / المستوى</label>
          <input id="m" name="major" maxlength="60" placeholder="مثلاً: معلوميات - السنة 2" value="${esc(prof.major || '')}" list="majors" required>
          <datalist id="majors">
            <option value="السنة 1"><option value="السنة 2"><option value="السنة 3"><option value="ماستر"><option value="دكتوراه">
          </datalist>
          <div class="err">${esc(err || '')}</div>
          <button class="btn big full" id="go">🚀 دخول للعبة</button>
          <small class="muted center-text">بالتسجيل كتوافق باش النادي يتواصل معاك فهاد الرقم.</small>
        </form>
        <button class="btn ghost small" id="other">↩︎ غرفة أخرى</button>
      </div>`;
    $('#other').onclick = () => { localStorage.removeItem(LS_ROOM); history.replaceState(null, '', TEST ? '?test' : location.pathname); renderCode(); };
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      const name = $('#n').value.trim().replace(/\s+/g, ' ');
      const phoneRaw = $('#p').value.trim();
      const phone = phoneRaw.replace(/[\s\-.()]/g, '');
      const major = $('#m').value.trim();
      const errEl = $('.err');
      if (name.length < 2) { errEl.textContent = 'كتب الاسم ديالك 🙂'; return; }
      if (!/^(\+|00)?\d{9,14}$/.test(phone)) { errEl.textContent = 'رقم الهاتف ماشي صحيح (مثلاً 0612345678)'; return; }
      if (major.length < 2) { errEl.textContent = 'كتب الشعبة ولا المستوى ديالك'; return; }
      const btn = $('#go');
      btn.disabled = true;
      btn.textContent = 'كنسجلوك…';
      try {
        const now = Date.now();
        // 1) التسجيل فالنادي أولاً (كيبقى حتى إلا ما كملش اللعب)
        await DB.set('registrations/' + uid + '_' + now, { uid, name, phone, major, room: code, at: now });
        localStorage.setItem(LS_PROFILE, JSON.stringify({ name, phone, major }));
        // 2) الدخول للغرفة (سمية فريدة)
        const fresh = (await DB.get('rooms/' + code + '/players')) || {};
        const taken = Object.keys(fresh).filter((id) => id !== uid).map((id) => fresh[id].name);
        let nm = name, i = 2;
        while (taken.includes(nm)) nm = name + ' ' + i++;
        await DB.set(`rooms/${code}/players/${uid}`, { name: nm, major, joinedAt: now });
        if (navigator.vibrate) navigator.vibrate(40);
        subscribe();
      } catch (ex) {
        console.error(ex);
        btn.disabled = false;
        btn.textContent = '🚀 دخول للعبة';
        errEl.textContent = 'ما قدرناش نسجلوك، عاود جرب. (' + (ex.message || ex) + ')';
      }
    };
  }

  /* ── الاشتراك فالتحديثات ── */
  function subscribe() {
    unsubs.forEach((f) => f());
    key = '';
    unsubs = [
      DB.on('rooms/' + code, (r) => { room = r; render(); }),
      DB.on(`secrets/${code}/${uid}`, (s) => { mine = s; render(); })
    ];
  }

  function show(k, fn) {
    if (k === key) return;
    key = k;
    fn();
    window.scrollTo(0, 0);
  }

  function header() {
    const m = me();
    return `<div class="phead">
      <span>🕵️ <b>الجاسوس</b> · <span dir="ltr">${code}</span></span>
      ${m ? `<span class="pme">${avatar(m.name)}<b>${esc(m.name)}</b> <span class="star">⭐ ${myScore()}</span></span>` : ''}
    </div>`;
  }

  function screen(inner, cls) {
    app.innerHTML = `<div class="phone ${cls || ''}">${header()}${inner}</div><div class="offline-banner">📡 الاتصال مقطوع… كنحاولو نرجعو</div>`;
  }

  function render() {
    if (!room || (room.state && room.state.phase === 'closed')) {
      return show('closed', () => {
        screen(`<div class="center-card"><div class="big-emoji">🚪</div><h2>الغرفة تسدّات</h2>
          <p class="muted">شكراً على المشاركة 💜</p><button class="btn" id="again">دخل لغرفة أخرى</button></div>`);
        $('#again').onclick = () => { localStorage.removeItem(LS_ROOM); renderCode(); };
      });
    }
    if (room.kicked && room.kicked[uid]) {
      return show('kicked', () => screen(`<div class="center-card"><div class="big-emoji">🚫</div>
        <h2>تحيّدتي من هاد اللعبة</h2><p class="muted">التسجيل ديالك فالنادي باقي محفوظ ✅</p></div>`));
    }
    if (!me()) return renderJoin();

    const s = st();
    const r = s.round || 0;
    const inRound = (s.participants || []).includes(uid);

    const out = room.out && room.out[uid];
    if (IN_ROUND.includes(s.phase) && !inRound) {
      return out ? show('out:' + out.reason, viewOut) : show('wait:' + r, viewWait);
    }

    switch (s.phase) {
      case 'roles':
      case 'discussion':
        return show(`card:${r}:${s.phase}:${mine ? mine.round : '-'}`, viewCard);
      case 'voting': {
        const v = room.votes && room.votes[uid];
        const done = !!(v && v.round === r);
        const n = (s.participants || []).filter((id) => room.players[id]).length;
        return show(`vote:${r}:${done}:${n}`, viewVote);
      }
      case 'verdict':
        return show('verdict:' + r, viewVerdict);
      case 'guess': {
        const caught = ((room.result || {}).caught || []).includes(uid);
        const g = room.guesses && room.guesses[uid];
        return show(`guess:${r}:${caught}:${!!(g && g.round === r)}`, viewGuess);
      }
      case 'final':
        return show('final:' + r + ':' + JSON.stringify(room.final || {}) + myScore() + ':' + (mine ? mine.round : ''), viewFinal);
      case 'scores':
        return show('scores:' + r + ':' + JSON.stringify(room.scores || {}), viewScores);
      case 'podium':
        return show('podium', viewPodium);
      default:
        return show('lobby:' + Object.keys(room.players || {}).length, viewLobby);
    }
  }

  /* ── الشاشات ── */
  function viewLobby() {
    const n = Object.keys(room.players || {}).length;
    screen(`
      <div class="center-card">
        <div class="big-emoji float">⏳</div>
        <h2>مرحبا ${esc(me().name)}! 👋</h2>
        <p>تسجّلتي فالنادي ✅<br>دابا تسنا الـHost يبدا اللعبة…</p>
        <div class="pill">👥 ${n} لاعبين فالغرفة</div>
      </div>
      <div class="card rules">
        <h3>📜 كيفاش كتلعب؟</h3>
        <ol>
          <li>كلشي غادي ياخد <b>كلمة سرية</b>… من غير <b>الجاسوس 🕵️</b>.</li>
          <li>كل واحد فدورو يقول شي حاجة على الكلمة بلا ما يفضحها.</li>
          <li>من بعد كتصوّتو على اللي كتضنو هو الجاسوس — واللي خدا كثر الأصوات كيخرج حتى اللعبة الجاية 🚪</li>
          <li>إلا هرب الجاسوس، شكون هو كيبقى سر 🤫</li>
          <li>صوّتي صح: <b dir="ltr">+1</b> · الجاسوس ما تشدّش: <b dir="ltr">+3</b> · تشدّ وخمّن الكلمة: <b dir="ltr">+2</b></li>
        </ol>
      </div>
      <button class="btn ghost small" id="leave">ماشي أنا؟ خروج من الحساب</button>`);
    $('#leave').onclick = async () => {
      if (!confirm('تخرج من هاد الغرفة باش يدخل شي واحد آخر من هاد التيليفون؟')) return;
      try {
        await DB.remove(`rooms/${code}/players/${uid}`);
        await DB.resetIdentity();
        uid = DB.uid;
        localStorage.removeItem(LS_PROFILE);
        renderJoin();
      } catch (e) { toast('ما قدرناش نخرجوك: ' + e.message, 'error'); }
    };
  }

  function viewWait() {
    screen(`<div class="center-card"><div class="big-emoji float">⏳</div>
      <h2>الجولة بدات قبل ما تدخل</h2><p class="muted">غادي تلعب معانا فالجولة الجاية. شوف الشاشة الكبيرة دابا 👀</p></div>`);
  }

  function viewCard() {
    const s = st();
    if (!mine || mine.round !== s.round) {
      screen(`<div class="center-card"><div class="spinner"></div><p>كنوجدو الدور ديالك…</p></div>`);
      return;
    }
    if (ui.round !== s.round) { ui.round = s.round; ui.revealed = false; }
    const spy = mine.role === 'spy';
    const back = spy
      ? `<div class="spy-emoji">🕵️</div><div class="secret-word">أنت الجاسوس!</div>
         ${mine.category ? `<div class="cat">الفئة: ${catLabel(mine.category)}</div>` : '<div class="cat">ما عارفش الفئة… سمع مزيان 👂</div>'}`
      : `<div class="label">الكلمة السرية</div><div class="secret-word">${esc(mine.word)}</div><div class="cat">${catLabel(mine.category)}</div>`;
    const tip = spy
      ? 'ما تبانش! سمع للآخرين وحاول تفهم الكلمة، وقول شي حاجة عامة 😏'
      : 'قول شي حاجة على الكلمة بلا ما تفضحها، وعينك على اللي كيتلف 🔍';

    screen(`
      <div class="phase-title">${s.phase === 'roles' ? '🎴 الدور ديالك' : '🗣️ النقاش بدا — شوف الشاشة الكبيرة'}</div>
      <div class="role-card ${ui.revealed ? 'flipped' : ''} ${spy ? 'is-spy' : ''}" id="card">
        <div class="rc-inner">
          <div class="rc-face rc-front"><div class="big-emoji">🤫</div><b>اضغط باش تشوف</b><small>تأكد بلي حتى واحد ما شايف التيليفون ديالك</small></div>
          <div class="rc-face rc-back">${back}<div class="rc-tip">${tip}</div></div>
        </div>
      </div>
      <button class="btn big full" id="tg"></button>
      <p class="tip">ما توري التيليفون لحتى واحد 🤫 الكارطة كتخبى بوحدها من بعد 7 ثواني.</p>`);

    const card = $('#card'), btn = $('#tg');
    const paint = () => {
      card.classList.toggle('flipped', ui.revealed);
      btn.textContent = ui.revealed ? '🙈 خبّي' : '👁️ اضغط باش تشوف';
    };
    const toggle = () => {
      ui.revealed = !ui.revealed;
      clearTimeout(ui.hideT);
      if (ui.revealed) {
        if (navigator.vibrate) navigator.vibrate(50);
        if (!room.seen || room.seen[uid] !== s.round) DB.set(`rooms/${code}/seen/${uid}`, s.round).catch(() => {});
        ui.hideT = setTimeout(() => { ui.revealed = false; paint(); }, 7000);
      }
      paint();
    };
    card.onclick = toggle;
    btn.onclick = toggle;
    paint();
  }

  function viewVote() {
    const s = st();
    const v = room.votes && room.votes[uid];
    if (v && v.round === s.round) {
      screen(`<div class="center-card"><div class="big-emoji pop">✅</div><h2>صوّتي!</h2>
        <p>صوّتي على <b>${esc(pname(v.target))}</b></p><p class="muted">تسنا الباقين… شوف الشاشة 👀</p></div>`);
      return;
    }
    const opts = (s.participants || []).filter((id) => id !== uid && room.players[id]);
    if (ui.sel && !opts.includes(ui.sel)) ui.sel = null;
    screen(`
      <div class="phase-title">🗳️ شكون هو الجاسوس؟</div>
      <div class="vote-list">${opts.map((id) => `
        <button class="vote-opt ${ui.sel === id ? 'sel' : ''}" data-id="${id}">${avatar(pname(id))}<span>${esc(pname(id))}</span><span class="tick">🎯</span></button>`).join('')}
      </div>
      <div class="sticky-bottom"><button class="btn big full" id="confirm" ${ui.sel ? '' : 'disabled'}>أكّد التصويت</button></div>`);
    $$('.vote-opt').forEach((b) => {
      b.onclick = () => {
        ui.sel = b.dataset.id;
        $$('.vote-opt').forEach((x) => x.classList.toggle('sel', x === b));
        $('#confirm').disabled = false;
        if (navigator.vibrate) navigator.vibrate(20);
      };
    });
    $('#confirm').onclick = async () => {
      if (!ui.sel) return;
      $('#confirm').disabled = true;
      try {
        await DB.set(`rooms/${code}/votes/${uid}`, { target: ui.sel, round: s.round, at: Date.now() });
        ui.sel = null;
      } catch (e) {
        toast('التصويت ما تسجلش (يمكن سالى الوقت)', 'error');
        $('#confirm').disabled = false;
      }
    };
  }

  function viewVerdict() {
    const out = room.out && room.out[uid];
    if (out && out.reason === 'vote' && out.round === st().round) {
      screen(`<div class="center-card"><div class="big-emoji shake">😢</div><h2>تصوّتو عليك!</h2>
        <p>خرجتي من هاد اللعبة… غادي ترجع معانا فاللعبة الجاية 💪</p>
        <p class="muted">النقط ديالك محفوظين. شوف الشاشة الكبيرة 👀</p></div>`);
      return;
    }
    screen(`<div class="center-card"><div class="big-emoji eyes">👀</div><h2>شوف الشاشة الكبيرة!</h2>
      <p class="muted">واش غادي تشدّو الجاسوس؟…</p></div>`);
  }

  function viewOut() {
    const out = room.out[uid];
    screen(`<div class="center-card"><div class="big-emoji float">${out.reason === 'kick' ? '🚫' : '🚪'}</div>
      <h2>${out.reason === 'kick' ? 'الـHost خرّجك من هاد اللعبة' : 'خرجتي من هاد اللعبة'}</h2>
      <p>غادي ترجع تلعب معانا فاللعبة الجاية 💪</p>
      <p class="muted">النقط ديالك والتسجيل فالنادي محفوظين ✅ — شوف الشاشة الكبيرة 👀</p></div>`);
  }

  function viewGuess() {
    const s = st();
    const caught = ((room.result || {}).caught || []).includes(uid);
    const g = room.guesses && room.guesses[uid];
    if (!caught) {
      screen(`<div class="center-card"><div class="big-emoji pulse">🤞</div><h2>الجاسوس كيخمّن الكلمة…</h2>
        <p class="muted">شوف الشاشة الكبيرة</p></div>`);
      return;
    }
    if (g && g.round === s.round) {
      screen(`<div class="center-card"><div class="big-emoji pop">✍️</div><h2>تصيفط التخمين ديالك</h2>
        <p>«${esc(g.text)}»</p><p class="muted">شوف الشاشة باش تعرف واش صبتي!</p></div>`);
      return;
    }
    screen(`
      <div class="center-card danger-card">
        <div class="big-emoji shake">😱</div>
        <h2>تشدّيتي!</h2>
        <p>عندك فرصة أخيرة: خمّن <b>الكلمة السرية</b> وربح <b dir="ltr">+2</b></p>
      </div>
      <form class="card form" id="gf" autocomplete="off">
        <input id="gi" maxlength="40" placeholder="شنو هي الكلمة؟" required>
        <button class="btn big full yellow">صيفط التخمين 🎯</button>
      </form>`);
    $('#gi').focus();
    $('#gf').onsubmit = async (e) => {
      e.preventDefault();
      const text = $('#gi').value.trim();
      if (!text) return;
      try {
        await DB.set(`rooms/${code}/guesses/${uid}`, { text, round: s.round, at: Date.now() });
      } catch (ex) { toast('ما تصيفطش (يمكن سالى الوقت)', 'error'); }
    };
  }

  function viewFinal() {
    const f = room.final || {};
    const res = room.result || {};
    const caught = res.caught || [];
    const wasSpy = !!(mine && mine.round === f.round && mine.role === 'spy');
    const d = (f.deltas || {})[uid] || 0;            // النقط اللي باينين دابا
    let why = '';
    if (wasSpy) {
      if (!caught.includes(uid)) why = 'ما تشدّيتيش! 😈 <b dir="ltr">+3</b> ديالك غادي يتزادو فالأخير… ما تقول لحتى واحد 🤫';
      else why = (f.guessResults && f.guessResults[uid] && f.guessResults[uid].correct) ? 'تشدّيتي ولكن خمّنتي الكلمة 🧠' : 'تشدّيتي… حظ أوفر 😅';
    } else {
      const v = room.votes && room.votes[uid];
      if (v && caught.includes(v.target)) why = 'صوّتي صح 🎯';
      else if (f.escaped) why = '😈 الجاسوس هرب… النتيجة ديالك ديال هاد الجولة غادي تبان فالأخير 🤫';
      else why = 'ما صبتيش الجاسوس هاد المرة';
    }
    screen(`
      <div class="center-card">
        <div class="muted">الكلمة كانت</div>
        <div class="word-reveal sm">${esc(f.word)}</div>
        <div class="pill">${wasSpy ? '🕵️ كنتي الجاسوس' : '🙂 كنتي مواطن'}</div>
        <div class="delta-big ${d > 0 ? 'plus' : ''}"><bdi dir="ltr">${d > 0 ? '+' + d : '0'}</bdi><small> نقط</small></div>
        <p>${why}</p>
        <div class="muted">المجموع ديالك: ⭐ ${myScore()}</div>
      </div>`);
    if (d > 0 && navigator.vibrate) navigator.vibrate([40, 40, 40]);
  }

  function rankInfo() {
    const sc = room.scores || {};
    const ids = Object.keys(room.players || {}).sort((a, b) => (sc[b] || 0) - (sc[a] || 0));
    const myS = sc[uid] || 0;
    const rank = ids.filter((id) => (sc[id] || 0) > myS).length + 1;
    return { rank, total: ids.length };
  }

  function viewScores() {
    const { rank, total } = rankInfo();
    screen(`<div class="center-card"><div class="big-emoji">📊</div>
      <h2>الترتيب ديالك: #${rank} <small class="muted">من ${total}</small></h2>
      <div class="delta-big">⭐ ${myScore()}</div>
      <p class="muted">شوف الترتيب الكامل فالشاشة الكبيرة</p></div>`);
  }

  function viewPodium() {
    const { rank } = rankInfo();
    const medal = ['🥇', '🥈', '🥉'][rank - 1];
    screen(`<div class="center-card">
      <div class="big-emoji pop">${medal || '💜'}</div>
      <h2>${rank === 1 ? 'نتا البطل! 🏆' : medal ? `جيتي ف المرتبة ${rank}! 👏` : 'شكراً على اللعب!'}</h2>
      <div class="delta-big">⭐ ${myScore()}</div>
      <p>التسجيل ديالك فالنادي تسجّل ✅<br>مرحبا بيك معانا 💜</p></div>`);
    if (medal) confetti(80);
  }

  boot();
})();
