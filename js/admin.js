/* لائحة المسجلين + تصدير CSV */
(function () {
  'use strict';
  const app = document.getElementById('app');
  let data = {};
  let unsub = null;
  const opts = { q: '', dedupe: true };

  async function boot() {
    app.innerHTML = loadingHTML();
    try { await DB.init({ anonymous: false }); } catch (e) { app.innerHTML = errorHTML(e); return; }
    if (DB.mode === 'local' || (DB.user && !DB.user.isAnonymous)) showList();
    else renderLogin();
  }

  function renderLogin(err) {
    app.innerHTML = `
      <div class="phone">
        <div class="hero-mini"><div class="logo">📋</div><h1>لائحة المسجلين</h1><p class="muted">خاص حساب الأدمين (Firebase Email/Password)</p></div>
        <form class="card form" id="f">
          <label for="e">الإيميل</label><input id="e" type="email" dir="ltr" autocomplete="username" required>
          <label for="pw">كلمة السر</label><input id="pw" type="password" dir="ltr" autocomplete="current-password" required>
          <div class="err">${esc(err || '')}</div>
          <button class="btn big full">دخول</button>
        </form>
        <a class="btn ghost small" href="host.html">↩︎ رجوع لشاشة الـHost</a>
      </div>`;
    $('#f').onsubmit = async (e) => {
      e.preventDefault();
      try {
        await DB.signIn($('#e').value.trim(), $('#pw').value);
        showList();
      } catch (ex) {
        renderLogin('الدخول ما نجحش: ' + (ex.code || ex.message));
      }
    };
  }

  function rows() {
    let list = Object.keys(data || {}).map((k) => Object.assign({ id: k }, data[k]))
      .sort((a, b) => (b.at || 0) - (a.at || 0));
    if (opts.dedupe) {
      const seen = new Set();
      list = list.filter((r) => {
        const k = String(r.phone || '').replace(/\D/g, '').slice(-9) || r.id;
        if (seen.has(k)) return false;
        seen.add(k);
        return true;
      });
    }
    const q = opts.q.trim().toLowerCase();
    if (q) list = list.filter((r) => [r.name, r.phone, r.major, r.room].join(' ').toLowerCase().includes(q));
    return list;
  }

  const fmtDate = (t) => (t ? new Date(t).toLocaleString('fr-MA', { dateStyle: 'short', timeStyle: 'short' }) : '');

  function showList() {
    app.innerHTML = `
      <div class="admin">
        <header class="admin-head">
          <div><h1>📋 لائحة المسجلين فالنادي</h1><p class="muted" id="stats"></p></div>
          <div class="admin-actions">
            <button class="btn yellow" id="csv">⬇️ تصدير CSV</button>
            ${DB.mode === 'firebase' ? '<button class="btn secondary" id="out">خروج</button>' : ''}
            <a class="btn secondary" href="host.html">🎮 شاشة الـHost</a>
          </div>
        </header>
        <div class="admin-tools">
          <input id="q" placeholder="🔎 قلّب بالاسم، الرقم، الشعبة…">
          <label class="check"><input type="checkbox" id="dd" ${opts.dedupe ? 'checked' : ''}> بلا تكرار (نفس الرقم = تسجيل واحد)</label>
        </div>
        <div class="table-wrap card"><table>
          <thead><tr><th>#</th><th>الاسم</th><th>الهاتف</th><th>الشعبة / المستوى</th><th>الغرفة</th><th>الوقت</th></tr></thead>
          <tbody id="tb"></tbody>
        </table></div>
      </div>${modeBadge()}`;
    $('#q').oninput = (e) => { opts.q = e.target.value; draw(); };
    $('#dd').onchange = (e) => { opts.dedupe = e.target.checked; draw(); };
    $('#csv').onclick = exportCsv;
    const out = $('#out');
    if (out) out.onclick = async () => { if (unsub) unsub(); await DB.signOut(); renderLogin(); };

    if (unsub) unsub();
    unsub = DB.on('registrations', (v) => { data = v || {}; draw(); }, (e) => {
      $('#tb').innerHTML = `<tr><td colspan="6" class="err">ما عندكش الصلاحية تشوف اللائحة (${esc(e.code || e.message)}).
        تأكد بلي الإيميل ديالك هو اللي محطوط فالقواعد (database.rules.json).</td></tr>`;
    });
  }

  function draw() {
    const list = rows();
    const total = Object.keys(data || {}).length;
    $('#stats').textContent = `${list.length} مسجل باينين · ${total} تسجيل فالمجموع`;
    $('#tb').innerHTML = list.length ? list.map((r, i) => `
      <tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td dir="ltr">${esc(r.phone)}</td>
      <td>${esc(r.major)}</td><td dir="ltr">${esc(r.room)}</td><td dir="ltr">${esc(fmtDate(r.at))}</td></tr>`).join('')
      : '<tr><td colspan="6" class="muted center-text">ما كاين حتى تسجيل باقي.</td></tr>';
  }

  function exportCsv() {
    const list = rows();
    if (!list.length) { toast('ما كاين ما يتصدّر', 'error'); return; }
    const q = (v) => '"' + String(v == null ? '' : v).replace(/"/g, '""') + '"';
    // ="..." باش Excel ما يحيّدش الصفر اللول ديال الرقم
    const phone = (p) => '"=""' + String(p || '').replace(/"/g, '') + '"""';
    const lines = [['الاسم', 'الهاتف', 'الشعبة / المستوى', 'الغرفة', 'الوقت'].map(q).join(',')]
      .concat(list.map((r) => [q(r.name), phone(r.phone), q(r.major), q(r.room), q(fmtDate(r.at))].join(',')));
    const blob = new Blob(['﻿' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = 'inscriptions-club-' + new Date().toISOString().slice(0, 10) + '.csv';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast(`تصدّرو ${list.length} مسجلين ✅`);
  }

  boot();
})();
