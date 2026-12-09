/* 日课 · 语言（10/26）：中文／日本語／跟随系统。记在这台设备上（localStorage dx.lang＝'ja'／'auto'，没存是中文），不跟云同步。
   做法：代码里的字照旧写中文（中文是原文，自测也照中文写）。切到日语时，页面上画出来的字——文字、aria-label、placeholder、title——
   按词表换成日语：整句对得上的查 I18N.ja（中文 → 日语），带数字、带名字的按 I18N.pat（正则）换。
   一个 MutationObserver 盯着整页，画出来当场换（在浏览器画到屏幕之前），看不到中文闪一下。
   不换的：带 lang="ja" 的（课名、作业名本来就是日语）、输入框里他自己打的字、自测的输出。
   切换语言时重开一次页面（页面上不留中文原文，切回中文靠重画）。
   词表分两个文件：日语-页面.js（D.html 画的）、日语-脚本.js（核心.js、课表.js、云同步.js、通知.js 画的）。
   日语的口吻（他 10/26 定的）：按钮、标题、分组名用常体；提示、确认、出错、说明用です・ます；一屏之内不混。 */
(function () {
  'use strict';
  const KEY = 'dx.lang';
  let mode = 'zh';
  try { const v = localStorage.getItem(KEY); if (v === 'ja' || v === 'auto') mode = v; } catch (e) {}
  /* 本机自测用（10/27）：localhost 上网址带 lang=ja／zh 时只这一次照它，不存进设备（无头 Chrome 跑日语自测用）；网上那一份不认 */
  { const q = /^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).get('lang'); if (q === 'ja' || q === 'zh') mode = q; }
  const sysJa = () => /^ja\b/i.test((navigator.languages && navigator.languages[0]) || navigator.language || '');
  const pick = m => (m === 'ja' || (m === 'auto' && sysJa())) ? 'ja' : 'zh';
  const lang = pick(mode);
  const ja = Object.create(null), pat = [], miss = new Set(), title = Object.create(null);
  const HAN = /[㐀-鿿]/;
  /* 只有简体中文才有、日语里不出现的字：剩下这些字说明还有没换的（查漏用） */
  const ZH_ONLY = /[这们还没个吗呢吧么给让时间说话请设开关换选从过对错样钟见东车长门问题发现实应该经边头动业义乐书买亲产众优传伤价储儿兴养军农决况减击则刚创删别办务劳华协单卖卫历压县变启员团园围图圆场坏块处备复够夸夺奖妈孙宁宽审宫寻导层岁岛师帐带帮库异张弹强归录忆态总恋恶惊惯战扑执扩扫扬护报拟拥择挂挡挤挥捡摄摆摇敌无显晒术杀杂权极构标档桥检楼欢毕汇汉汤沟测浓满灭热爱牵犹环电疗监盖盘码础确离种积称稳穷简类粮紧纠红级纪约纯纳纸线练组细织终结绕络绝统继续维绿编缘缩罗罚职联胜脑艺节苏药获营萨蓝虑补览觉计订认讨训议讯记讲许论访证评识诉词译试询详语误读课谁调谈谢谱贝负贡财责败账货质购费贴贵资赛赞赶轮软载辆输迁运违连递邮针钢钥钱铁银链锁键镜闭闲闻阅队阳阶际陆险随隐难颜风飞饭饮马验鱼鸟鸡龙页筛项]/;
  const I = {
    mode, lang, ja, pat,
    /* 词表：add({中文: 日语})；addPat([[正则, 替换]])，正则要 ^…$ 整句对上 */
    add(dict) { Object.assign(ja, dict); },
    /* 带 lang="ja" 的标题里，偶尔有他写成中文的（「期末考试」）：整句对上这张表才换，别的照旧不碰（10/27） */
    addTitle(dict) { Object.assign(title, dict); },
    addPat(list) { list.forEach(x => pat.push(x)); },
    /* 代码里不进页面的字（剪贴板、系统通知）也能用：I18N.t('复制好了') */
    t(s) { return lang === 'ja' ? tr(s) : s; },
    /* 设置里点了：记下来；真要换语言就重开页面，没换（比如中文→跟随系统，手机本来是中文）就返回 false */
    set(m) {
      if (m !== 'ja' && m !== 'auto') m = 'zh';
      try { if (m === 'zh') localStorage.removeItem(KEY); else localStorage.setItem(KEY, m); } catch (e) {}
      I.mode = m;
      if (pick(m) !== lang) { location.reload(); return true; }
      return false;
    },
    /* 查漏：日语模式下，页面上还剩的中文（只有简体才有的字） */
    missing: () => [...miss],
    zh: ZH_ONLY,
    /* 要量宽度的地方（筛选那一排）：先把这一块当场换成日语再量。平时是 MutationObserver 稍后才换，量到的会是中文的宽度（10/27） */
    fix() {}
  };
  window.I18N = I;
  /* 收词（只在本机原型里用：D.html?selftest=1&collect=1）：中文模式下把画到页面上的每一句中文记下来，I18N.seen() 拿走，拿来补词表 */
  if (lang !== 'ja' && /[?&]collect=1/.test(location.search) && /^(localhost|127\.0\.0\.1)$/.test(location.hostname)) {
    /* 自测中途会重开一次页面：收到的存在 sessionStorage 里，重开以后接着收 */
    let seen; try { seen = new Set(JSON.parse(sessionStorage.getItem('dx.collect') || '[]')); } catch (e) { seen = new Set(); }
    const HANS = /[㐀-鿿]/;
    setInterval(() => { try { sessionStorage.setItem('dx.collect', JSON.stringify([...seen])); } catch (e) {} if (parent !== window) parent.postMessage({collected: [...seen]}, location.origin); }, 300);
    /* 手机宽度的自测套在 390 宽的小框里跑（D.html 的 frame=）：字画在框里，框里收到的交给外面这一页合起来（10/27：原来只收到外面的 33 句） */
    addEventListener('message', e => { if (e.origin === location.origin && e.data && Array.isArray(e.data.collected)) e.data.collected.forEach(x => seen.add(x)); });
    const skipC = el => el.closest && el.closest('script,style,textarea,#selftest,[lang="ja"],[data-noi18n]');
    const keep = v => { const c = (v || '').trim(); if (c && HANS.test(c)) seen.add(c); };
    const look = n => {
      if (n.nodeType === 3) { if (!(n.parentElement && skipC(n.parentElement))) keep(n.nodeValue); return; }
      if (n.nodeType !== 1 || skipC(n)) return;
      ['aria-label', 'placeholder', 'title'].forEach(a => n.hasAttribute(a) && keep(n.getAttribute(a)));
      for (let c = n.firstChild; c; c = c.nextSibling) look(c);
    };
    new MutationObserver(rs => rs.forEach(r => r.type === 'childList' ? r.addedNodes.forEach(look) : r.type === 'characterData' ? look(r.target) : look(r.target)))
      .observe(document.documentElement, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ['aria-label', 'placeholder', 'title']});
    document.addEventListener('DOMContentLoaded', () => look(document.documentElement));
    I.seen = () => [...seen];
    /* 自测跑完（标题变成 selftest done）把收到的写进页面，给无头 Chrome 的 --dump-dom 读 */
    const done = setInterval(() => { if (document.title !== 'selftest done') return; clearInterval(done);
      const p = document.createElement('pre'); p.id = 'collected'; p.dataset.noi18n = ''; p.hidden = true; p.textContent = JSON.stringify([...seen]); document.body.appendChild(p); }, 500);
  }
  if (lang !== 'ja') return;

  const de = document.documentElement;
  de.lang = 'ja-JP'; de.dataset.lang = 'ja';      // 写 ja-JP 不写 ja：下面「带 lang="ja" 的不换」认的是整串 ja，写 ja 会连 <html> 一起认，整页都不换了
  function tr(s) {
    if (!s || !HAN.test(s)) return s;
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s), core = m[2];
    let r = ja[core];
    if (r == null) for (const [re, rep] of pat) { if (re.test(core)) { r = core.replace(re, rep); break; } }
    if (r == null) { if (ZH_ONLY.test(core)) miss.add(core); return s; }
    return m[1] + r + m[3];
  }
  const ATTRS = ['aria-label', 'placeholder', 'title'];
  const skip = el => el.closest && el.closest('script,style,textarea,#selftest,[lang="ja"],[data-noi18n]');
  const inTitle = el => el.closest('[lang="ja"]') && !el.closest('script,style,textarea,#selftest,[data-noi18n]');
  function fixTitle(n) { const k = n.nodeValue.trim(); if (title[k]) n.nodeValue = n.nodeValue.replace(k, title[k]); }
  function fixText(n) { const p = n.parentElement; if (p && skip(p)) { if (inTitle(p)) fixTitle(n); return; } if (p && p.dataset.ja != null) return; const v = n.nodeValue, w = tr(v); if (w !== v) n.nodeValue = w; }
  const skipA = el => el.closest && el.closest('script,style,#selftest,[lang="ja"],[data-noi18n]');      // 属性：textarea 自己的 placeholder 也要换（它里面他打的字不换）
  function fixAttr(el, a) { const v = el.getAttribute(a); if (v == null) return; const w = tr(v); if (w !== v) el.setAttribute(a, w); }
  function walk(n) {
    if (n.nodeType === 3) { fixText(n); return; }
    if (n.nodeType !== 1) return;
    if (n.tagName === 'TEXTAREA' && !skipA(n)) { for (const a of ATTRS) if (n.hasAttribute(a)) fixAttr(n, a); return; }
    if (skip(n)) { if (inTitle(n)) for (let c = n.firstChild; c; c = c.nextSibling) c.nodeType === 3 ? fixTitle(c) : walk(c); return; }
    if (n.dataset && n.dataset.ja != null) { if (n.textContent !== n.dataset.ja) n.textContent = n.dataset.ja; return; }      // 写了 data-ja 的：整块换成它（同一句中文在这里要译成不一样的）
    for (const a of ATTRS) if (n.hasAttribute(a)) fixAttr(n, a);
    if (n.tagName === 'INPUT' && (n.type === 'button' || n.type === 'submit')) { const w = tr(n.value); if (w !== n.value) n.value = w; }
    for (let c = n.firstChild; c; c = c.nextSibling) walk(c);
  }
  new MutationObserver(recs => {
    for (const r of recs) {
      if (r.type === 'childList') r.addedNodes.forEach(walk);
      else if (r.type === 'characterData') fixText(r.target);
      else if (r.type === 'attributes' && !skipA(r.target)) fixAttr(r.target, r.attributeName);
    }
  }).observe(de, {subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS});
  I.fix = el => { if (el) walk(el); };
  /* 页面里写死在 HTML 里的那些（脚本跑之前已经在了的）：一开始整页过一遍 */
  const all = () => walk(de);
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', all); else all();
})();
