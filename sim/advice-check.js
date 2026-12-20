// Проверка реальных советов обучения новичку (src/ui/tutorial.js, BK.TutAdvice).
// Было до правки (node sim/newbie.js 100 2 --quiet): 12 банкротств, 40 кассовых разрывов, медиана 3 точки.
// Стало: 5 банкротств, 19 разрывов, медиана 5 точек. Здесь — быстрый регресс-тест советов без браузера.
// Запуск: node sim/advice-check.js [--quiet]
const path = require('path');
const BK = require('./load');
require(path.join(__dirname, '..', 'src', 'ui', 'panels.js'));
require(path.join(__dirname, '..', 'src', 'ui', 'tutorial.js'));
const NB = require('./newbie.js');
const E = BK.Engine, A = BK.TutAdvice;

const checks = [];
const ok = (name, cond, detail) => { checks.push({ name, ok: !!cond, detail: detail || '' }); };

function fresh(seed) {
  const S = E.newGame({ seed, difficulty: 'normal' });
  const pp = A.prodPick(S);
  E.chooseProduction(S, pp.best.o.id);
  return S;
}

// 1. Цех общий: его постоянные расходы считаются в совете по первой точке.
const s16 = fresh(126704);
const prodM = A.prodMonthCost(s16);
ok('постоянные расходы цеха считаются', prodM > 0, `${Math.round(prodM / 1e3)} тыс./мес`);
const p16 = A.storePick(s16);
ok('первая точка в seed 126704 сама покрывает цех (крупная, а не слабый «стандарт»)', p16 && p16.est.profit - prodM > 0, p16 ? `${p16.o.size}, чистыми ${Math.round((p16.est.profit - prodM) / 1e3)} тыс./мес` : 'нет выбора');
const s39 = fresh(308841);
const p39 = A.storePick(s39);
ok('первая точка в seed 308841 не упирается в слабый прогноз', p39 && p39.est.profit - A.prodMonthCost(s39) > 0, p39 ? `${p39.o.size}, прогноз ${Math.round(p39.est.profit / 1e3)} тыс./мес` : 'нет выбора');

// 2. Неподъёмную точку совет не берёт, даже если у неё самый красивый прогноз.
const s9 = fresh(71271);
const p9 = A.storePick(s9);
ok('в seed 71271 не берётся неподъёмная «большая» точка', p9 && p9.o.size !== 'large' && p9.avail >= p9.req, p9 ? `${p9.o.size}, доступно ${Math.round(p9.avail / 1e3)} тыс.` : 'нет выбора');
ok('совет по первой точке всегда возвращает доступное помещение', p9 && p9.avail >= 0 && p16 && p16.avail >= 0);

// 3. Резервный список (когда основное условие не сработало) выбирает максимум прогноза, а не порядок предложений.
const sf = fresh(126704);
const realCands = A.storeCands;
const mk = (id, profit) => ({ o: { id, size: 'standard', address: id }, est: { profit, rev: profit * 3 }, capex: 7e6, left: -2e6 });
A.storeCands = () => [mk('a', 300000), mk('b', 500000), mk('c', 100000)];
let pf = null;
try { pf = A.storePick(sf); } finally { A.storeCands = realCands; }
ok('резервный список сортируется по прогнозу прибыли', pf && pf.o.id === 'b', pf ? `выбрано ${pf.o.id}, прогноз ${Math.round(pf.est.profit / 1e3)} тыс.` : 'нет выбора');

// 4. Кредит под первую точку считается от фактического лимита, занятого и свободного остатка.
const l16 = A.firstLoan(s16, p16);
ok('кредит под первую точку согласован с лимитом и суммой', l16.limit === E.loanLimit(s16) && l16.room === A.loanRoom(s16) && l16.take > 0 && l16.take <= l16.room && l16.take === Math.min(l16.room, p16.loan), l16.take ? `взять ${Math.round(l16.take / 1e3)} тыс. из свободных ${Math.round(l16.room / 1e3)} тыс. (лимит ${Math.round(l16.limit / 1e3)} тыс.)` : 'нет');
const s16b = fresh(126704); s16b.loan = 2.5e6;
const l16b = A.firstLoan(s16b, p16);
ok('сумма кредита меняется вместе со свободным лимитом', l16b.take === 3.5e6 && l16b.take !== l16.take && l16b.used === 2.5e6, `занято ${Math.round(l16b.used / 1e3)} тыс. → взять ${Math.round(l16b.take / 1e3)} тыс.`);

// 5. Расширение: вторая точка открывается по совету ещё до выхода первой в плюс,
//    если первая уже отработала месяц и хватает денег на аренду с запасом.
let earlyExpansions = 0;
let thirdBlocked = 0, thirdViolations = 0;
const origNext = A.nextStore;
A.nextStore = function (S) {
  const r = origNext(S);
  if (r.ok && S.stores.length === 1 && S.stores[0].last && S.stores[0].last.profit <= 0) earlyExpansions++;
  if (!r.ok && S.stores.length >= 2 && (r.why === 'loss' || r.why === 'net')) thirdBlocked++;
  if (r.ok && S.stores.length >= 2) {
    const open = S.stores.filter((s) => s.status !== 'opening');
    const last = S.history[S.history.length - 1];
    if (!open.length || open.some((s) => !s.last || s.last.profit <= 0) || !last || last.profit <= 0) thirdViolations++;
  }
  return r;
};

// 6. Полный прогон «новичка по советам» на 100 сидах × 2 года.
const rows = [];
for (let i = 1; i <= 100; i++) rows.push(NB.play(i * 7919, 2, 'normal', false));
A.nextStore = origNext;
const lost = rows.filter((r) => r.lost != null).length;
const gaps = rows.reduce((a, r) => a + r.gaps, 0);
const stores = rows.map((r) => r.stores).sort((a, b) => a - b);
const med = stores[Math.floor(stores.length / 2)];
ok('вторая точка реально открывается, пока первая ещё в минусе', earlyExpansions > 0, `${earlyExpansions} раз`);
ok('третья и следующие точки не открываются при убытке хотя бы одной точки или сети (length >= 2)', thirdViolations === 0 && thirdBlocked > 0, `нарушений ${thirdViolations}, отказов по правилу ${thirdBlocked}`);
ok('банкротств не больше 6 из 100 (было 12)', lost <= 6, `${lost}/100`);
ok('кассовых разрывов 1-го числа не больше 24 (было 40)', gaps <= 24, `${gaps}`);
ok('медиана точек не меньше 5 (было 3)', med >= 5, `${med}`);

const bad = checks.filter((c) => !c.ok);
if (!process.argv.includes('--quiet')) {
  for (const c of checks) console.log(`${c.ok ? 'OK' : 'FAIL'}  ${c.name}${c.detail ? ` — ${c.detail}` : ''}`);
  console.log(`Итог: банкротств ${lost}/100, разрывов ${gaps}, медиана точек ${med}`);
}
if (bad.length) { console.error(`Провалено проверок: ${bad.length}`); process.exitCode = 1; }
