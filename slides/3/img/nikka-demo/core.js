/* 核心.js：数据、状态、时间、提醒、课表判断。几版设计共用，只管逻辑，不管长相。
   页面里先放 <script src="数据.js"></script>（定义 window.DATA），再放这个文件，然后用 window.App。
   状态只存在这个浏览器里（localStorage: proto.yaojiao.v5），不碰项目里的 记录.json。 */
(function () {
  const DATA = window.DATA, HOUR = 3600000, DAY = 86400000;
  const P = [[8, 30, 10, 15], [10, 25, 12, 10], [13, 0, 14, 45], [14, 55, 16, 40], [16, 50, 18, 35]];
  const DAYS = '月火水木金', WD = '日月火水木金土';
  const pad = n => String(n).padStart(2, '0');
  /* CLOUD：放到网上的那一份（build.py 打包时放进 window.CLOUD）。这时状态存在 dx.v1，由 云同步.js 和云端对；网址上的原型参数（fake、selftest、show 这些）一律不认，免得点错链接改了真数据 */
  const CLOUD = !!window.CLOUD;
  const KEY = CLOUD ? 'dx.v1' : 'proto.yaojiao.v5';
  const fresh = () => ({ticks: JSON.parse(JSON.stringify(DATA.ticks || {})), added: [], notif: false, notes: {}, colors: {}, cnotes: {}});      // cnotes：每门课自己写的备注，按课名存
  const fix = s => { if (s && s.ticks && s.added) { s.notes = s.notes || {}; s.colors = s.colors || {}; s.cnotes = s.cnotes || {}; return s; } return null; };
  function load() { try { const s = fix(JSON.parse(localStorage.getItem(KEY) || 'null')); if (s) return s; } catch (e) {} return fresh(); }
  const param = k => CLOUD ? null : new URLSearchParams(location.search).get(k);
  let S = load(), FAKE = param('fake') || null;
  const LING = new Set(), TM = {}, subs = [];
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} if (window.onAppSave) window.onAppSave(S); };
  const emit = () => subs.forEach(f => f());
  let FLOW = false, T0 = 0;      // FLOW：假装的时间照样一秒一秒往前走（看倒计时用）。自测里不开，免得字跟着变
  const now = () => FAKE ? new Date(+new Date(FAKE) + (FLOW ? Date.now() - T0 : 0)) : new Date();

  const md = d => (d.getMonth() + 1) + '/' + d.getDate();
  const hm = d => d.getHours() + ':' + pad(d.getMinutes());
  const mdw = d => md(d) + '（' + WD[d.getDay()] + '）';
  const at = (date, h, m) => { const d = new Date(date); d.setHours(h, m, 0, 0); return d; };
  const day0 = d => at(d, 0, 0);
  function span(ms) {
    const m = Math.max(1, Math.round(ms / 60000));
    if (m < 60) return m + ' 分钟';
    if (ms < DAY) { const h = Math.floor(m / 60), r = m % 60; return h + ' 小时' + (r ? ' ' + r + ' 分' : ''); }
    return Math.floor(ms / DAY) + ' 天';
  }
  function leftLabel(ms) {
    if (ms < 0) { const o = -ms; return '过期 ' + (o < HOUR ? Math.max(1, Math.round(o / 60000)) + ' 分钟' : o < DAY ? Math.max(1, Math.round(o / HOUR)) + ' 小时' : Math.floor(o / DAY) + ' 天'); }
    if (ms < HOUR) return '还剩 ' + Math.max(1, Math.round(ms / 60000)) + ' 分钟';
    if (ms < DAY) return '还剩 ' + Math.max(1, Math.round(ms / HOUR)) + ' 小时';
    if (ms < 3 * DAY) { const d = Math.floor(ms / DAY), h = Math.round((ms - d * DAY) / HOUR); return '还剩 ' + (h === 24 ? (d + 1) + ' 天' : d + ' 天' + (h ? ' ' + h + ' 小时' : '')); }
    return '还剩 ' + Math.floor(ms / DAY) + ' 天';
  }
  /* 提醒的时间：3 天前那天早 8 点的汇总、24 小时前、最后 3 小时（当面交的是前一晚 19 点）。落在 0 到 7 点的提前到前一晚 22 点。 */
  function reminders(d) {
    const due = new Date(d.due), out = [];
    const quiet = t => t.getHours() < 7 ? at(new Date(t - DAY), 22, 0) : t;
    const t72 = new Date(due - 72 * HOUR); let dg = at(t72, 8, 0); if (dg < t72) dg = new Date(+dg + DAY);
    out.push({t: dg, what: '早上汇总'});
    out.push({t: quiet(new Date(due - 24 * HOUR)), what: ''});
    out.push({t: d.how === 'face' ? at(new Date(due - DAY), 19, 0) : quiet(new Date(due - 3 * HOUR)), what: ''});
    const seen = new Set(), n = now();
    return out.filter(r => r.t < due && r.t > n && !seen.has(+r.t) && seen.add(+r.t)).sort((a, b) => a.t - b.t)
      .map(r => ({t: r.t, text: mdw(r.t) + ' ' + hm(r.t) + (r.what ? ' ' + r.what : '')}));
  }

  /* 课的颜色。十二个现成的颜色，每个三档：soft 是淡底（课表色块、小标签的底），deep 是深色（小圆点、描边、正在上课的强调），ink 是压在淡底上的字。
     每门课有一个默认色，俊博可以自己改（setColor），改了以后所有用到颜色的地方一起变。 */
  const PALETTE = [
    {id: 'red', name: '红', soft: '#FDE2E0', deep: '#D9483B', ink: '#7A1F17'},
    {id: 'orange', name: '橙', soft: '#FFE6CF', deep: '#E07A1F', ink: '#7A3E0A'},
    {id: 'yellow', name: '黄', soft: '#FBF0C4', deep: '#C99A0A', ink: '#6B5200'},
    {id: 'lime', name: '黄绿', soft: '#E6F3C9', deep: '#7BA318', ink: '#3F5607'},
    {id: 'green', name: '绿', soft: '#D8F0DC', deep: '#2E9A4F', ink: '#175229'},
    {id: 'teal', name: '青绿', soft: '#D2F0EC', deep: '#1E9C92', ink: '#0E534D'},
    {id: 'sky', name: '天蓝', soft: '#D6ECFA', deep: '#2488CF', ink: '#0F4A75'},
    {id: 'blue', name: '蓝', soft: '#DDE4FB', deep: '#4466DD', ink: '#1F3380'},
    {id: 'purple', name: '紫', soft: '#E8DEFA', deep: '#7A52D1', ink: '#3E2580'},
    {id: 'magenta', name: '粉紫', soft: '#F6DDF3', deep: '#B84CAE', ink: '#66235F'},
    {id: 'pink', name: '粉', soft: '#FCDDE8', deep: '#D94C7F', ink: '#7A2142'},
    {id: 'gray', name: '灰', soft: '#E9E8E4', deep: '#77756E', ink: '#3D3C38'}
  ];
  const DEFAULT_COLOR = ['sky', 'orange', 'green', 'pink', 'purple', 'yellow', 'teal', 'red', 'lime', 'blue'];   // 按 DATA.courses 的顺序，课表上挨着的课颜色分得开
  /* 深色（10/16 第三批，他挑了乙 纯黑）：同样十二色、同样的 id，换一套亮度。deep 提亮（蓝、紫、灰提得最多，原来压在黑底上看不见），
     ink 改成很浅的同色，soft 是 deep 按 30% 压在黑底上的暗色底。选深浅记在这台设备上（localStorage dx.theme），不跟云同步。
     10/16 傍晚他又要了「跟随系统」：dx.theme 存 'dark'／'auto'，没存是浅色（从来没选过的设备不会突然变深） */
  const DARK = {red: ['#F2604F', '#FFC2BA'], orange: ['#F28C33', '#FFD0A3'], yellow: ['#E2B523', '#F8E29A'], lime: ['#9BC42F', '#D9EFA6'],
    green: ['#3FB866', '#AEEABF'], teal: ['#2EBBAE', '#A6EAE2'], sky: ['#40A6EE', '#B2DCF9'], blue: ['#7690F7', '#C6D1FF'],
    purple: ['#A283F2', '#DCCFFF'], magenta: ['#D46ECB', '#F5C6EF'], pink: ['#F06D9B', '#FFC5D8'], gray: ['#A19F97', '#E2E0DA']};
  const onBlack = (h, a) => '#' + [1, 3, 5].map(i => Math.round(parseInt(h.slice(i, i + 2), 16) * a).toString(16).padStart(2, '0')).join('').toUpperCase();
  const PALETTE_DK = PALETTE.map(p => Object.assign({}, p, {deep: DARK[p.id][0], ink: DARK[p.id][1], soft: onBlack(DARK[p.id][0], .30)}));
  let THEME = 'light'; try { const t = localStorage.getItem('dx.theme'); if (t === 'dark' || t === 'auto') THEME = t; } catch (e) {}
  const MQ = window.matchMedia ? matchMedia('(prefers-color-scheme: dark)') : null;
  const isDark = () => THEME === 'dark' || (THEME === 'auto' && !!MQ && MQ.matches);      // 现在到底是不是深色（跟随系统时看手机）
  const pals = () => isDark() ? PALETTE_DK : PALETTE;
  function paintTheme() {        // <html data-theme> 和状态栏那一条的颜色（theme-color）
    const d = isDark(), r = document.documentElement; if (d) r.setAttribute('data-theme', 'dark'); else r.removeAttribute('data-theme');
    const mt = document.querySelector('meta[name=theme-color]'); if (mt) mt.setAttribute('content', d ? '#000000' : '#FAF9F7');
  }
  const pal = id => pals().find(p => p.id === id) || pals()[PALETTE.length - 1];
  function color(name) {
    if (S.colors[name]) return pal(S.colors[name]);
    const i = DATA.courses.findIndex(c => c.name === name);
    return i < 0 ? pal('gray') : pal(DEFAULT_COLOR[i % DEFAULT_COLOR.length]);
  }
  const HOW = {utol: 'UTOL 交', face: '当面交', other: '', exam: ''};
  const raw = () => DATA.deadlines.concat(S.added.map(a => ({k: '加|' + a.id, course: a.course, title: a.title, due: a.due, src: '', utol: false, exam: false, how: a.how, mine: true})));
  /* 把一条要交的算成页面好用的样子 */
  function view(d) {
    if (S.ticks[d.k] && S.ticks[d.k].sub && !d.exam) d = Object.assign({}, d, {utol: true, miss: false});      // 11/2：打勾后点了「已经交了」，等不到晚上对 UTOL，先当成交了（绿勾）
    const n = now(), due = new Date(d.due), ms = due - n, ticked = !!S.ticks[d.k], ling = LING.has(d.k);
    const dd = Math.round((day0(due) - day0(n)) / DAY);          // 差几个日历日
    const fin = d.exam ? dd < 0 : (d.utol || (ticked && !ling));   // 考试到当天夜里才算考完（课程.py 里考试的钟点是 0:00，不能按它算）
    const time = d.exam ? '' : ' ' + pad(due.getHours()) + ':' + pad(due.getMinutes());
    let bucket, dueShort;
    if (ms < 0 && !d.exam) { bucket = 'over'; dueShort = mdw(due) + time; }
    else if (dd === 0) { bucket = 'today'; dueShort = '今天' + time; }
    else if (dd === 1) { bucket = 'tomorrow'; dueShort = '明天' + time; }
    else if (dd < 7 && due <= sunday(n)) { bucket = 'week'; dueShort = mdw(due) + time; }
    else { bucket = 'later'; dueShort = md(due) + time; }
    if (d.exam) bucket = 'exam';
    return {
      k: d.k, course: d.course, title: d.title, src: d.src, mine: !!d.mine, url: d.url || '',     // url：UTOL 上这一份的提交页（每晚对 UTOL 读下来的，11/2 起）
      exam: !!d.exam, utol: !!d.utol, how: d.how, howText: HOW[d.how] || '',
      due, ms, ticked, lingering: ling, fin, bucket, dayDiff: dd,           // dayDiff：离今天几个日历日（负数是已经过去的日子）
      note: S.notes[d.k] || '',                                         // 俊博自己写的备注
      color: color(d.course),                                            // 这门课的颜色 {id,name,soft,deep,ink}
      kind: d.exam ? 'exam' : d.how,                                     // 筛选用：'utol' | 'face' | 'other' | 'exam'
      overdue: !d.exam && !d.utol && !ticked && ms < 0,
      urgent: !d.exam && !d.utol && !ticked && ms < 48 * HOUR,       // 48 小时内或已过期：要用警示色
      dueText: mdw(due) + time,                                       // 10/12（月） 22:00
      dueShort,                                                       // 今天 22:00 ／ 明天 08:30 ／ 10/15（木） 22:00 ／ 10/22 22:00
      leftText: d.exam ? (dd > 0 ? '还有 ' + dd + ' 天' : dd === 0 ? '今天考' : '考完了') : leftLabel(ms),   // 还剩 21 小时
      miss: !!d.miss && !d.utol,                                      // 10/16：截止过了、每晚对 UTOL 时还没看到提交（生成数据.py 的 merge_auto 标的）
      doneText: d.utol ? 'UTOL 已交' : ticked ? (d.miss ? 'UTOL 没看到提交' : md(new Date(S.ticks[d.k].at)) + ' 做完') : '',
      reminders: (d.exam || d.utol || ticked) ? [] : reminders(d)
    };
  }
  function sunday(n) { const s = at(new Date(+day0(n) + ((7 - n.getDay()) % 7) * DAY + 12 * HOUR), 23, 59); s.setSeconds(59); return s; }
  const all = () => raw().map(view).sort((a, b) => a.due - b.due);

  /* 课表 */
  const courses = DATA.courses.map((c, i) => Object.assign({hue: i}, c));
  const slotCourse = (di, p) => courses.find(c => c.slots.some(s => s[0] === DAYS[di] && s[1] === p));
  const held = (c, date) => !c.dates || c.dates.includes(md(date));
  function nextClass(from) {
    for (let off = 0; off < 14; off++) {
      const date = new Date(+day0(from) + off * DAY + 12 * HOUR), w = date.getDay();
      if (w < 1 || w > 5) continue;
      for (let p = 1; p <= 5; p++) {
        const c = slotCourse(w - 1, p), start = at(date, P[p - 1][0], P[p - 1][1]);
        if (c && held(c, date) && start > from) return {c, p, date, start};
      }
    }
    return null;
  }
  function tt() {
    const n = now(), w = n.getDay();
    let cur = null;
    if (w >= 1 && w <= 5) for (let p = 1; p <= 5; p++) {
      const s = at(n, P[p - 1][0], P[p - 1][1]), e = at(n, P[p - 1][2], P[p - 1][3]);
      if (n >= s && n < e) { const c = slotCourse(w - 1, p); cur = {p, c: c && held(c, n) ? c : null, start: s, end: e}; }
    }
    const next = nextClass(n), sameDay = !!next && md(next.date) === md(n);
    let mon = at(new Date(+n - ((w + 6) % 7) * DAY), 12, 0);
    if (w === 0 || w === 6) mon = new Date(+mon + 7 * DAY);            // 周末看下一周
    const week = [0, 1, 2, 3, 4].map(i => {
      const date = new Date(+mon + i * DAY), isToday = md(date) === md(n);
      return {day: DAYS[i], date, md: md(date), isToday, cells: [1, 2, 3, 4, 5].map(p => {
        const c = slotCourse(i, p) || null, on = !!c && held(c, date);
        return {p, c, on, cur: on && isToday && !!cur && cur.p === p, next: !(cur && cur.c) && !!next && on && next.p === p && md(next.date) === md(date)};   // 这周不上的课不算「上课中」；空堂时也标下一节
      })};
    });
    const anyToday = w >= 1 && w <= 5 && week.some(d => d.isToday && d.cells.some(x => x.on));
    const nxTxt = next ? (sameDay ? '' : DAYS[next.date.getDay() - 1] + '（' + md(next.date) + '）') + next.p + ' 限 ' + hm(next.start) + '　' + next.c.name : '';
    let main, sub, line;
    if (cur && cur.c) { main = '现在　' + cur.p + ' 限　' + cur.c.name; sub = '到 ' + hm(cur.end) + '，还有 ' + span(cur.end - n); line = '现在 ' + cur.p + ' 限　' + cur.c.name; }
    else if (cur) { main = '现在　' + cur.p + ' 限　没课'; sub = next ? '下一节　' + nxTxt : ''; line = '现在 ' + cur.p + ' 限没课'; }
    else if (next && sameDay) { main = '下一节　' + nxTxt; sub = '还有 ' + span(next.start - n); line = '下一节 ' + next.p + ' 限 ' + hm(next.start) + '　' + next.c.name; }
    else { main = anyToday ? '今天的课上完了' : '今天没课'; sub = next ? '下一节　' + nxTxt : ''; line = next ? '下一节 ' + DAYS[next.date.getDay() - 1] + ' ' + next.p + ' 限　' + next.c.name : ''; }
    return {now: n, cur, next, sameDay, anyToday, week, statusMain: main, statusSub: sub, nowLine: line,
      nowMin: n.getHours() * 60 + n.getMinutes() + n.getSeconds() / 60,        // 现在是今天的第几分钟（画「现在」那条线用）
      periods: P.map((x, i) => ({p: i + 1, start: x[0] + ':' + pad(x[1]), end: x[2] + ':' + pad(x[3]), s: x[0] * 60 + x[1], e: x[2] * 60 + x[3]}))};   // s、e：这一限从今天第几分钟到第几分钟
  }

  function untick(k) { delete S.ticks[k]; LING.delete(k); clearTimeout(TM[k]); save(); emit(); }
  if (MQ) { const f = () => { if (THEME === 'auto') { paintTheme(); emit(); } }; if (MQ.addEventListener) MQ.addEventListener('change', f); else if (MQ.addListener) MQ.addListener(f); }
  window.App = {
    HOUR, DAY, courses, checked: new Date(DATA.checked),
    fmt: {md, hm, mdw, span, pad},
    now, on: f => subs.push(f),
    /* 颜色：palette 是十二个可选的颜色；color(课名) 取这门课现在的颜色；setColor(课名, 颜色id) 改；传空的 id 是改回默认 */
    get palette() { return pals(); }, color,
    /* 深浅：theme 是他选的那一样 'light'／'dark'／'auto'（跟随系统）；dark 是现在实际是不是深色。
       setTheme 换 <html data-theme>、状态栏那一条的颜色（theme-color），再让页面重画（课的颜色跟着换） */
    get theme() { return THEME; },
    get dark() { return isDark(); },
    setTheme(m) {
      THEME = m === 'dark' || m === 'auto' ? m : 'light';
      try { if (THEME === 'light') localStorage.removeItem('dx.theme'); else localStorage.setItem('dx.theme', THEME); } catch (e) {}
      paintTheme(); emit();
    },
    colorUsers: id => DATA.courses.map(c => c.name).filter(n => color(n).id === id),      // 现在哪几门课在用这个颜色（几门课可以用同一个颜色，选色时提示一下）
    colorIsCustom: name => !!S.colors[name],                                             // 这门课的颜色是不是他自己改过的
    setColor(name, id) { if (id) S.colors[name] = id; else delete S.colors[name]; save(); emit(); },
    /* 备注：给一条要交的写一句自己的话。setNote(k, '') 是清掉。quiet 为真时只存不通知页面（边打字边存的时候用，免得重画把输入框冲掉） */
    /* 课的备注：给一门课写几句自己的话。和作业的备注一样，quiet 为真时只存不通知页面 */
    courseNote: name => S.cnotes[name] || '',
    setCourseNote(name, text, quiet) { text = (text || '').trim(); if (text) S.cnotes[name] = text; else delete S.cnotes[name]; save(); if (!quiet) emit(); },
    setNote(k, text, quiet) { text = (text || '').trim(); if (text) S.notes[k] = text; else delete S.notes[k]; save(); if (!quiet) emit(); },
    get notif() { return S.notif; },
    setNotif(v) { S.notif = !!v; save(); emit(); },
    all,                                                    // 全部（含考试、含已完成），按期限排
    todo: () => all().filter(v => !v.exam && !v.fin),       // 还没做完的（刚打勾、还停在原地的也在这里，v.lingering 为真）
    exams: () => all().filter(v => v.exam && !v.fin),
    done: () => all().filter(v => v.fin).sort((a, b) => new Date((S.ticks[b.k] || {}).at || b.due) - new Date((S.ticks[a.k] || {}).at || a.due)),
    get: k => all().find(v => v.k === k) || null,
    search(q) { q = q.trim().toLowerCase(); return q ? all().filter(v => (v.course + ' ' + v.title + ' ' + v.note).toLowerCase().includes(q)) : []; },   // 课名、作业名、备注都搜
    urgentCount: () => all().filter(v => !v.exam && !v.fin && !v.ticked && v.ms < DAY).length,     // 底栏小数字：24 小时内没做完的加已过期的
    /* 打勾／取消。打勾后这一条会「停在原地」lingerMs 毫秒（v.lingering 为真，v.ticked 为真），到点后才算进已完成并再通知一次页面。
       返回值：'ticked' 或 'unticked'。撤销就再调一次 untick(k)。 */
    tick(k, lingerMs) {
      if (S.ticks[k]) { untick(k); return 'unticked'; }
      S.ticks[k] = {at: new Date().toISOString()}; LING.add(k); save(); emit();
      clearTimeout(TM[k]); TM[k] = setTimeout(() => { LING.delete(k); emit(); }, lingerMs == null ? 1100 : lingerMs);
      return 'ticked';
    },
    untick,
    /* 11/2：打勾后的面板里点「已经交了」。勾上多记一个 sub，跟着勾一起同步；放回没做完（untick）就一起没了 */
    markSub(k) { if (!S.ticks[k]) S.ticks[k] = {at: new Date().toISOString()}; S.ticks[k].sub = true; LING.delete(k); clearTimeout(TM[k]); save(); emit(); },
    /* 加一条。o = {course, title, date:'2026-10-14', time:'22:00', how:'utol'|'face'|'other'}。成功返回 {k}，不行返回 {error:'一句话'} */
    add(o) {
      const title = (o.title || '').trim();
      if (!title) return {error: '写一下要交的是什么'};
      if (!o.date || !o.time) return {error: '期限的日子和时间都要填'};
      const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
      S.added.push({id, course: o.course, title, due: o.date + 'T' + o.time, how: o.how || 'utol'}); save(); emit();
      return {k: '加|' + id};
    },
    /* 删掉自己加的一条。返回一个撤销函数 */
    remove(k) {
      const id = k.slice(2), old = S.added.find(x => x.id === id), ot = S.ticks[k]; if (!old) return () => {};
      S.added = S.added.filter(x => x.id !== id); const on = S.notes[k]; delete S.ticks[k]; delete S.notes[k]; save(); emit();
      return () => { S.added.push(old); if (ot) S.ticks[k] = ot; if (on) S.notes[k] = on; save(); emit(); };
    },
    /* 恢复成刚打开的样子。返回撤销函数 */
    reset() { if (CLOUD) return () => {}; const old = S; S = fresh(); LING.clear(); save(); emit(); return () => { S = old; save(); emit(); }; },
    tt,
    course(name) {
      const c = courses.find(x => x.name === name); if (!c) return null;
      const n = now();
      const upcoming = (c.dates || []).map(s => { const [m, d] = s.split('/').map(Number); return new Date(m >= 9 ? 2026 : 2027, m - 1, d, 23, 59); }).filter(d => d >= n).slice(0, 3).map(md);
      return {name: c.name, teacher: c.teacher, hue: c.hue, color: color(c.name), lec: c.lec, slotsText: c.slots.map(s => s[0] + ' ' + s[1] + ' 限').join('、'), upcoming, items: all().filter(v => v.course === name)};
    },
    /* 原型专用：假装现在是别的时间 */
    fakes: [['现在', null], ['火 2 限上课中', '2026-10-13T11:00'], ['火 午休', '2026-10-13T12:30'], ['木 1 限上课中', '2026-10-15T09:00'], ['金 5 限上课中', '2026-10-16T17:30'], ['土', '2026-10-17T10:00'], ['考试当天', '2026-11-19T09:00'], ['今晚 20:00', '2026-10-12T20:00'], ['金 夜里 23:00', '2026-10-09T23:00']],
    get fake() { return FAKE; },
    setFake(v, flow) { if (CLOUD) return; FAKE = v || null; FLOW = !!flow && !!FAKE; T0 = Date.now(); emit(); },
    param,
    cloud: CLOUD,
    /* 给 云同步.js 用：拿现在的状态；换成云端合好的状态（不再往回存、不触发 onAppSave）。新状态和现在一样时什么都不做 */
    _state: () => S,
    _replace(s2) { s2 = fix(s2); if (!s2) return false; s2.notif = S.notif; if (JSON.stringify(s2) === JSON.stringify(S)) return false; S = s2; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} emit(); return true; }
  };
  setInterval(emit, 30000);
})();
