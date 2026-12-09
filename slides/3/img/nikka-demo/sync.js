/* 云同步.js：只有放到网上的那一份才加载（云端/build.py 放进去），原型和自测都不用它。
   页面里的顺序：window.CLOUD → /api/boot（带来 window.DATA 清单和 window.REC 云端的记录）→ 这个文件 → 核心.js → 课表.js。
   第一段（马上跑，在 核心.js 之前）：云端的记录和这台设备还没传上去的改动合在一起，写进 dx.v1，核心.js 照常从那里读。
   第二段（页面起来以后）：核心.js 每存一次（window.onAppSave），算出哪几项变了，记进「待传」(dx.pending)，攒一下再传；
     回到前台、连上网、每分钟，从云端取一遍再合。
   记录拆成一项一项（键见 toFlat），云端按「最后收到的」为准，删掉的留记号（functions/api/rec.js 管）。
   待传的存在这台设备上，没网、关掉 app 都丢不了，下次连上网自己补传。 */
(function () {
  'use strict';
  const API = window.CLOUD, KEY = 'dx.v1', PK = 'dx.pending', SK = 'dx.server';
  if (!API) return;
  const lsGet = k => { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} };
  const J = x => JSON.stringify(x === undefined ? null : x);

  /* 状态 ⇄ 一项一项。t|作业键＝打的勾，n|作业键＝作业的备注，cn|课名＝课的备注，c|课名＝课的颜色，a|编号＝自己加的作业 */
  function toFlat(S) {
    const f = {};
    Object.keys(S.ticks || {}).forEach(k => { const t = S.ticks[k] || {}; f['t|' + k] = t.sub ? {at: t.at || '', sub: 1} : {at: t.at || ''}; });      // sub：点了「已经交了」（11/2）
    Object.keys(S.notes || {}).forEach(k => { f['n|' + k] = {x: S.notes[k]}; });
    Object.keys(S.cnotes || {}).forEach(k => { f['cn|' + k] = {x: S.cnotes[k]}; });
    Object.keys(S.colors || {}).forEach(k => { f['c|' + k] = {x: S.colors[k]}; });
    (S.added || []).forEach(a => { f['a|' + a.id] = {course: a.course, title: a.title, due: a.due, how: a.how}; });
    return f;
  }
  function fromFlat(f, notif) {
    const S = {ticks: {}, added: [], notif: !!notif, notes: {}, colors: {}, cnotes: {}};
    Object.keys(f).sort().forEach(key => {
      const v = f[key], i = key.indexOf('|'), p = key.slice(0, i), r = key.slice(i + 1);
      if (!v || typeof v !== 'object' || i < 1 || !r) return;
      if (p === 't') { S.ticks[r] = {at: v.at || new Date().toISOString()}; if (v.sub) S.ticks[r].sub = true; }
      else if (p === 'n' && v.x) S.notes[r] = String(v.x);
      else if (p === 'cn' && v.x) S.cnotes[r] = String(v.x);
      else if (p === 'c' && v.x) S.colors[r] = String(v.x);
      else if (p === 'a' && v.title && v.due) S.added.push({id: r, course: v.course || '', title: v.title, due: v.due, how: v.how || 'utol'});
    });
    return S;
  }
  const merge = (base, pend) => { const m = Object.assign({}, base); Object.keys(pend).forEach(k => { if (pend[k] === null) delete m[k]; else m[k] = pend[k]; }); return m; };

  /* ---------- 第一段：在 核心.js 之前把状态备好 ---------- */
  let pending = lsGet(PK) || {};
  const old = lsGet(KEY), notif0 = !!(old && old.notif);
  /* 云端记录用新的那份：页面带来的（REC，没网时是缓存里的旧页）和上次取到存在本机的（dx.server），谁的时间晚用谁 */
  const saved = lsGet(SK);
  let base = window.REC && typeof window.REC === 'object' ? window.REC : null, baseAt = +window.REC_AT || 0;
  if (saved && saved.rec && (+saved.at || 0) > baseAt) { base = saved.rec; baseAt = +saved.at; }
  if (base) {
    lsSet(SK, {rec: base, at: baseAt});
    lsSet(KEY, fromFlat(merge(base, pending), notif0));
  } else if (old) {
    /* 一次都没从云端取到过（不该发生：页面就是从云端来的）。本机有的先不动，也不当成要传的 */
  }
  let prev = toFlat(lsGet(KEY) || {ticks: {}, added: []});

  /* ---------- 第二段：存一次就记下变了什么，攒一下传上去 ---------- */
  const st = {busy: false, net: true, login: true, lastOk: 0, timer: null};
  window.onAppSave = S => {
    const now = toFlat(S);
    let n = 0;
    new Set(Object.keys(prev).concat(Object.keys(now))).forEach(k => { if (J(prev[k]) !== J(now[k])) { pending[k] = now[k] === undefined ? null : now[k]; n++; } });
    prev = now;
    if (!n) return;
    lsSet(PK, pending); paint();
    clearTimeout(st.timer); st.timer = setTimeout(flush, 700);      // 边打字边存的备注，攒 0.7 秒传一次
  };

  async function call(method, body) {
    const r = await fetch(API, {method, headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store'});
    if (r.status === 401) { st.login = false; throw new Error('login'); }
    if (!r.ok) throw new Error('http ' + r.status);
    st.login = true;
    return r.json();
  }
  async function flush() {
    clearTimeout(st.timer);
    if (st.busy) { st.timer = setTimeout(flush, 800); return; }
    const sent = Object.assign({}, pending);
    if (!Object.keys(sent).length) return pull();
    st.busy = true; paint();
    try {
      await call('POST', sent);
      st.net = true;
      Object.keys(sent).forEach(k => { if (J(pending[k]) === J(sent[k])) delete pending[k]; });     // 传的时候又改了的那项留着，下一轮再传
      lsSet(PK, pending);
    } catch (e) { if (e.message !== 'login') st.net = false; st.busy = false; paint(); onLoginLost(); return; }
    st.busy = false;
    if (Object.keys(pending).length) st.timer = setTimeout(flush, 300); else pull();
  }
  async function pull() {
    if (st.busy) return;
    st.busy = true;
    try {
      const o = await call('GET');
      st.net = true; st.lastOk = Date.now();
      base = o.rec || {}; baseAt = +o.now || Date.now(); lsSet(SK, {rec: base, at: baseAt});
      const S2 = fromFlat(merge(base, pending), (window.App && App._state().notif));
      prev = toFlat(S2);
      if (window.App) App._replace(S2);
      /* 清单在云端换过了（课程那条线传了新的）：不在打字的时候刷新一下页面，拿新清单 */
      if (o.dv && window.DATA && DATA.dv && o.dv !== DATA.dv && !typing() && !document.querySelector('.b-sheet.b-in') && document.visibilityState === 'visible') { st.busy = false; location.reload(); return; }     // 面板开着也先不刷（10/14 晚）；刷之前页面会记住在哪一页（D.html 的 saveView），刷完回到原处
    } catch (e) { if (e.message !== 'login') st.net = false; onLoginLost(); }
    st.busy = false; paint();
  }
  const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'TEXTAREA' || a.tagName === 'INPUT'); };
  /* 口令那一年过了（或 cookie 被清了）：不在打字时，去输口令的那一页；待传的留在本机，输完口令接着传。
     带 ?relogin=1：sw.js 认这个，不拿手机里存着的页面顶上（不然一刷新又是存着的那一份，转圈） */
  function onLoginLost() { if (!st.login && !typing() && !document.querySelector('.b-sheet.b-in') && document.visibilityState === 'visible') location.replace('/?relogin=1'); }

  /* 设置页那一行「和云端」 */
  function text() {
    const n = Object.keys(pending).length;
    if (!st.login) return ['登录过期了，刷新一下重新输口令', 'warn'];
    if (!st.net) return [n ? '没连上网，' + n + ' 处改动先存在这台设备上' : '没连上网', n ? 'warn' : ''];
    if (n || st.busy) return ['正在传', ''];
    if (!st.lastOk) return ['打开时对过', ''];
    const m = Math.floor((Date.now() - st.lastOk) / 60000);
    return [m < 1 ? '刚刚对过' : m < 60 ? m + ' 分钟前对过' : new Date(st.lastOk).getHours() + ':' + String(new Date(st.lastOk).getMinutes()).padStart(2, '0') + ' 对过', ''];
  }
  function paint() {
    if (window.onSyncChange) try { window.onSyncChange(); } catch (e) {}      // 今天页顶上那一条
    const el = document.getElementById('set-sync'); if (!el) return; const t = text(); el.lastElementChild.textContent = t[0]; el.classList.toggle('b-sline--warn', !!t[1]);
  }
  const state = () => ({login: st.login, net: st.net, pending: Object.keys(pending).length});
  window.Sync = {text, state, flush, pull, get pending() { return Object.assign({}, pending); }};

  function start() {
    st.lastOk = baseAt;                // 页面带来的那份记录是什么时候的（没网时从缓存打开，就是上次的时间）
    if (Object.keys(pending).length) flush();
    setInterval(() => { if (document.visibilityState === 'visible') flush(); else paint(); }, 60000);
    setInterval(paint, 15000);
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') flush(); });
    window.addEventListener('online', () => flush());
    window.addEventListener('offline', () => { st.net = false; paint(); });
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});     // 没网也能打开（sw.js 管）
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
