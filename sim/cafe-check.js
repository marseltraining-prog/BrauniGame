// Проверка темпа и понятности главы «Своя кофейня» (без изменения бота и движка).
// node sim/cafe-check.js
const BK = require('./load');
const SIM = require('./stage1');
const S1 = BK.Stage1, c = BK.CFG.STAGE1, E = BK.Engine;

let last = null, mid = null;
const tick0 = E.tick;
E.tick = function (S) {
  const r = tick0.apply(this, arguments);
  last = S;
  if (S && S.stage1 && S.stage1.status === 'run' && S.stage1.openDay != null && S.day >= S.stage1.openDay + 130 && !mid && S1.progress) {
    mid = S1.progress(S).map((x) => ({ id: x.id, done: x.done, now: x.now, hint: x.hint }));
  }
  return r;
};

const med = (a) => { const s = a.slice().sort((x, y) => x - y); return s.length ? s[Math.floor(s.length / 2)] : null; };
const min3 = (r) => { const d = last ? last.day : 0; return (r.min * 60 - d * c.DAY_MS[1] / 1000 + d * c.DAY_MS[3] / 1000) / 60; };
const rows = [], bad = [];
for (let seed = 1; seed <= 24; seed++) {
  last = null; mid = null;
  const r = SIM.run('normal', seed, false);
  const m3 = +min3(r).toFixed(1);
  rows.push({ seed, seedMin: r.min, m1: r.min, m3, status: r.status, months: r.months, day: last ? last.day : null });
  console.log(`normal #${seed}: ${r.status === 'done' ? 'вторая вывеска' : r.status} · ${r.min} мин ×1 / ${m3} мин ×3 · ${r.months} мес. · день ${last ? last.day : '?'}`);
  if (r.status !== 'done') bad.push(`#${seed}: не дошла до второй вывески`);
  if (r.status === 'done' && r.months < 3.9) bad.push(`#${seed}: слишком рано (${r.months} мес.) — похоже на автопобеду`);
}

if (typeof S1.progress !== 'function') bad.push('нет BK.Stage1.progress — игрок не видит, что именно мешает прогрессу');
else {
  if (!mid) bad.push('не удалось снять срез прогресса в середине главы');
  else {
    if (mid.length < 4) bad.push('чек-лист прогресса короче четырёх условий');
    if (!mid.some((x) => !x.done)) bad.push('в середине главы нет видимого незакрытого условия');
    if (!mid.every((x) => x.now && (x.done || x.hint))) bad.push('у незакрытого условия нет значения или подсказки, что делать');
  }
}
if (!(c.READY_MIN_DAYS >= 120 && c.READY_STREAK >= 3 && c.READY_CASH > 0)) bad.push('условия главы ослаблены ниже договорных');

const done = rows.filter((r) => r.status === 'done');
const m1 = med(rows.map((r) => r.m1)), m3 = med(rows.map((r) => r.m3)), worst = Math.max(...rows.map((r) => r.m1));
console.log(`== normal 24: дошли ${done.length}/24; медиана ×1 ${m1} мин, ×3 ${m3} мин; максимум ×1 ${worst} мин`);
if (done.length !== 24) bad.push(`дошли ${done.length}/24`);
if (m3 > 7) bad.push(`медиана на ×3 ${m3} мин > 7`);
if (worst > 45) bad.push(`худшая партия ${worst} мин > 45`);

if (bad.length) { console.log('ПРОБЛЕМЫ:'); for (const x of bad) console.log(' - ' + x); process.exit(1); }
console.log('OK: глава укладывается в ориентир, прогресс объяснён без автопобеды');
