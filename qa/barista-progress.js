/* Прогресс пролога «Бариста» в браузере: node qa/barista-progress.js [папка скриншотов]
   Проверяет шлифовку главного экрана (src/ui/prologue.js + prologue.css):
   — «Осталось … · ≈ N месяцев при нынешнем темпе» в карточке цели и месячный темп в «Как живу»;
   — смена настроек «Как живу» сразу пересчитывает срок и темп;
   — точные числа требований повышения видны без наведения (и без дублирующего title);
   — чек-лист цели: зачёт накоплений по кредитному порогу, точный стаж и начальник для кредита;
   — оценка не запускает открытие точки сама (кнопка только при выполненной цели), финал — по кнопке;
   — прогноз ничего не пишет в S.prologue, переживает сохранение и загрузку;
   — вёрстка 1440/390/360 в обеих темах, без ошибок консоли.
   Только наблюдение за готовой сборкой dist/local.html: сборку не запускает, файлы игры не меняет. */
const path = require('path');
const fs = require('fs');
const { chromium, openPage, layoutCheck } = require('./lib');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'shots', 'barista-progress'));
fs.mkdirSync(OUT, { recursive: true });
const ISSUES = [];
let CHECKS = 0;
const assert = (cond, msg) => { CHECKS++; if (!cond) ISSUES.push(msg); };
const RUNS = [['d1440', false], ['d1440', true], ['m390', false], ['m390', true], ['m360', false], ['m360', true]];
const INIT = {
  job: 0, jobM: 0, stazh: 0, rep: 50, hp: 80, mood: 50, sk: { sales: 30, coffee: 30, people: 30 }, cash: 0, box: 300000,
  dep: 0, depInt: 0, home: 'room', food: 'normal', fun: 'some', extra: 1, saveRate: 1, study: null, done: {}, payK: 1, rentK: 1,
  cut: 0, sickNow: false, fired: 0, wantsCd: {}, sale: null, loans: [], inv: [], car: null, m: 0, t: 0, evAt: [],
};

async function check(p, label, root, mobile) { for (const x of await layoutCheck(p, label, { root, mobile })) ISSUES.push(x); }

async function startPrologue(p) {
  await p.evaluate(() => {
    // Общий сценарий проверяет базовую историю Уфы; случайный выбор истории не должен менять контракт.
    if (BK.Scenario && !BK.Scenario.__qaBaseSet) {
      const set = BK.Scenario.set;
      BK.Scenario.pick = () => 'ufa';
      BK.Scenario.set = (S, id, o) => set(S, id === 'random' ? 'ufa' : id, o);
      BK.Scenario.__qaBaseSet = true;
    }
    const r = document.querySelector('#start input[name=startmode][value=prologue]');
    if (r) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
  });
  await p.click('#startForm button[type=submit]');
  await p.waitForFunction(() => BK.PrologueUI && BK.PrologueUI.active() && document.querySelector('#prologue .pro-card'), null, { timeout: 5000 });
  await p.evaluate(() => { BK.PrologueUI.ui.speed = 0; });
}

async function setState(p, patch) {
  await p.evaluate((patch) => {
    const P = BK.App.state.prologue;
    Object.assign(P, patch);
    P.cards.length = 0;
    const ov = document.querySelector('#proOv'); if (ov) ov.innerHTML = '';
    const menu = document.querySelector('#proMenu'); if (menu) menu.remove();
    const sh = document.querySelector('#proSh'); if (sh) sh.remove();
    const ui = BK.PrologueUI.ui;
    ui.speed = 0; ui.mode = null; ui.menu = false; ui.ask = null; ui.sh = null;
    BK.PrologueUI.render(true);
  }, patch);
  await p.waitForTimeout(60);
}

const snap = (p) => p.evaluate(() => {
  const norm = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
  const txt = (el) => (el ? norm(el.textContent) : '');
  const q = (s) => document.querySelector(s);
  const fmS = (v) => norm((v > 0 ? '+' : v < 0 ? '−' : '') + BK.fmtMoney(Math.abs(Math.round(v))));
  const P = BK.App.state.prologue;
  return {
    eta: txt(q('.pg-eta')), etaN: document.querySelectorAll('.pg-eta').length,
    net: txt(q('.pl-net')), netN: document.querySelectorAll('.pl-net').length,
    netCls: q('.pl-net b') ? q('.pl-net b').className : '',
    goals: [...document.querySelectorAll('.pg-list li')].map((li) => ({ ok: li.classList.contains('ok'), text: txt(li) })),
    reqs: [...document.querySelectorAll('.pro-req')].map((el) => ({ text: txt(el), title: el.getAttribute('title'), ok: el.classList.contains('ok') })),
    openOwn: !!q('#prologue [data-pa=openOwn]'), status: P.status, cards: P.cards.length,
    m: P.m, box: P.box, home: P.home, job: P.job, rep: P.rep, stazh: P.stazh, cash: P.cash, dep: P.dep,
    fm: { left: norm(BK.fmtMoney(1200000)), n21: fmS(21000), n29: fmS(29000), n20: fmS(20000), nNeg: fmS(-22500), nFired: fmS(-71700) },
  };
});

(async () => {
  const browser = await chromium.launch();
  for (const [vp, dark] of RUNS) {
    const tag = `${vp}${dark ? '-dark' : ''}`, mobile = vp.startsWith('m');
    const full = (vp === 'd1440' && !dark) || (vp === 'm390' && dark);
    const p = await openPage(browser, vp, { dark });
    try {
      // начать пролог со стартового экрана (как qa/prologue.js)
      await p.evaluate(() => { localStorage.clear(); localStorage.setItem('bk-ufa-tutorial', '0'); });
      await p.reload();
      await p.waitForSelector('#startForm button[type=submit]');
      await startPrologue(p);
      await p.waitForSelector('#proOv .pro-card [data-pa=choose]:not([disabled])');
      await p.click('#proOv .pro-card [data-pa=choose]:not([disabled])');
      await p.waitForTimeout(120);

      // --- А. ясный старт: сколько осталось, сколько месяцев, что мешает и сколько остаётся в месяц ---
      await setState(p, INIT);
      let s = await snap(p);
      assert(s.status === 'run' && s.cards === 0, `[${tag}] подготовка состояния: status=${s.status}, cards=${s.cards}`);
      assert(s.etaN === 1 && s.netN === 1, `[${tag}] блоки прогноза должны быть по одному: eta=${s.etaN}, net=${s.netN}`);
      assert(s.eta.includes('Осталось') && s.eta.includes(s.fm.left), `[${tag}] цель не показывает остаток ${s.fm.left}: «${s.eta}»`);
      assert(/≈ 58 месяц/.test(s.eta) && s.eta.includes('при нынешнем темпе'), `[${tag}] нет срока ≈58 мес. при темпе: «${s.eta}»`);
      assert(s.eta.includes('срок пересчитается'), `[${tag}] прогноз не подсказывает, как пересчитать срок: «${s.eta}»`);
      assert(s.net.includes(s.fm.n21) && /\bpos\b/.test(s.netCls), `[${tag}] «Как живу» не показывает темп ${s.fm.n21}/мес: «${s.net}» (${s.netCls})`);
      assert(!s.goals[0].ok && !s.goals[1].ok && !s.goals[2].ok, `[${tag}] при стартовых условиях все три пункта цели должны быть не выполнены: ${JSON.stringify(s.goals)}`);
      assert(/стаж 0 из 18 мес\./.test(s.goals[2].text) && /начальник 50 из 70/.test(s.goals[2].text) && !/доволен/.test(s.goals[2].text),
        `[${tag}] строка кредита без точного стажа/начальника: «${s.goals[2].text}»`);
      assert(s.reqs.length === 3, `[${tag}] требований повышения ожидалось 3, видно ${s.reqs.length}: ${JSON.stringify(s.reqs)}`);
      assert(s.reqs.some((r) => /Кофе 30\/35/.test(r.text)) && s.reqs.some((r) => /Начальник 50\/60/.test(r.text)) && s.reqs.some((r) => /Стаж 0\/5/.test(r.text)),
        `[${tag}] числа требований повышения не видны текстом: ${JSON.stringify(s.reqs)}`);
      assert(s.reqs.every((r) => r.title == null), `[${tag}] у требований остался дублирующий title: ${JSON.stringify(s.reqs)}`);
      assert(!s.openOwn, `[${tag}] кнопка открытия точки видна до выполнения цели`);
      await check(p, tag + ' прогноз на старте', '#prologue', mobile);
      await p.evaluate(() => { const el = document.querySelector('#prologue'); if (el) el.scrollTop = 0; });
      await p.screenshot({ path: path.join(OUT, `${tag}-01-progress.png`) });

      // --- Б. смена настроек «Как живу» сразу меняет темп и срок ---
      await p.click('#prologue [data-pa=home][data-v="parents"]');
      await p.waitForTimeout(120);
      s = await snap(p);
      assert(s.home === 'parents' && /≈ 42 месяц/.test(s.eta), `[${tag}] переезд к родителям не ускорил срок до ≈42 мес.: home=${s.home}, «${s.eta}»`);
      assert(s.net.includes(s.fm.n29) && /\bpos\b/.test(s.netCls), `[${tag}] после переезда темп не стал ${s.fm.n29}: «${s.net}»`);
      await p.click('#prologue [data-pa=extra][data-v="0"]');
      await p.waitForTimeout(120);
      s = await snap(p);
      assert(/≈ 60 месяц/.test(s.eta) && s.net.includes(s.fm.n20), `[${tag}] отказ от подработки не замедлил срок до ≈60 мес. и ${s.fm.n20}: «${s.eta}» / «${s.net}»`);

      // --- В. кредит: зачёт порога, точные условия, и кнопка только при выполненной цели (без автопобеды) ---
      await setState(p, Object.assign({}, INIT, { stazh: 18, rep: 72, box: 1000000, cash: 0 }));
      s = await snap(p);
      assert(!s.goals[0].ok && s.goals[1].ok && s.goals[2].ok, `[${tag}] при 1 млн и одобренном кредите пункты цели должны быть «нет / да / да»: ${JSON.stringify(s.goals)}`);
      assert(/стаж 18 из 18 мес\. ✓/.test(s.goals[2].text) && /начальник 70 из 70 ✓/.test(s.goals[2].text), `[${tag}] выполненные условия кредита без отметок: «${s.goals[2].text}»`);
      assert(s.eta.includes('Накоплено достаточно') && s.eta.includes('Управляющий сменой') && s.eta.includes('дорасти'),
        `[${tag}] при достаточных накоплениях прогноз не называет должность: «${s.eta}»`);
      assert(!s.openOwn && s.status === 'run', `[${tag}] без должности кнопка открытия не должна появляться/игра не должна завершаться: ${JSON.stringify({ open: s.openOwn, status: s.status })}`);
      await setState(p, { job: 2 });
      s = await snap(p);
      assert(s.goals[0].ok && s.openOwn && s.eta.includes('Цель достигнута'), `[${tag}] при должности и цели нет кнопки/сообщения: ${JSON.stringify({ g0: s.goals[0], open: s.openOwn, eta: s.eta })}`);
      await p.waitForTimeout(250);
      s = await snap(p);
      assert(s.status === 'run' && s.cards === 0, `[${tag}] прогноз сам запустил финал/карточку: status=${s.status}, cards=${s.cards}`);
      await check(p, tag + ' прогноз при достижимой цели', '#prologue', mobile);
      if (full) await p.screenshot({ path: path.join(OUT, `${tag}-02-can-open.png`) });

      // --- Г. медленный темп и безработица честно названы, а не «58 месяцев» ---
      await setState(p, Object.assign({}, INIT, { home: 'flat', food: 'cafe', fun: 'lots', extra: 0 }));
      s = await snap(p);
      assert(s.net.includes(s.fm.nNeg) && /\bneg\b/.test(s.netCls), `[${tag}] отрицательный темп не показан как ${s.fm.nNeg}: «${s.net}» (${s.netCls})`);
      assert(s.eta.includes('Осталось') && s.eta.includes(s.fm.left) && s.eta.includes('накопления не растут') && s.eta.includes('«Как живу»'),
        `[${tag}] при отрицательном темпе прогноз не объясняет причину: «${s.eta}»`);
      assert(!/≈ \d+ месяц/.test(s.eta), `[${tag}] при отрицательном темпе всё ещё рисуется срок: «${s.eta}»`);
      await setState(p, { fired: 1 });
      s = await snap(p);
      assert(s.eta.includes('сейчас вы без работы') && !/≈ \d+ месяц/.test(s.eta), `[${tag}] без работы прогноз не говорит об этом: «${s.eta}»`);
      assert(s.net.includes(s.fm.nFired) && /\bneg\b/.test(s.netCls), `[${tag}] без работы темп не ${s.fm.nFired}: «${s.net}»`);

      // --- Д. чистота рендера и сохранение: прогноз не пишет в P и переживает загрузку ---
      await setState(p, Object.assign({}, INIT, { m: 3, t: 0.4, evAt: [] }));
      const before = await p.evaluate(() => {
        const norm = (x) => String(x == null ? '' : x).replace(/\s+/g, ' ').trim();
        const txt = (s) => norm((document.querySelector(s) || {}).textContent || '');
        const P = BK.App.state.prologue;
        P.stats = Object.assign({}, P.stats, { shifts: BK.Prologue.shiftAt(P).length }); // все смены уже прошли: при загрузке не должна открыться «Смена»
        const a = JSON.stringify(P);
        BK.PrologueUI.render(true);
        const b = JSON.stringify(P);
        BK.App.save();
        return { pure: a === b, m: P.m, box: P.box, home: P.home, job: P.job, cash: P.cash, dep: P.dep, status: P.status, cards: P.cards.length, eta: txt('.pg-eta'), net: txt('.pl-net') };
      });
      assert(before.pure, `[${tag}] render(true) изменил состояние S.prologue — прогноз должен быть только чтением`);
      assert(before.m === 3 && before.box === 300000 && before.eta && before.net, `[${tag}] состояние перед сохранением не то: ${JSON.stringify(before)}`);
      await p.reload();
      await p.waitForSelector('#slots [data-act=continue]', { timeout: 6000 });
      await p.click('#slots [data-act=continue]');
      await p.waitForFunction(() => BK.PrologueUI.active() && document.querySelector('#prologue .pg-eta'), null, { timeout: 5000 });
      await p.evaluate(() => { BK.PrologueUI.ui.speed = 0; });
      await p.waitForTimeout(100);
      s = await snap(p);
      assert(s.status === 'run' && s.m === 3 && s.box === 300000 && s.home === 'room' && s.job === 0 && s.cash === before.cash && s.dep === before.dep,
        `[${tag}] после загрузки состояние пролога изменилось: ${JSON.stringify({ status: s.status, m: s.m, box: s.box, home: s.home, job: s.job, cash: s.cash, dep: s.dep })}`);
      assert(s.eta === before.eta && s.net === before.net, `[${tag}] после загрузки прогноз другой: «${before.eta}» → «${s.eta}» / «${before.net}» → «${s.net}»`);
      assert(s.eta.includes(s.fm.left) && /≈ 58 месяц/.test(s.eta) && s.net.includes(s.fm.n21), `[${tag}] после загрузки не восстановился расчёт: «${s.eta}» / «${s.net}»`);
    } catch (e) {
      ISSUES.push(`[${tag}] СБОЙ СЦЕНАРИЯ: ${String(e && e.message || e).split('\n').slice(0, 6).join(' ')}`);
      await p.screenshot({ path: path.join(OUT, `${tag}-FAIL.png`) }).catch(() => {});
    }
    for (const e of p.errs) ISSUES.push(`[${tag}] ${e}`);
    await p.context().close();
    console.log(`${tag}: готово`);
  }
  await browser.close();
  const uniq = [...new Set(ISSUES)];
  fs.writeFileSync(path.join(OUT, 'issues.txt'), uniq.join('\n') + (uniq.length ? '\n' : ''));
  console.log(uniq.length ? uniq.join('\n') : 'Проблем не найдено');
  console.log(`barista-progress: проверок ${CHECKS}, проблем ${uniq.length}, ошибок консоли ${uniq.filter((x) => /CONSOLE|PAGEERR/.test(x)).length}. Скриншоты: ${OUT}`);
  process.exit(uniq.length ? 1 : 0);
})();
