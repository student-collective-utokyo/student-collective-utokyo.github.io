/* 通知.js：到点提醒在页面这一头（10/16）。只有放到网上的那一份才加载（云端/build.py 放进去），原型和自测都不用它。
   做三件事：
   · 开／关这台设备的通知：问 iPhone 要权限 → 向推送服务要一个地址 → 交给云端（/api/push）登记。关掉就反过来。
   · 「发一条试试」：让云端马上发一条到这台设备。
   · 图标右上角的数字：页面开着时跟着底栏的小数字走（24 小时内没做完的加已过期的）。
   真正到点发提醒的是云端的定时程序（云端/提醒/），规则和页面上写的一样（核心.js 的 reminders）。
   iPhone 的规矩：要从主屏幕上的图标打开，才有通知可开；权限只能在点了按钮的那一下里要。
   这台设备开没开，以「浏览器手里有没有推送地址、权限给没给」为准，页面上的开关（App.notif）跟着它对一下。
   10/26 语言：每次交给云端都带上这台设备现在的语言（lang＝'zh'｜'ja'，语言.js 的 I18N.lang），云端按它写通知的中文或日语。
   换语言时 语言.js 会重开页面，打开时的 check() 本来就会把推送地址再交一次，语言就跟着报上去了，不用重新订阅。 */
(function () {
  'use strict';
  if (!window.CLOUD || !window.App) return;
  const API = '/api/push', KK = 'dx.pushkey';
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const ub = s => { const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)); return Uint8Array.from(b, c => c.charCodeAt(0)); };
  const ios = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const home = navigator.standalone === true || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
  const st = {busy: false, err: ''};
  const lang = () => (window.I18N ? I18N.lang : 'zh');
  /* 10/26：把语言也告诉 sw.js（它读不到 localStorage，读得到 Cache Storage）。sw.js 只拿它换没网时那一句和通知的备用标题 */
  try { if (window.caches) caches.open('dx-pref').then(c => c.put('/_pref/lang', new Response(lang()))).catch(() => {}); } catch (e) {}

  /* 这台设备能不能开：'ok' 能｜'home' 要先从主屏幕打开｜'denied' 被关掉了｜'none' 这个浏览器不支持 */
  function can() {
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) return ios && !home ? 'home' : 'none';
    if (Notification.permission === 'denied') return 'denied';
    return 'ok';
  }
  const call = (method, body) => fetch(API, {method, headers: body ? {'Content-Type': 'application/json'} : {}, body: body ? JSON.stringify(body) : undefined, credentials: 'same-origin', cache: 'no-store'})
    .then(r => r.json().catch(() => ({})).then(j => { if (!r.ok) throw new Error(j.error || ('http ' + r.status)); return j; }));
  async function key() {
    const k = lsGet(KK); if (k) return k;
    const j = await call('GET'); if (!j.key) throw new Error('nokey'); lsSet(KK, j.key); return j.key;
  }
  const reg = () => navigator.serviceWorker.ready;
  async function current() { try { return await (await reg()).pushManager.getSubscription(); } catch (e) { return null; } }
  function paint() { if (window.onPushChange) try { window.onPushChange(); } catch (e) {} }

  /* 开：一定要在点按钮的那一下里调（iPhone 只认那一下要权限），所以第一句就是要权限，前面不能有 await */
  function on() {
    if (st.busy || can() !== 'ok') return Promise.resolve(false);
    st.busy = true; st.err = ''; paint();
    const ask = Notification.permission === 'granted' ? Promise.resolve('granted') : Notification.requestPermission();
    return Promise.resolve(ask).then(async p => {
      if (p !== 'granted') { st.err = p === 'denied' ? '' : '没给通知权限，再点一次开关试试。'; return false; }
      const k = await key(), r = await reg();
      let sub = await r.pushManager.getSubscription();
      if (!sub) sub = await r.pushManager.subscribe({userVisibleOnly: true, applicationServerKey: ub(k)});
      await call('POST', {sub: sub.toJSON(), lang: lang()});
      App.setNotif(true); badge();
      return true;
    }).catch(e => { st.err = '没开成（' + (e && e.message || e) + '），连着网再试一次。'; return false; })
      .finally(() => { st.busy = false; paint(); });
  }
  async function off() {
    if (st.busy) return; st.busy = true; st.err = ''; paint();
    try {
      const sub = await current();
      if (sub) { const ep = sub.endpoint; try { await sub.unsubscribe(); } catch (e) {} try { await call('DELETE', {ep}); } catch (e) {} }
      App.setNotif(false);
      if (navigator.clearAppBadge) navigator.clearAppBadge().catch(() => {});
    } finally { st.busy = false; paint(); }
  }
  /* 发一条试试：返回 true 是推送服务收下了（几秒内到）；没收下返回推送服务回的状态码和原因（文字） */
  async function test() {
    const sub = await current(); if (!sub) { App.setNotif(false); paint(); return false; }
    const j = await call('POST', {sub: sub.toJSON(), lang: lang(), test: true}); return j.ok ? true : (j.status || 0) + (j.err ? ' ' + j.err : '');
  }
  /* 图标上的数字。没给通知权限时 iPhone 不显示，调了也没事 */
  let bt = null;
  function badge() {
    clearTimeout(bt);
    bt = setTimeout(() => { if (!navigator.setAppBadge || !App.notif) return; const n = App.urgentCount(); (n ? navigator.setAppBadge(n) : navigator.clearAppBadge()).catch(() => {}); }, 300);
  }
  /* 打开时对一下：浏览器手里没有推送地址了（被系统收回、权限被关）就把开关拨回去；有就再交给云端一次（云端那边丢了也能补上） */
  async function check() {
    if (can() === 'ok') key().catch(() => {});        // 先把公钥取好存着：点开关时「权限 → 订阅」中间不再有网络请求（iPhone 可能要求订阅也紧跟在点击后面）
    if (can() !== 'ok') { if (App.notif && can() !== 'home') App.setNotif(false); paint(); return; }
    const sub = await current();
    if (!sub || Notification.permission !== 'granted') { if (App.notif) App.setNotif(false); paint(); return; }
    if (!App.notif) App.setNotif(true);
    call('POST', {sub: sub.toJSON(), lang: lang()}).catch(() => {});      // 每次打开都交一次：语言换了也在这里报上去
    badge(); paint();
  }

  window.Push = {can, on, off, test, get busy() { return st.busy; }, get err() { return st.err; }, iosHome: ios && !home, testSite: /-test\./.test(location.host)};
  App.on(badge);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', check); else check();
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') badge(); });
})();
