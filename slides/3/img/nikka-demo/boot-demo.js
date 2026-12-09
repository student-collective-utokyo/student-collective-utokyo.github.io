/* 第3回ワークショップ用のサンプルデータ（本物の授業・課題ではない）。
   締切は「開いた時刻」から計算するので、いつ開いても同じ見え方になる。
   いちばん近い締切＝線形代数のレポート課題①（次の 23:00、ただし2時間以上先）。 */
(function () {
  var now = new Date();
  function p(n) { return (n < 10 ? '0' : '') + n; }
  function iso(d) { return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + 'T' + p(d.getHours()) + ':' + p(d.getMinutes()); }
  function at(days, h, m) { var d = new Date(now); d.setDate(d.getDate() + days); d.setHours(h, m || 0, 0, 0); return d; }
  var bd = 0, first = at(0, 23, 0); if (first - now < 2 * 3600e3) { bd = 1; first = at(1, 23, 0); }
  function on(days, h, m) { return at(bd + days, h, m); }   // いちばん近い締切の日から数える
  window.NIKKA_FIRST_DUE = first.getTime();
  var U = 'utol-demo.html';
  var WD = { '日': 0, '月': 1, '火': 2, '水': 3, '木': 4, '金': 5, '土': 6 };
  function dates(slots) {   // 前後8週ぶんの授業日（"M/D"）
    var out = [];
    for (var i = -56; i <= 56; i++) { var d = new Date(now); d.setDate(d.getDate() + i);
      if (slots.some(function (s) { return WD[s[0]] === d.getDay(); })) out.push((d.getMonth() + 1) + '/' + d.getDate()); }
    return out;
  }
  function c(name, teacher, slots) { return { name: name, teacher: teacher, slots: slots, dates: dates(slots), lec: 0, lectures: [], notes: [], exam: '', term: 'A1A2', utol: U }; }
  function t(course, title, due, extra) {
    var o = { k: '交|' + course + '|' + title, course: course, title: title, due: iso(due), src: 'サンプル', utol: false, exam: false, how: 'utol', url: U };
    for (var x in (extra || {})) o[x] = extra[x];
    return o;
  }
  window.DATA = {
    courses: [
      c('線形代数', '山田 一郎', [['月', 1]]),
      c('微分積分', '佐藤 花子', [['木', 1]]),
      c('物理学', '鈴木 健', [['火', 2]]),
      c('情報', '高橋 直樹', [['水', 2]]),
      c('中国語', '王 明', [['金', 2]]),
      c('英語', 'John Smith', [['月', 3]]),
      c('統計学', '田中 誠', [['水', 3]]),
      c('身体運動', '伊藤 翔', [['金', 3]]),
      c('心理Ⅰ', '渡辺 恵', [['木', 4]]),
      c('法Ⅰ', '中村 剛', [['火', 5]])
    ],
    deadlines: [
      t('線形代数', 'レポート課題①', first),
      t('英語', '第5回課題', on(1, 21, 0)),
      t('物理学', '小テスト（第9回）', on(2, 12, 0)),
      t('中国語', '作文（第10課）', on(3, 23, 59)),
      t('微分積分', '演習問題7', on(5, 23, 59)),
      t('情報', 'プログラミング課題3', on(7, 17, 0)),
      t('統計学', '期末レポート', on(12, 23, 59)),
      t('心理Ⅰ', 'リアクションペーパー', on(9, 23, 59))
    ],
    checked: iso(new Date(now.getTime() - 25 * 60e3)),
    inbox: [],
    dv: 'demo'
  };
  window.REC = {};
  window.REC_AT = Date.now();
})();
