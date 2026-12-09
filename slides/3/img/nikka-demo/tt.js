/* 课表.js：共用的「时间表」组件。先放 数据.js、核心.js，再放这个文件，然后用 window.TT。

   用法
     TT.mount(容器元素, {onCourse: 课名 => 打开这门课的面板, onItem: k => 打开这一条要交的详情});
     · 两个回调都可以不传；老的调用（只传 onCourse）照样能用。
     · 对同一个容器可以反复调用：只会有一份，监听也只挂一次，第二次起只是换 opts 并重画。
     · 组件占满容器的宽，自己不加左右边距。里面自带「时间表」大标题、一天／整周的切换、「要交的」开关、现在的状态。
     · 数据变了（App.on）自己重画；另外自己每 30 秒走一次，「现在」那条线、各处的「还有多久」跟着走。
     · 容器宽 700 以上时字和间距放大一档，没选过的话默认看整周；窄的时候默认看一天。
     · 视图存在 localStorage 的 proto.yaojiao.ttview（day／week；存着别的值，比如老的 count，就当没选过），「要交的」开关存 proto.yaojiao.ttdue（1／0）。
       地址带 ?ttview=day|week、?ttdue=0|1 优先；?ttday=火 指定一天视图看哪天。

   竖方向：一天、整周的表会量着窗口的高，正好装进一屏（见 fit）：
       一分钟几个像素 = （窗口高 − 表顶离窗口顶的距离 − 底下要让开的 --tt-bottom）÷ 整段的格分钟数，夹在 0.6 到 1 之间（宽容器到 1.1）。
       开着「要交的」时表拉到 24:00，18:35 以后每分钟只算半格（EVE）。夹到 0.6 还装不下就自然能滚，标题、切换、星期那一行贴在顶上。

   宿主页面可以盖的 CSS 变量（写在容器或它的任何上层元素上）
     --tt-ink 主字  --tt-soft 次字  --tt-faint 淡字  --tt-line 细线  --tt-bg 页面底
     --tt-today 今天那列的淡底  --tt-now 「现在」那条线  --tt-over 过期没交的警示色  --tt-chip 作业小标签的底（默认白）
     --tt-bottom 表底下要让开多高（默认 112px，宿主的悬浮底栏）  --tt-top 贴顶的那两行离窗口顶多远（默认 0）
     --tt-m 一分钟画几个像素（设了就不再量窗口）
   课的颜色只从 App.color(课名) 取。类名全是 tt- 开头。 */
(function () {
  'use strict';
  const App = window.App, K_VIEW = 'proto.yaojiao.ttview', K_DUE = 'proto.yaojiao.ttdue';
  const DAYMS = 86400000, WD = '日月火水木金土', EVE = 0.5, VIEWS = ['day', 'week'];
  const insts = [];
  let hooked = false;
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'}[c]));
  const param = k => { try { return new URLSearchParams(location.search).get(k); } catch (e) { return null; } };
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const dkey = d => d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate();
  const r2 = x => Math.round(x * 100) / 100;
  const left = v => v.leftText.replace(/^还剩/, '还有');                 // 这个组件里一律说「还有」
  const cvars = c => '--c-soft:' + c.soft + ';--c-deep:' + c.deep + ';--c-ink:' + c.ink;

  /* 每一格的位置都用同一套算式：--i 第几列，--s 离表顶几「格分钟」，--d 多少格分钟；--_n 一共几列，--_a 左边时间那一栏的宽，--_g 列和列的间隔，--_m 一分钟几个像素。
     「格分钟」：18:35 以前就是离 8:30 的分钟数；18:35 以后每一分钟只算 EVE 格分钟（见 mkV）。 */
  const COL = 'left:calc(var(--_a) + (100% - var(--_a) + var(--_g)) / var(--_n) * var(--i));width:calc((100% - var(--_a) - (var(--_n) - 1) * var(--_g)) / var(--_n));';
  const Y = 'calc(var(--s) * var(--_m) * 1px)';
  const CSS = `
.tt-root{--_ink:var(--tt-ink,#1d1d1b);--_soft:var(--tt-soft,#5c5b57);--_faint:var(--tt-faint,#8d8b85);--_line:var(--tt-line,#dcd9d1);--_bg:var(--tt-bg,#fcfbf8);--_today:var(--tt-today,#f2f0e9);--_now:var(--tt-now,#e0483c);--_over:var(--tt-over,#b8500f);--_chip:var(--tt-chip,#fff);--_top:var(--tt-top,0px);
  --_band:rgba(120,116,104,.085);--_slot:rgba(120,116,104,.05);--_m:var(--tt-m,.88);--_a:36px;--_ar:6px;--_g:4px;--_n:5;--_nl:4;--_cl:3;--_ol:3;color:var(--_ink);text-align:left;-webkit-tap-highlight-color:transparent}
.tt-root.tt-wide{--_m:var(--tt-m,1);--_a:52px;--_ar:10px;--_g:6px}
.tt-root *{box-sizing:border-box}
.tt-root [hidden]{display:none !important}
.tt-root [lang=ja]{font-family:"Hiragino Sans","PingFang SC","Hiragino Sans GB",system-ui,sans-serif}
.tt-root button{-webkit-appearance:none;appearance:none;border:0;background:none;padding:0;margin:0;font:inherit;color:inherit;cursor:pointer;text-align:left}
.tt-root button:focus-visible{outline:2px solid var(--_ink);outline-offset:2px}
.tt-root i{font-style:normal}
.tt-head{position:sticky;top:var(--_top);z-index:8;display:flex;align-items:center;justify-content:space-between;gap:12px;height:44px;background:var(--_bg)}
.tt-h1{margin:0;font-size:28px;line-height:36px;font-weight:700;white-space:nowrap}
.tt-seg{flex:none;display:flex;align-items:center;height:32px;padding:0 2px;border-radius:10px;background:var(--_band)}
.tt-seg button{display:flex;align-items:center;height:44px;margin:-6px 0}
.tt-seg span{display:flex;align-items:center;height:28px;padding:0 10px;border-radius:8px;font-size:14px;color:var(--_soft);white-space:nowrap}
.tt-seg button[aria-pressed=true] span{background:var(--_bg);color:var(--_ink);font-weight:600;box-shadow:0 1px 3px rgba(0,0,0,.14),0 0 0 .5px rgba(0,0,0,.05)}
.tt-st{display:flex;align-items:center;gap:10px;min-height:44px;padding-bottom:2px}
.tt-st-tx{flex:1;min-width:0}
.tt-st-main{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:15px;line-height:21px;font-weight:600}
.tt-st-sub{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;font-size:12.5px;line-height:17px;color:var(--_soft)}
.tt-root .tt-sw{flex:none;display:flex;align-items:center;gap:6px;height:44px;font-size:12px;color:var(--_soft);white-space:nowrap}
.tt-sw i{position:relative;width:30px;height:18px;border-radius:9px;background:var(--_line);transition:background .2s}
.tt-sw i::after{content:"";position:absolute;left:2px;top:2px;width:14px;height:14px;border-radius:50%;background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.28);transition:transform .2s}
.tt-sw[aria-checked=true] i{background:var(--_ink)}
.tt-sw[aria-checked=true] i::after{transform:translateX(12px)}

.tt-strip{position:sticky;top:calc(var(--_top) + 44px);z-index:8;display:grid;grid-template-columns:repeat(var(--_k,5),minmax(0,1fr));column-gap:var(--_g);padding:2px 0 6px var(--_a);background:var(--_bg)}
.tt-root .tt-day{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;height:48px;border-radius:10px}
.tt-day[aria-pressed=true]{background:var(--_today)}
.tt-wd{display:grid;place-items:center;width:28px;height:28px;border-radius:50%;font-size:13px;font-weight:600;color:var(--_soft)}
.tt-md{font-size:10px;line-height:12px;color:var(--_faint);font-variant-numeric:tabular-nums}
.tt-day.tt-today .tt-wd{background:var(--_ink);color:var(--_bg)}
.tt-day.tt-today .tt-md{color:var(--_ink);font-weight:600}
.tt-v-day{--_n:1}
.tt-n7{--_g:3px}
.tt-body{position:relative;isolation:isolate;height:calc(var(--d) * var(--_m) * 1px)}
.tt-body.tt-pad{margin-top:22px}
.tt-ax{position:absolute;left:0;top:${Y};width:var(--_a);padding-right:var(--_ar);display:flex;flex-direction:column;align-items:flex-end;font-size:9.5px;line-height:12px;color:var(--_faint);font-variant-numeric:tabular-nums;white-space:nowrap}
.tt-ax .tt-hide{visibility:hidden}
.tt-ax b{font-size:14px;line-height:17px;font-weight:600;color:var(--_soft)}
.tt-root .tt-lunch{height:calc(var(--d) * var(--_m) * 1px);justify-content:center;font-size:11px;line-height:14px}
.tt-root .tt-eve{top:calc(var(--s) * var(--_m) * 1px - 6px);font-size:10px}
.tt-root .tt-eve.tt-end{top:calc(var(--s) * var(--_m) * 1px - 12px)}
.tt-hr{position:absolute;left:var(--_a);right:0;top:${Y};height:0;border-top:1px solid var(--_line);opacity:.75;pointer-events:none}
.tt-hr.tt-brk{border-top:1px dashed var(--_faint);opacity:.6}
.tt-colbg{position:absolute;top:-4px;height:calc(var(--d) * var(--_m) * 1px + 4px);${COL}margin-left:-2px;padding:0 2px;box-sizing:content-box !important;border-radius:11px;background:var(--_today)}
.tt-slot,.tt-blk{position:absolute;top:${Y};height:calc(var(--d) * var(--_m) * 1px);${COL}border-radius:10px}
.tt-slot{background:var(--_slot)}
.tt-root .tt-blk{display:flex;flex-direction:column;justify-content:space-between;gap:2px;padding:6px 6px 5px;overflow:hidden;background:var(--c-soft);color:var(--c-ink);font-size:11px;line-height:14px}
.tt-n{display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:var(--_nl);overflow:hidden;font-weight:600;word-break:break-all}
.tt-cur .tt-n,.tt-next .tt-n{-webkit-line-clamp:var(--_cl)}
.tt-off .tt-n{-webkit-line-clamp:var(--_ol)}
.tt-hm{display:none;font-variant-numeric:tabular-nums}
.tt-tag{font-size:9px;line-height:12px;font-weight:600}
.tt-tag i,.tt-gap-t i{display:inline-block;max-width:100%;white-space:nowrap}
.tt-root .tt-blk.tt-cur{box-shadow:inset 0 0 0 2px var(--c-deep),0 3px 10px rgba(0,0,0,.1)}
.tt-cur .tt-n,.tt-cur .tt-hm,.tt-cur .tt-tag{position:relative;z-index:5;text-shadow:0 0 2px var(--c-soft),0 0 2px var(--c-soft),0 0 3px var(--c-soft),0 0 3px var(--c-soft),0 0 4px var(--c-soft)}
.tt-root .tt-blk.tt-next{outline:1.5px dashed var(--c-deep);outline-offset:-1.5px}
.tt-root .tt-blk.tt-off{background:transparent;color:var(--_faint);box-shadow:inset 0 0 0 1px var(--_line)}
.tt-root .tt-n7 .tt-blk{padding:5px 3px 4px;font-size:10.5px;line-height:13px;border-radius:8px}
.tt-n7 .tt-tag{font-size:9px;line-height:11px;letter-spacing:-.02em}
.tt-root .tt-v-day .tt-blk{padding:8px 12px 7px;border-radius:12px;font-size:16px;line-height:22px}
.tt-v-day .tt-top{display:flex;align-items:baseline;gap:10px}
.tt-v-day .tt-n{flex:1;min-width:0;display:block;white-space:nowrap;text-overflow:ellipsis;word-break:normal}
.tt-v-day .tt-hm{flex:none;display:block;font-size:12px;line-height:16px;opacity:.82}
.tt-v-day .tt-tag{font-size:13px;line-height:18px;letter-spacing:0}

/* 要交的：一条横线落在截止的那一刻，旁边一个小标签。整颗是按钮，透明地撑到 44 高（--ht、--hh、--lo 由 layout 算好填进来） */
.tt-root .tt-due{position:absolute;z-index:3;top:calc(var(--s) * var(--_m) * 1px + var(--ht,-22px));height:var(--hh,44px);${COL}display:block;overflow:visible}
.tt-due-l{position:absolute;left:0;right:0;top:calc(-1 * var(--ht,-22px) - 1px);height:2px;border-radius:1px;background:var(--c-deep)}
.tt-due-t{position:absolute;left:0;top:calc(-1 * var(--ht,-22px) + var(--lo,-16px));max-width:100%;height:14px;padding:0 3px;border:1px solid var(--c-deep);border-radius:4px;background:var(--_chip);color:var(--c-deep);font-size:9.5px;line-height:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tt-due-t i{margin-left:.5em;font-weight:400;font-variant-numeric:tabular-nums}
.tt-due-t i:empty{display:none}
.tt-due.tt-over .tt-due-l{background:var(--_over)}
.tt-due.tt-over .tt-due-t{border-color:var(--_over);color:var(--_over)}
.tt-due.tt-ling{opacity:.35}
.tt-due.tt-ling .tt-due-t{text-decoration:line-through}
.tt-n7 .tt-due-t{padding:0;font-size:8.5px;letter-spacing:0}
.tt-v-day .tt-due-t{left:8px;max-width:calc(100% - 28px);height:18px;padding:0 6px;font-size:12px;line-height:16px;letter-spacing:0}
.tt-root .tt-exam{position:absolute;z-index:3;top:-33px;height:44px;${COL}display:flex;align-items:center;overflow:hidden}
.tt-exam span{max-width:100%;height:16px;padding:0 5px;border-radius:8px;background:var(--c-deep);color:#fff;font-size:9.5px;line-height:16px;font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tt-n7 .tt-exam span{padding:0 3px;font-size:9px}
.tt-v-day .tt-exam span{height:18px;padding:0 8px;border-radius:9px;font-size:12px;line-height:18px}
/* 从「现在」到今天下一个截止：一条细虚线，中间写还有多久 */
.tt-gap{position:absolute;z-index:3;pointer-events:none;top:calc(var(--t,0) * var(--_m) * 1px);height:calc((var(--e) - var(--t,0)) * var(--_m) * 1px);${COL}}
.tt-gap::before{content:"";position:absolute;top:2px;bottom:1px;right:3px;border-right:1px dashed var(--_now);opacity:.8}
.tt-gap-t{position:absolute;right:8px;top:var(--gy,50%);transform:translateY(-50%);max-width:calc(100% - 8px);padding:0 3px;border:1px solid var(--_now);border-radius:4px;background:var(--_chip);color:var(--_now);font-size:9.5px;line-height:12px;font-weight:700;text-align:right;font-variant-numeric:tabular-nums}
.tt-n7 .tt-gap-t{right:6px;padding:0 1px;font-size:9px;letter-spacing:-.02em}
.tt-v-day .tt-gap::before{right:5px}
.tt-v-day .tt-gap-t{right:12px;padding:0 6px;font-size:12px;line-height:16px;white-space:nowrap}

.tt-now{position:absolute;left:0;right:0;top:calc(var(--t,0) * var(--_m) * 1px);height:0;z-index:4;pointer-events:none;transition:top .7s cubic-bezier(.3,.7,.2,1)}
.tt-now-t{position:absolute;left:0;top:-8px;height:16px;padding:0 4px;border-radius:8px;background:var(--_now);color:#fff;font-size:10px;line-height:16px;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
.tt-now-seg{position:absolute;top:-1px;height:2px;${COL}border-radius:1px;background:var(--_now)}
.tt-now-seg::before{content:"";position:absolute;left:-3px;top:-3px;width:8px;height:8px;border-radius:50%;background:var(--_now)}

.tt-root.tt-tiny .tt-v-week .tt-blk{padding:6px 4px 5px}
.tt-tiny .tt-v-week .tt-tag{font-size:8.5px;letter-spacing:-.03em}
.tt-root.tt-tiny .tt-n7.tt-v-week .tt-blk{padding:4px 2px 3px;font-size:10px;line-height:12px}
.tt-tiny .tt-seg span{padding:0 8px}
.tt-tiny .tt-v-day .tt-hm{display:none}
.tt-tiny .tt-wd{width:26px;height:26px}
.tt-wide .tt-h1{font-size:30px;line-height:40px}
.tt-wide .tt-head{height:48px}
.tt-wide .tt-strip{top:calc(var(--_top) + 48px)}
.tt-wide .tt-seg span{padding:0 14px}
.tt-wide .tt-st{margin-top:4px}
.tt-wide .tt-st-tx{display:flex;align-items:baseline;gap:14px}
.tt-wide .tt-st-main{font-size:18px;line-height:26px;flex:none;max-width:100%;display:block;white-space:nowrap;text-overflow:ellipsis}
.tt-wide .tt-st-sub{font-size:14px;line-height:20px;display:block;white-space:nowrap;text-overflow:ellipsis}
.tt-wide .tt-sw{font-size:13px}
.tt-wide .tt-strip{padding-top:8px;padding-bottom:8px}
.tt-wide .tt-day{height:54px}
.tt-wide .tt-wd{width:30px;height:30px;font-size:14px}
.tt-wide .tt-md{font-size:11.5px;line-height:14px}
.tt-wide .tt-ax{font-size:11px;line-height:14px}
.tt-wide .tt-ax b{font-size:16px;line-height:20px}
.tt-root.tt-wide .tt-lunch{font-size:12.5px;line-height:16px}
.tt-root.tt-wide .tt-eve{font-size:11.5px}
.tt-root.tt-wide .tt-blk{padding:9px 10px 8px;font-size:13px;line-height:17px;border-radius:10px}
.tt-wide .tt-n{word-break:normal;overflow-wrap:anywhere}
.tt-wide .tt-tag{font-size:11.5px;line-height:15px;letter-spacing:0}
.tt-wide .tt-due-t{height:17px;padding:0 5px;font-size:11.5px;line-height:15px;letter-spacing:0}
.tt-wide .tt-exam span{height:18px;padding:0 8px;font-size:11.5px;line-height:18px}
.tt-wide .tt-gap-t{padding:0 4px;font-size:11.5px;line-height:15px;letter-spacing:0;white-space:nowrap}
.tt-wide .tt-now-t{top:-9px;height:18px;padding:0 6px;border-radius:9px;font-size:11.5px;line-height:18px}
.tt-root.tt-wide .tt-v-day .tt-blk{padding:9px 16px 8px;font-size:18px;line-height:24px}
.tt-root.tt-wide .tt-v-day .tt-hm{font-size:13px;line-height:18px}
.tt-root.tt-wide .tt-v-day .tt-tag{font-size:14px;line-height:20px}
.tt-wide .tt-v-day .tt-due-t{height:20px;font-size:13px;line-height:18px}
.tt-wide .tt-v-day .tt-exam span{height:20px;font-size:13px;line-height:20px}
.tt-wide .tt-v-day .tt-gap-t{font-size:13px;line-height:18px}
@media (prefers-reduced-motion:reduce){.tt-now,.tt-sw i,.tt-sw i::after{transition:none}}
`;
  function injectCss() {
    if (document.getElementById('tt-style')) return;
    const s = document.createElement('style'); s.id = 'tt-style'; s.textContent = CSS; (document.head || document.documentElement).appendChild(s);
  }

  const viewOf = it => it.view || (it.wide ? 'week' : 'day');
  /* 窄的整周视图里标签放不下整个名字时：留开头几个字和最后一个字，中间省掉（「レポート4」的 4 比「ート」要紧） */
  function fitText(s, room) {
    const wOf = ch => ch.charCodeAt(0) < 0x2000 ? 0.6 : 1; let w = 0;
    for (const ch of s) w += wOf(ch);
    if (w <= room || room < 3) return s;
    const tail = s.slice(-1); let head = '', hw = wOf(tail) + 1;
    for (const ch of s) { if (hw + wOf(ch) > room) break; head += ch; hw += wOf(ch); }
    return head + '…' + tail;
  }
  const units = s => String(s).replace(/(\d+ (?:小时|分钟|分|天))/g, '<i>$1</i>');    // 「1 小时 10 分」拆成不会从中间断开的两段
  /* 竖方向的尺：今天第几分钟 → 离表顶几格分钟。18:35 以后压成 EVE 倍 */
  const mkV = (T0, T1) => min => min <= T1 ? Math.max(0, min - T0) : (T1 - T0) + (Math.min(min, 1440) - T1) * EVE;
  /* 这一屏要画哪几天。不显示要交的：就是核心给的月到金。显示：这一周土日有截止就在后面多出土、日两列；今天是土日，就把这个土日排在前面、后面接下一周 */
  function model(it, t) {
    const due = it.due, n = t.now, w = n.getDay();
    let days = t.week.map(d => ({day: d.day, date: d.date, md: d.md, isToday: d.isToday, cells: d.cells}));
    const todo = due ? App.todo() : [], exams = due ? App.exams() : [];
    if (due) {
      const mk = date => ({day: WD[date.getDay()], date, md: App.fmt.md(date), isToday: dkey(date) === dkey(n), cells: null});
      const has = date => todo.concat(exams).some(v => dkey(v.due) === dkey(date));
      if (w === 6 || w === 0) days = [mk(new Date(+days[0].date - 2 * DAYMS)), mk(new Date(+days[0].date - DAYMS))].concat(days);
      else { const sat = new Date(+days[4].date + DAYMS), sun = new Date(+days[4].date + 2 * DAYMS); if (has(sat) || has(sun)) days = days.concat([mk(sat), mk(sun)]); }
    }
    return {days, todo, exams};
  }
  /* 一天视图看哪天：自己点过的那天；没点过就是今天；今天不在这几天里就看下一节课那天 */
  function selIndex(it, t, days) {
    let i = it.day ? days.findIndex(d => d.day === it.day) : -1;
    if (i < 0) i = days.findIndex(d => d.isToday);
    if (i < 0 && t.next) i = days.findIndex(d => dkey(d.date) === dkey(t.next.date));
    return i < 0 ? 0 : i;
  }

  /* ── 一天、整周 ──
     不随分秒变的那部分：星期带、时间栏、色块、要交的线。「还有多久」的字和「现在」线的位置由 patch 另外填，每 30 秒只动字和线，不整个重画 */
  function buildGrid(it, t, M, view) {
    const P = t.periods, T0 = P[0].s, T1 = P[P.length - 1].e, V = mkV(T0, T1), fmt = App.fmt, days = M.days, N = days.length;
    const sel = view === 'day' ? selIndex(it, t, days) : -1, shown = view === 'day' ? [days[sel]] : days;
    const marks = [], exams = [];
    /* 整周视图里一个标签大概放得下几个字（按容器宽和字号估；容器藏着量不出宽时不估，交给省略号） */
    const fs = it.wide ? 11.5 : N === 7 ? 8.5 : 9.5, padX = it.wide ? 12 : N === 7 ? 2 : 8, gapX = it.wide ? 6 : N === 7 ? 3 : 4, axW = it.wide ? 52 : 36;
    const room = view === 'week' && it.w > 0 ? ((it.w - axW - (N - 1) * gapX) / N - padX) / fs : 99;
    shown.forEach((d, i) => {
      M.todo.forEach(v => { if (dkey(v.due) === dkey(d.date)) { const min = v.due.getHours() * 60 + v.due.getMinutes(); marks.push({v, i, min, s: r2(V(min))}); } });
      M.exams.forEach(v => { if (dkey(v.due) === dkey(d.date)) exams.push({v, i}); });
    });
    const pad = exams.length > 0 || marks.some(k => k.s <= 24);                         // 顶上留一条空，放考试的小标记和 8:30 截止的标签
    let h = '<div class="tt-strip" style="--_k:' + N + '">';
    days.forEach((d, i) => {
      h += '<button class="tt-day' + (d.isToday ? ' tt-today' : '') + '" data-tt-day="' + d.day + '"' + (view === 'day' ? ' aria-pressed="' + (i === sel) + '"' : '') +
        ' aria-label="' + d.day + '曜 ' + d.md + (d.isToday ? '，今天' : '') + (view === 'week' ? '，只看这一天' : '') + '"><span class="tt-wd" lang="ja">' + d.day + '</span><span class="tt-md">' + d.md + '</span></button>';
    });
    h += '</div><div class="tt-body' + (pad ? ' tt-pad' : '') + '" style="--d:' + r2(it.due ? V(1440) : T1 - T0) + '">';
    P.forEach(p => { h += '<div class="tt-ax" style="--s:' + (p.s - T0) + '"><b>' + p.p + '</b><span>' + p.start + '</span><span>' + p.end + '</span></div>'; });
    for (let k = 1; k < P.length; k++) if (P[k].s - P[k - 1].e >= 30) h += '<div class="tt-ax tt-lunch" style="--s:' + (P[k - 1].e - T0) + ';--d:' + (P[k].s - P[k - 1].e) + '"><span>午休</span></div>';
    if (it.due) {                                                                       // 18:35 以后：一条虚线标出比例变了，左边写 20:00、22:00、24:00
      h += '<div class="tt-hr tt-brk" style="--s:' + (T1 - T0) + '"></div>';
      [20, 22, 24].forEach(hh => { h += '<div class="tt-hr" style="--s:' + r2(V(hh * 60)) + '"></div><div class="tt-ax tt-eve' + (hh === 24 ? ' tt-end' : '') + '" style="--s:' + r2(V(hh * 60)) + '"><span>' + hh + ':00</span></div>'; });
    }
    shown.forEach((d, i) => {
      if (view === 'week' && d.isToday) h += '<div class="tt-colbg" style="--i:' + i + ';--d:' + (T1 - T0) + '"></div>';
      (d.cells || []).forEach((c, pi) => {
        const p = P[pi], pos = '--i:' + i + ';--s:' + (p.s - T0) + ';--d:' + (p.e - p.s), at = ' data-tt-p="' + p.p + '" data-tt-i="' + i + '"';
        if (!c.c) { h += '<div class="tt-slot"' + at + ' style="' + pos + '"></div>'; return; }
        const st = !c.on ? 'off' : c.cur ? 'cur' : c.next ? 'next' : '';
        h += '<button class="tt-blk' + (st ? ' tt-' + st : '') + '"' + at + ' data-tt-course="' + esc(c.c.name) + '" style="' + pos + ';' + cvars(App.color(c.c.name)) + '"' +
          ' aria-label="' + esc(d.day + '曜 ' + p.p + ' 限 ' + c.c.name + '，' + p.start + ' 到 ' + p.end + (st === 'off' ? '，这周不上' : st === 'cur' ? '，正在上' : st === 'next' ? '，下一节' : '')) + '">' +
          '<span class="tt-top"><span class="tt-n" lang="ja">' + esc(c.c.name) + '</span><span class="tt-hm">' + p.start + '–' + p.end + '</span></span>' +
          (st === 'off' ? '<span class="tt-tag">这周不上</span>' : st ? '<span class="tt-tag" data-tt-rem="' + st + '"></span>' : '') + '</button>';
      });
    });
    /* 今天那一列里，从现在到今天下一个截止的那条虚线 */
    const ti = shown.findIndex(d => d.isToday), target = ti >= 0 && t.nowMin >= T0 ? M.todo.find(v => dkey(v.due) === dkey(t.now) && v.ms > 0 && !v.ticked) : null;
    if (target) h += '<div class="tt-gap" data-tt-gap="' + esc(target.k) + '" style="--i:' + ti + ';--e:' + r2(V(target.due.getHours() * 60 + target.due.getMinutes())) + '"><span class="tt-gap-t"></span></div>';
    exams.forEach(x => {
      h += '<button class="tt-exam" data-tt-item="' + esc(x.v.k) + '" data-tt-i="' + x.i + '" style="--i:' + x.i + ';' + cvars(x.v.color) + '" aria-label="' + esc('考试：' + x.v.course + ' ' + x.v.title + '，' + x.v.dueText) + '"><span>' +      // 10/26 语言：lang="ja" 只包课名和作业名（日语界面里「考试」要换成「試験」）
        (view === 'day' ? '考试　<span lang="ja">' + esc(x.v.course + ' ' + x.v.title) + '</span>' : '考试') + '</span></button>';
    });
    marks.forEach(k => {
      const v = k.v, early = k.min < T0, clock = fmt.pad(v.due.getHours()) + ':' + fmt.pad(v.due.getMinutes()), isT = target && target.k === v.k;
      h += '<button class="tt-due' + (v.overdue ? ' tt-over' : '') + (v.lingering ? ' tt-ling' : '') + '" data-tt-item="' + esc(v.k) + '" data-tt-i="' + k.i + '" data-tt-min="' + k.min + '" style="--i:' + k.i + ';--s:' + k.s + ';' + cvars(v.color) + '"' +
        ' aria-label="' + esc(v.title + '，' + v.course + '，' + v.dueText + ' 截止' + (v.overdue ? '，已过期' : '')) + '"><i class="tt-due-l"></i><span class="tt-due-t">' +      // 10/26 语言：lang="ja" 只包作业名，后面「还有多久」要能换成日语
        (view === 'week' && early ? clock + ' ' : '') + '<span lang="ja">' + esc(view === 'week' && !it.wide ? fitText(v.title.replace(/\s+/g, ''), room - (early ? 3.4 : 0)) : v.title) + '</span>' + (view === 'day' ? '<i>' + clock + '</i>' : '') +
        (view === 'day' ? '<i data-tt-left="' + esc(v.k) + '"' + (isT ? ' data-tt-t="1"' : '') + '></i>' : '') + '</span></button>';
    });
    return {html: h + '</div>', cls: 'tt-v-' + view + (N === 7 ? ' tt-n7' : ''), n: N};
  }

  /* 让整张表正好装进一屏：量窗口的高，算出一分钟画几个像素。宿主自己设了 --tt-m 就用宿主的 */
  let vhProbe = null;
  function viewH() {                                                                   // 用 lvh 量：iPhone 的浏览器里地址栏收起、弹出时窗口高会变，按收起时的高算，表就不会跟着一伸一缩
    if (!vhProbe && document.body) { vhProbe = document.createElement('div'); vhProbe.style.cssText = 'position:fixed;left:0;top:0;width:0;height:100lvh;visibility:hidden;pointer-events:none'; document.body.appendChild(vhProbe); }
    return (vhProbe && vhProbe.offsetHeight) || window.innerHeight;
  }
  function scrollerOf(it) {
    let p = it.el.parentNode;
    while (p && p.nodeType === 1 && p !== document.body && p !== document.documentElement) {
      const oy = getComputedStyle(p).overflowY;
      if (oy === 'auto' || oy === 'scroll') return p;
      p = p.parentNode;
    }
    return null;
  }
  function fit(it) {
    const r = it.root, cs = getComputedStyle(r);
    if (cs.getPropertyValue('--tt-m').trim()) { r.style.removeProperty('--_m'); return; }
    const body = it.stage.querySelector('.tt-body'); if (!body || !r.clientWidth) return;       // 藏着的时候量不了，沿用上一次的
    const sc = scrollerOf(it), bt = body.getBoundingClientRect().top;
    const top = sc ? bt - sc.getBoundingClientRect().top + sc.scrollTop : bt + (window.scrollY || 0), H = sc ? sc.clientHeight : viewH();
    const bv = cs.getPropertyValue('--tt-bottom').trim(), bottom = bv ? parseFloat(bv) || 0 : 112;
    const total = parseFloat(body.style.getPropertyValue('--d')) || 605;
    const m = Math.max(0.6, Math.min(it.wide ? 1.1 : 1, (H - top - bottom) / total));
    r.style.setProperty('--_m', (Math.round(m * 10000) / 10000).toString());
  }

  /* 每次重画都填一遍的：「还有多久」、线的位置、色块里课名最多几行 */
  function patch(it, t, M, view) {
    const r = it.root, n = t.now, P = t.periods, T0 = P[0].s, T1 = P[P.length - 1].e, V = mkV(T0, T1), fmt = App.fmt;
    it.m = parseFloat(getComputedStyle(r).getPropertyValue('--_m')) || 0;
    it.nowY = null;
    /* 色块的高随窗口变，课名能放几行跟着算：c = [课名一行多高, 上下留白, 小字一行多高]，小字占几行看写的是什么 */
    const per = Math.min.apply(null, P.map(p => p.e - p.s)) * it.m, n7 = M.days.length === 7, narrow = n7 || it.tiny;
    const c = it.wide ? [17, 17, 15] : n7 ? (it.tiny ? [12, 7, 11] : [13, 9, 11]) : [14, 11, 12];
    const linesFor = tl => Math.max(1, Math.min(3, Math.floor((per - c[1] - 2 - c[2] * tl) / c[0])));
    let mode = it.wide ? 'wide' : narrow ? 'three' : 'two';
    if (view === 'week' && mode !== 'wide' && linesFor(mode === 'two' ? 2 : 3) < 2) mode = 'short';       // 色块太矮：小字改成一行的短写法，给课名多留一行
    r.style.setProperty('--_nl', Math.max(1, Math.min(4, Math.floor((per - c[1]) / c[0])))); r.style.setProperty('--_ol', linesFor(1));
    const cur = r.querySelector('[data-tt-rem="cur"]'), nx = r.querySelector('[data-tt-rem="next"]');
    if (cur && t.cur) {
      const ms = t.cur.end - n, l = fmt.span(ms), mins = Math.max(1, Math.round(ms / 60000)) + ' 分';
      cur.innerHTML = view === 'day' ? '到 ' + fmt.hm(t.cur.end) + '，还有 ' + l : mode === 'wide' ? '还有 ' + l : mode === 'two' ? (/小时/.test(l) ? '<i>还有 ' + l.replace(/ (\d+ 分)$/, '</i> <i>$1') + '</i>' : '<i>还有</i> <i>' + l + '</i>') :
        mode === 'three' ? '<i>还有</i> ' + units(l) : '<i>' + (narrow ? '剩 ' : '还有 ') + mins + '</i>';
      cur.parentNode.style.setProperty('--_cl', linesFor(mode === 'wide' || mode === 'short' ? 1 : mode === 'two' ? 2 : 3));
    }
    if (nx && t.next) {
      const ms = t.next.start - n, l = fmt.span(ms), bare = !t.sameDay || ms >= 3600000 || mode === 'short';      // 一小时以内才写多久后，再早只标「下一节」
      nx.innerHTML = view === 'day' ? (t.sameDay ? '下一节，还有 ' + l + '开始' : '下一节') : bare ? '下一节' : mode === 'wide' ? '下一节，' + l + '后' : '<i>下一节</i> <i>' + l + '后</i>';
      nx.parentNode.style.setProperty('--_cl', linesFor(bare || mode === 'wide' ? 1 : 2));
    }
    const days = M.days, ti = days.findIndex(d => d.isToday);
    /* 早于第一限、周末又没开「要交的」、看的不是今天：都不画线。开着「要交的」时晚上一直画到 24:00，关着时到第 5 限下课为止 */
    const show = ti >= 0 && t.nowMin >= T0 && t.nowMin <= (it.due ? 1440 : T1) && (view === 'week' || selIndex(it, t, days) === ti);
    const tv = r2(V(t.nowMin));
    it.now.hidden = !show;
    if (show) {
      it.now.style.setProperty('--t', tv.toString());
      it.nowI = view === 'week' ? ti : 0; it.now.style.setProperty('--i', it.nowI);
      it.now.firstChild.textContent = fmt.hm(n);
      it.nowY = tv * it.m;
    }
    const gap = r.querySelector('.tt-gap');
    if (gap) { gap.hidden = !show; gap.style.setProperty('--t', tv.toString()); const v = M.todo.find(x => x.k === gap.dataset.ttGap); if (v) gap.firstChild.innerHTML = view === 'day' || it.wide ? '还有 ' + fmt.span(v.ms) : units(fmt.span(v.ms)); }
    r.querySelectorAll('[data-tt-left]').forEach(x => { const v = M.todo.find(z => z.k === x.dataset.ttLeft); x.textContent = v && !(x.dataset.ttT && gap && !gap.hidden) ? left(v) : ''; });
    /* 现在几点的小牌子压到时间栏的字时，把被压住的那几个字藏掉，免得叠在一起 */
    const y = tv * it.m, half = it.wide ? 10 : 9;
    r.querySelectorAll('.tt-ax > *').forEach(x => { const top = x.parentNode.offsetTop + x.offsetTop; x.classList.toggle('tt-hide', show && it.m > 0 && top < y + half && top + x.offsetHeight > y - half); });
  }

  /* 把每条要交的标签摆好：默认贴在线的上面；会压到色块里的字或别的标签，就换到线下面，再不行就往上、往下找最近的空处。
     然后给每条算一个 44 高的可点范围，两条挨得近时在中间分开。量的是真实位置，所以容器藏着的时候不算，等显示出来再算 */
  function layout(it) {
    const body = it.stage && it.stage.querySelector('.tt-body'); if (!body || !body.offsetHeight || !it.m) return;
    const H = body.offsetHeight, m = it.m, cols = {};
    it.placed = {};
    body.querySelectorAll('.tt-due').forEach(b => { (cols[b.dataset.ttI] = cols[b.dataset.ttI] || []).push(b); });
    const obsOf = i => {
      const obs = [];
      body.querySelectorAll('.tt-blk[data-tt-i="' + i + '"]').forEach(blk => { for (const sp of blk.children) if (sp.offsetHeight) obs.push([blk.offsetTop + sp.offsetTop - 1, blk.offsetTop + sp.offsetTop + sp.offsetHeight + 1]); });
      if (body.querySelector('.tt-exam[data-tt-i="' + i + '"]')) obs.push([-22, -1]);
      if (it.nowY != null && String(it.nowI) === String(i)) obs.push([it.nowY - 3, it.nowY + 3]);      // 今天那一列：别压到「现在」那条线
      return obs;
    };
    const hit = (o, a, z) => a < o[1] && z > o[0];
    Object.keys(cols).forEach(i => {
      const obs = obsOf(i), placed = [];
      const free = (a, z) => !obs.some(o => hit(o, a, z)) && !placed.some(o => hit(o, a, z));
      const marks = cols[i].map(b => ({b, y: parseFloat(b.style.getPropertyValue('--s')) * m, lab: b.querySelector('.tt-due-t')})).sort((a, c) => a.y - c.y);
      marks.forEach(k => {
        const h = k.lab.offsetHeight || 14, up = k.y - 2 - h, dn = k.y + 3; let top = null;
        if (free(up, up + h)) top = up; else if (dn + h <= H && free(dn, dn + h)) top = dn;
        for (let d = 3; d <= 96 && top == null; d += 3) { if (free(up - d, up - d + h)) top = up - d; else if (dn + d + h <= H && free(dn + d, dn + d + h)) top = dn + d; }
        if (top == null) top = up;
        placed.push([top - 1, top + h + 1, k.lab.offsetLeft, k.lab.offsetLeft + k.lab.offsetWidth]); k.top = top; k.h = h;
        const a = Math.min(top, k.y - 1), z = Math.max(top + h, k.y + 1); k.c = (a + z) / 2; k.a = Math.min(a, k.c - 22); k.z = Math.max(z, k.c + 22);
      });
      const byC = marks.slice().sort((a, c) => a.c - c.c);
      for (let j = 0; j < byC.length - 1; j++) { const p = byC[j], q = byC[j + 1]; if (p.z > q.a) { const mid = (p.c + q.c) / 2; p.z = mid; q.a = mid; } }
      marks.forEach(k => { k.b.style.setProperty('--ht', r2(k.a - k.y) + 'px'); k.b.style.setProperty('--hh', r2(k.z - k.a) + 'px'); k.b.style.setProperty('--lo', r2(k.top - k.y) + 'px'); });
      it.placed[i] = placed;
    });
    /* 「还有多久」那几个字：放在虚线经过的最长一段空处的正中；实在没有空处（线太短）就不写，一天视图里改写到标签上 */
    const gap = body.querySelector('.tt-gap'), gt = gap && gap.firstChild;
    if (gap && !gap.hidden && it.nowY != null) {
      gt.hidden = false;
      const i = gap.style.getPropertyValue('--i').trim(), a0 = it.nowY + 5, z0 = parseFloat(gap.style.getPropertyValue('--e')) * m - 4, h = gt.offsetHeight || 12, x0 = gt.offsetLeft, x1 = x0 + gt.offsetWidth;
      const obs = [];
      body.querySelectorAll('.tt-blk[data-tt-i="' + i + '"]').forEach(blk => obs.push([blk.offsetTop, blk.offsetTop + blk.offsetHeight]));
      ((it.placed || {})[i] || []).forEach(o => { if (o[2] < x1 + 4 && o[3] > x0 - 4) obs.push(o); });
      body.querySelectorAll('.tt-hr').forEach(x => obs.push([x.offsetTop - 2, x.offsetTop + 2]));
      obs.sort((a, c) => a[0] - c[0]);
      let best = null, at = a0;
      obs.concat([[z0, z0]]).forEach(o => { const end = Math.min(o[0], z0); if (end - at > (best ? best[1] - best[0] : 0)) best = [at, end]; at = Math.max(at, o[1]); });
      let gy = best && best[1] - best[0] >= h + 4 ? (best[0] + best[1]) / 2 - it.nowY : null;
      if (gy == null && it.nowY - h - 5 >= -1 && !obs.some(o => o[0] < it.nowY - 3 && o[1] > it.nowY - h - 5)) gy = -h / 2 - 4;      // 连线太短放不下：放到「现在」线的上面一点
      const fits = gy != null;
      gt.hidden = !fits;
      if (fits) gt.style.setProperty('--gy', r2(gy) + 'px');
      const tl = body.querySelector('[data-tt-t]'); if (tl) { const v = App.get(tl.dataset.ttLeft); tl.textContent = !fits && v ? left(v) : ''; }
    }
  }

  function measure(it) {
    const w = it.root ? it.root.clientWidth : 0; if (!w) return false;            // 藏着的时候量不出宽，沿用上一次的
    const wide = w >= 700, tiny = w < 340; if (wide === it.wide && tiny === it.tiny) return false;
    it.wide = wide; it.tiny = tiny; return true;
  }
  function ensureDom(it) {
    if (it.root && it.el.contains(it.root)) return;
    it.el.innerHTML = '<div class="tt-root"><div class="tt-head"><h1 class="tt-h1">时间表</h1><div class="tt-seg" role="group" aria-label="怎么看">' +
      '<button data-tt-view="day"><span>一天</span></button><button data-tt-view="week"><span>整周</span></button></div></div>' +
      '<div class="tt-st"><p class="tt-st-tx" style="margin:0"><span class="tt-st-main"></span><span class="tt-st-sub"></span></p>' +
      '<button class="tt-sw" role="switch" data-tt-due="1" aria-label="在表里显示要交的"><span>要交的</span><i></i></button></div><div class="tt-stage"></div></div>';
    it.root = it.el.firstChild; it.stage = it.root.querySelector('.tt-stage'); it.html = null;
    if (!it.now) { it.now = document.createElement('div'); it.now.className = 'tt-now'; it.now.setAttribute('aria-hidden', 'true'); it.now.hidden = true; it.now.innerHTML = '<span class="tt-now-t"></span><i class="tt-now-seg"></i>'; }
  }
  function render(it) {
    if (!it.el) return;
    ensureDom(it);
    measure(it); it.w = it.root.clientWidth;                              // 每次重画都量一下宽，不只靠 ResizeObserver
    const t = App.tt(), view = viewOf(it), M = model(it, t);
    it.root.classList.toggle('tt-wide', !!it.wide); it.root.classList.toggle('tt-tiny', !!it.tiny);
    it.root.querySelectorAll('[data-tt-view]').forEach(b => b.setAttribute('aria-pressed', b.dataset.ttView === view));
    it.root.querySelector('.tt-sw').setAttribute('aria-checked', !!it.due);
    it.root.querySelector('.tt-st-main').textContent = t.statusMain.replace(/　/g, ' ');
    it.root.querySelector('.tt-st-sub').textContent = t.statusSub.replace(/　/g, ' ');
    const b = buildGrid(it, t, M, view), sig = b.cls + '|' + (it.wide ? 1 : 0) + '|' + b.html;
    if (sig !== it.html) {
      it.html = sig; it.placed = null;
      if (it.now.parentNode) it.now.parentNode.removeChild(it.now);
      it.stage.className = 'tt-stage ' + b.cls;
      it.stage.style.setProperty('--_n', view === 'day' ? 1 : b.n);
      it.stage.innerHTML = b.html;
      const body = it.stage.querySelector('.tt-body');
      if (body) { body.appendChild(it.now); void it.now.offsetHeight; }      // 线是同一个元素搬过来的，先让它落在旧位置，下面再改位置，才有滑过去的过渡
    }
    fit(it);
    patch(it, t, M, view);
    layout(it);
  }
  const safe = it => { try { render(it); } catch (e) { if (window.console) console.error('时间表组件重画出错', e); } };

  function onClick(it, e) {
    const b = e.target.closest ? e.target.closest('[data-tt-view],[data-tt-day],[data-tt-course],[data-tt-item],[data-tt-due]') : null;
    if (!b || !it.root || !it.root.contains(b)) return;
    if (b.dataset.ttView) { it.view = b.dataset.ttView; lsSet(K_VIEW, it.view); render(it); }
    else if (b.dataset.ttDue) { it.due = !it.due; lsSet(K_DUE, it.due ? '1' : '0'); render(it); }
    else if (b.dataset.ttDay) {
      const today = model(it, App.tt()).days.find(d => d.isToday);
      it.day = today && today.day === b.dataset.ttDay ? null : b.dataset.ttDay;          // 点回今天就恢复成「跟着今天走」
      if (viewOf(it) !== 'day') { it.view = 'day'; lsSet(K_VIEW, 'day'); }
      render(it);
    }
    else if (b.dataset.ttItem) { if (typeof it.opts.onItem === 'function') it.opts.onItem(b.dataset.ttItem); }
    else if (typeof it.opts.onCourse === 'function') it.opts.onCourse(b.dataset.ttCourse);
  }

  function mount(el, opts) {
    if (!el || !App) return null;
    let it = el.__tt;
    if (it) { it.opts = opts || {}; safe(it); return it.api; }
    injectCss();
    const pv = param('ttview'), pd = param('ttday'), pq = param('ttdue'), sv = lsGet(K_VIEW), sd = lsGet(K_DUE);
    it = el.__tt = {el, opts: opts || {}, view: VIEWS.includes(pv) ? pv : VIEWS.includes(sv) ? sv : null, due: pq === '0' || pq === '1' ? pq === '1' : sd !== '0',
      day: pd && pd.length === 1 && '月火水木金土日'.includes(pd) ? pd : null, wide: false, tiny: false, w: -1, root: null, stage: null, now: null, html: null, m: 0, nowY: null, placed: null};
    it.api = {el, get view() { return viewOf(it); }, get wide() { return it.wide; }, get due() { return it.due; }};
    el.addEventListener('click', e => onClick(it, e));
    ensureDom(it);
    if (window.ResizeObserver) {
      it.ro = new ResizeObserver(() => setTimeout(() => { if ((it.root ? it.root.clientWidth : 0) !== it.w) safe(it); }, 0));      // 宽变了（包括从藏着变成显示出来）就重画一次。稍后再做，免得在量尺寸的回调里又动版面
      it.ro.observe(el);
    }
    insts.push(it);
    if (!hooked) {
      hooked = true;
      App.on(() => insts.forEach(safe));
      setInterval(() => { TT.ticks++; insts.forEach(safe); }, 30000);       // 自己的钟：每 30 秒把线和「还有多久」往前走一步
      window.addEventListener('resize', () => insts.forEach(safe));         // 窗口的高变了，一分钟几个像素要重算
    }
    safe(it);
    return it.api;
  }

  const TT = window.TT = {mount, ticks: 0, version: 3, EVE};
})();
