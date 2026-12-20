/* Регрессия холдинга (третий акт): отказ от пути, валидация действий, деньги, сохранность состояния.
   Запуск: node sim/holding-regression.js
   Код выхода 1 — если есть провалы. Быстрый: одна партия good до победы + локальные шаги по API. */
'use strict';
process.env.BK_HOLDING = '1';
const BK = require('./load');
const { play } = require('./bot');
const E = BK.Engine, HD = BK.Holding, CFG = BK.CFG;
const K = CFG.HOLDING, KI = K.IPO, KF = K.FRANCHISE, KA = K.ABROAD;
let ok = 0, bad = 0;
const check = (cond, text) => { if (cond) { ok++; console.log('  ✓ ' + text); } else { bad++; console.log('  ✗ ' + text); } };
const clone = (S) => { const c = JSON.parse(JSON.stringify(Object.assign({}, S, { cache: undefined }))); c.cache = {}; return c; };
const tick = (S) => { S.notify.length = 0; if (S.ev.pending) E.resolveEvent(S, 0); if (S.chef.pending) E.chefConfirm(S, [], []); return E.tick(S); };

/* партия good до победы в первом акте (тот же сид, что у sim/holding.js) */
const base = play({ seed: 7919, level: 'good', years: 30, corp: true, corpOpt: { level: 'good' }, stopWhen: (S) => S.won && S.day >= S.wonDay + 1 }).S;
if (!base || !base.won) { console.log('не удалось получить победную партию для регрессии'); process.exit(1); }
function unlocked() { const S = clone(base); for (let i = 0; i < K.UNLOCK_DELAY + 2; i++) tick(S); if (S.ev.pending) E.resolveEvent(S, 0); if (S.chef.pending) E.chefConfirm(S, [], []); return S; }

/* ---------- 1. Отказ «Без холдинга» окончателен ---------- */
console.log('\n# Отказ от третьего акта');
{
  const S = unlocked(), H = HD.state(S);
  check(!!H && H.path == null, 'третий акт открыт, путь не выбран');
  const none = HD.choose(S, 'none');
  check(none.ok && H.path === 'none', 'отказ «Без холдинга» принимается');
  check(!HD.holdsFinale(S), 'после отказа финал сюжета больше не ждёт холдинг');
  const day0 = H.pathDay, log0 = H.log.length;
  const again = HD.choose(S, 'none');
  check(!again.ok && H.path === 'none' && H.log.length === log0 && H.pathDay === day0, 'повторный отказ отклонён и не плодит записи');
  const ipo = HD.choose(S, 'ipo');
  check(!ipo.ok && H.path === 'none' && !H.ipo, 'после отказа путь «Биржа» уже недоступен');
  const ab = HD.choose(S, 'abroad');
  check(!ab.ok && H.path === 'none' && !H.abroad, 'после отказа путь «За рубеж» уже недоступен');
  const fr = HD.choose(S, 'franchise');
  check(!fr.ok && H.path === 'none' && !H.franchise, 'после отказа путь «Франшиза» уже недоступен');
}
{
  const S = unlocked(), H = HD.state(S);
  check(HD.choose(S, 'ipo').ok && H.path === 'ipo', 'выбор пути «Биржа» после открытия работает');
  check(!HD.choose(S, 'none').ok && H.path === 'ipo', 'передумать на «Без холдинга» нельзя');
  check(!HD.choose(S, 'abroad').ok && H.path === 'ipo' && !H.abroad, 'сменить выбранный путь нельзя');
}

/* ---------- 2. Валидация выбора сцены ---------- */
console.log('\n# Сцены: только существующий индекс');
{
  const S = unlocked();
  HD.choose(S, 'ipo');
  const H = HD.state(S);
  check(H.pending && H.pending.id === 'h_ipo1', 'сцена «Витрина для всей страны» ждёт решения');
  const r = HD.resolve(S, 'length');
  check(!r.ok && H.pending && H.pending.id === 'h_ipo1' && H.seen.h_ipo1 == null, 'нечисловой индекс не закрывает сцену без эффекта');
  check(!HD.resolve(S, 99).ok && H.pending && H.pending.id === 'h_ipo1', 'индекс вне списка отклонён, сцена остаётся');
  check(HD.resolve(S, 0).ok && H.pending == null, 'обычный выбор по-прежнему применяется');
}

/* ---------- 3. Прогноз рынку: только low/mid/high ---------- */
console.log('\n# Прогноз рынку (публичная компания)');
{
  const S = unlocked();
  HD.choose(S, 'ipo');
  HD.resolve(S, 0); // банк под ключ
  HD.setFloat(S, 0.2);
  HD.buyAudit(S); for (let i = 0; i < 250 && HD.state(S).ipo.auditJob; i++) tick(S);
  if (HD.pendingScene(S)) HD.resolve(S, HD.pendingScene(S).choices.findIndex((c) => c.ok));
  HD.buyAudit(S); for (let i = 0; i < 350 && HD.state(S).ipo.auditJob; i++) tick(S);
  HD.buyBoard(S); for (let i = 0; i < 150 && HD.state(S).ipo.boardJob; i++) tick(S);
  for (let g = 0; g < 6 && HD.pendingScene(S); g++) {
    const sc = HD.pendingScene(S);
    // в совете — бывший замминистра: его промахи мягче, а «осторожный» прогноз доступен
    const pref = sc.id === 'h_ipo3' ? sc.choices.findIndex((c, i) => i === 1 && c.ok) : -1;
    HD.resolve(S, pref >= 0 ? pref : sc.choices.findIndex((c) => c.ok));
  }
  HD.startRoadshow(S);
  while (HD.pendingScene(S)) { const sc = HD.pendingScene(S); HD.resolve(S, 1); }
  for (let i = 0; i < 150 && HD.state(S).ipo.stage !== 'public'; i++) tick(S);
  const P = HD.state(S).ipo;
  check(P.stage === 'public', 'подготовка доведена до торгов');
  const mood0 = P.mood, guide0 = P.guide;
  check(Number.isFinite(mood0), 'настроение рынка — число');
  const badKeys = ['toString', '__proto__', 'constructor', 'valueOf'];
  let rejected = true;
  for (const g of badKeys) { const r = HD.setGuide(S, g); if (r.ok || P.guide !== guide0 || P.mood !== mood0 || !Number.isFinite(P.mood)) rejected = false; }
  check(rejected, 'служебные ключи объекта не принимаются за прогноз (настроение и цена не портятся)');
  check(Number.isFinite(HD.valuation(S).fair) && Number.isFinite(HD.cap(P)), 'оценка и капитализация остаются числами');
  const good = HD.setGuide(S, 'high');
  check(good.ok && P.guide === 'high' && Number.isFinite(P.mood) && P.mood > mood0, 'штатный прогноз «смелый» работает и поднимает настроение');
  const low = HD.setGuide(S, 'low');
  check(low.ok && P.guide === 'low' && Number.isFinite(P.mood), 'штатный прогноз «осторожный» работает');
}

/* ---------- 4. Франшиза: покупки не списывают деньги впустую ---------- */
console.log('\n# Франшиза: действия и деньги');
{
  const fresh = () => { const S = unlocked(); S.cash = Math.max(S.cash, 5e9); HD.choose(S, 'franchise'); return S; };
  // неизвестные виды действий
  for (const kind of ['royalty', 'fee', 'goal_points', 'bogus']) {
    const S = fresh(), F = HD.state(S).franchise, cash0 = S.cash, spent0 = F.spent;
    const r = HD.frBuy(S, kind);
    check(!r.ok && S.cash === cash0 && F.spent === spent0 && Number.isFinite(F.spent), `неизвестное действие «${kind}» отклонено без списания и без NaN в «потрачено»`);
  }
  // регистр не должен менять исход: проверка вида регистронезависима, как и было задумано toUpperCase()
  const S = fresh(), F = HD.state(S).franchise, inf = HD.frInfo(S);
  const cash0 = S.cash, spent0 = F.spent, stand0 = F.standards;
  const r = HD.frBuy(S, 'CHECKS');
  check(r.ok && r.cost === inf.costs.checks, 'действие «CHECKS» распознаётся');
  check(S.cash === cash0 - inf.costs.checks && F.spent === spent0 + inf.costs.checks, 'деньги списаны ровно один раз, «потрачено» выросло на ту же сумму');
  check(F.standards > stand0 && Number.isFinite(F.standards), 'проверки подняли стандарты');
  const S2 = fresh(), F2 = HD.state(S2).franchise, inf2 = HD.frInfo(S2), c2 = S2.cash, b2 = F2.brand;
  const r2 = HD.frBuy(S2, 'ads');
  check(r2.ok && S2.cash === c2 - inf2.costs.ads && F2.brand > b2, 'штатная реклама бренда списывает цену и поднимает бренд');
  const S3 = fresh(), F3 = HD.state(S3).franchise, inf3 = HD.frInfo(S3), c3 = S3.cash, st3 = F3.standards;
  const r3 = HD.frBuy(S3, 'school');
  check(r3.ok && S3.cash === c3 - inf3.costs.school && F3.standards > st3, 'штатный университет списывает цену и поднимает стандарты');
}

/* ---------- 5. За рубеж: OWN_REV своего директора ---------- */
console.log('\n# За рубеж: выручка своего директора');
{
  const make = (mode) => {
    const S = unlocked();
    check(HD.choose(S, 'abroad').ok, 'путь «За рубеж» выбран');
    const A = HD.state(S).abroad;
    let d = S.day + 1; while (E.dateOf(d).d !== 1) d++;
    S.day = d; S.cash = 5e9;
    A.menu = 'own'; A.gulya = false; A.demandK = 1; A.demandUntil = 0; A.priceK = 1; A.lastRate = d; A.hist = [];
    A.c.kz = { id: 'kz', name: 'Казахстан', city: 'Алматы', open: true, day: d, stores: KA.OPEN_STORES, mode, rate: 1, rev: 0, prof: 0, lastGrow: d };
    HD.day(S);
    return A.c.kz;
  };
  const own = make('own'), local = make('local');
  check(own.rev > 0 && local.rev > 0, 'выручка обеих стран посчитана');
  check(Math.abs(own.rev / local.rev - KA.OWN_REV) < 1e-9, `свой директор даёт выручку ×${KA.OWN_REV} к партнёрской (факт ×${(own.rev / local.rev).toFixed(3)})`);
  const lic = KA.LICENSE * (base.macro.priceLevel || 1);
  const expProf = (rev) => rev * (1 - KA.COST) - lic;
  check(own.prof > 0 && Math.abs(own.prof - expProf(own.rev)) < 1 && Math.abs(local.prof - expProf(local.rev)) < 1 && own.prof > local.prof, 'прибыль страны = выручка × (1 − себестоимость) − лицензия, у своего директора она выше');
}

console.log(`\nИтог регрессии холдинга: ${ok} прошло, ${bad} провалов.`);
process.exit(bad ? 1 : 0);
