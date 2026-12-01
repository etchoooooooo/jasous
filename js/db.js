/*
 * DB: طبقة صغيرة فوق Firebase Realtime Database.
 * - إلا كانت الإعدادات معمرة فـ config.js → Firebase حقيقي + Anonymous Auth.
 * - إلا لا → وضع تجريبي محلي (localStorage + storage events) باش تجرب بزاف ديال tabs.
 *
 * API:
 *   await DB.init({ sessionPersistence, anonymous })
 *   DB.uid, DB.mode ('firebase' | 'local'), DB.user
 *   DB.get(path) → Promise<value>
 *   DB.set(path, value) / DB.update(path, {relPath: value}) / DB.remove(path)
 *   DB.on(path, cb, errCb) → unsubscribe()
 *   DB.onConnection(cb)
 *   DB.resetIdentity()            // لاعب جديد فنفس الجهاز
 *   DB.signIn(email, pw) / DB.signOut()   // للأدمين
 */
(function () {
  'use strict';
  const cfg = window.FIREBASE_CONFIG || {};
  const IS_FIREBASE = !!(cfg.apiKey && cfg.databaseURL);
  const SDK = 'https://www.gstatic.com/firebasejs/10.12.2/';

  const DB = { mode: IS_FIREBASE ? 'firebase' : 'local', uid: null, user: null };

  const parts = (p) => String(p || '').split('/').filter(Boolean);

  // كيحيّد null/undefined والـobjects الخاويين (بحال Firebase)
  function clean(v) {
    if (v === undefined || v === null) return null;
    if (typeof v !== 'object') return v;
    if (Array.isArray(v)) {
      const arr = v.map(clean).filter((x) => x !== null);
      return arr.length ? arr : null;
    }
    const o = {};
    for (const k of Object.keys(v)) {
      const c = clean(v[k]);
      if (c !== null) o[k] = c;
    }
    return Object.keys(o).length ? o : null;
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = src;
      s.onload = resolve;
      s.onerror = () => reject(new Error('ما قدرناش نحمّلو Firebase. تأكد من الأنترنيت.'));
      document.head.appendChild(s);
    });
  }

  /* ───────────────────────── Firebase ───────────────────────── */
  function firebaseApi() {
    let fdb, fauth;

    function waitUser(anonymous) {
      return new Promise((resolve, reject) => {
        const un = fauth.onAuthStateChanged((u) => {
          if (u || anonymous === false) { un(); resolve(u); }
          else fauth.signInAnonymously().catch((e) => { un(); reject(e); });
        });
      });
    }

    return {
      async init(opts = {}) {
        await loadScript(SDK + 'firebase-app-compat.js');
        await loadScript(SDK + 'firebase-auth-compat.js');
        await loadScript(SDK + 'firebase-database-compat.js');
        // ?test → نسخة Firebase بوحدها (اسم آخر) باش الحساب ديال هاد الـtab ما يأثرش على الـtabs الأخرى
        const name = opts.sessionPersistence ? 'tab-session' : '[DEFAULT]';
        const app = firebase.apps.find((a) => a.name === name)
          || (opts.sessionPersistence ? firebase.initializeApp(cfg, name) : firebase.initializeApp(cfg));
        fdb = app.database();
        fauth = app.auth();
        if (opts.sessionPersistence) {
          await fauth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
        }
        const u = await waitUser(opts.anonymous);
        DB.user = u;
        DB.uid = u ? u.uid : null;
      },
      get: (p) => fdb.ref(p).once('value').then((s) => s.val()),
      set: (p, v) => fdb.ref(p).set(clean(v)),
      update(p, obj) {
        const o = {};
        for (const k of Object.keys(obj)) o[k] = obj[k] === undefined ? null : clean(obj[k]);
        return fdb.ref(p).update(o);
      },
      remove: (p) => fdb.ref(p).remove(),
      on(p, cb, errCb) {
        const r = fdb.ref(p);
        const h = (s) => cb(s.val());
        r.on('value', h, (e) => { console.error(e); if (errCb) errCb(e); });
        return () => r.off('value', h);
      },
      onConnection(cb) {
        const r = fdb.ref('.info/connected');
        const h = (s) => cb(!!s.val());
        r.on('value', h);
        return () => r.off('value', h);
      },
      async resetIdentity() {
        await fauth.signOut();
        const c = await fauth.signInAnonymously();
        DB.user = c.user;
        DB.uid = c.user.uid;
      },
      async signInGoogle() {
        const c = await fauth.signInWithPopup(new firebase.auth.GoogleAuthProvider());
        DB.user = c.user;
        DB.uid = c.user.uid;
      },
      async signIn(email, pw) {
        const c = await fauth.signInWithEmailAndPassword(email, pw);
        DB.user = c.user;
        DB.uid = c.user.uid;
      },
      async signOut() {
        await fauth.signOut();
        DB.user = null;
        DB.uid = null;
      }
    };
  }

  /* ─────────────────────── Local (تجريبي) ─────────────────────── */
  function localApi() {
    const KEY = 'imposter_localdb_v1';
    const UID_KEY = 'imposter_local_uid';
    const listeners = new Set();

    const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; } };

    function getAt(t, p) {
      let n = t;
      for (const k of parts(p)) {
        if (n === null || typeof n !== 'object') return null;
        n = n[k];
      }
      return n === undefined ? null : n;
    }

    function setAt(t, p, v) {
      const ks = parts(p);
      v = clean(v);
      if (!ks.length) return v || {};
      let n = t;
      const stack = [];
      for (let i = 0; i < ks.length - 1; i++) {
        const k = ks[i];
        if (n[k] === null || typeof n[k] !== 'object') n[k] = {};
        stack.push([n, k]);
        n = n[k];
      }
      const last = ks[ks.length - 1];
      if (v === null) delete n[last]; else n[last] = v;
      for (let i = stack.length - 1; i >= 0; i--) {
        const [par, k] = stack[i];
        if (par[k] && typeof par[k] === 'object' && Object.keys(par[k]).length === 0) delete par[k];
        else break;
      }
      return t;
    }

    function notify() {
      const t = read();
      for (const l of listeners) {
        const s = JSON.stringify(getAt(t, l.path));
        if (s !== l.last) {
          l.last = s;
          try { l.cb(JSON.parse(s)); } catch (e) { console.error(e); }
        }
      }
    }
    window.addEventListener('storage', (e) => { if (e.key === KEY) notify(); });

    // Web Locks: كتمنع زوج tabs يكتبو فنفس اللحظة ويمسحو التغييرات ديال بعضياتهم
    function write(fn) {
      const run = () => {
        localStorage.setItem(KEY, JSON.stringify(fn(read())));
        setTimeout(notify, 0);
      };
      if (navigator.locks && navigator.locks.request) return navigator.locks.request('imposter_localdb', run);
      run();
      return Promise.resolve();
    }

    return {
      async init() {
        // sessionStorage: كل tab = لاعب بوحدو، وكيبقى حتى بعد reload
        let id = sessionStorage.getItem(UID_KEY);
        if (!id) {
          id = 'u' + Math.random().toString(36).slice(2, 10);
          sessionStorage.setItem(UID_KEY, id);
        }
        DB.uid = id;
        DB.user = { uid: id, isAnonymous: false, email: 'local' };
      },
      get: (p) => Promise.resolve(JSON.parse(JSON.stringify(getAt(read(), p)))),
      set: (p, v) => write((t) => setAt(t, p, v)),
      update: (p, obj) => write((t) => {
        for (const k of Object.keys(obj)) t = setAt(t, parts(p).concat(parts(k)).join('/'), obj[k]);
        return t;
      }),
      remove: (p) => write((t) => setAt(t, p, null)),
      on(p, cb) {
        const l = { path: p, cb, last: undefined };
        listeners.add(l);
        setTimeout(() => {
          if (!listeners.has(l)) return;
          l.last = JSON.stringify(getAt(read(), p));
          cb(JSON.parse(l.last));
        }, 0);
        return () => listeners.delete(l);
      },
      onConnection(cb) { cb(true); return () => {}; },
      async resetIdentity() {
        sessionStorage.removeItem(UID_KEY);
        await this.init();
      },
      async signIn() {},
      async signInGoogle() {},
      async signOut() {}
    };
  }

  Object.assign(DB, IS_FIREBASE ? firebaseApi() : localApi());
  window.DB = DB;
})();
