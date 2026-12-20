/* QA: интерактивная заставка «Первая чашка» (src/ui/first-cup.js + first-cup.css).
   Первый запуск без сохранений и без флага bk-ufa-first-cup: утро кофейни «Калач» → «Приготовить кофе» →
   «Кофе готов» → «Выдать заказ» → «Заказ выдан» → «Забрать первые деньги» → «+1 ₽ · символические» →
   «К «Хлебной карте» → титул «Хлебная карта» → «Выбрать свой путь» → штатный стартовый экран (форма и пять
   путей, партия НЕ создана, сохранений НЕ создано, в localStorage только bk-ufa-first-cup='seen').
   Также: пропуск кнопкой на первом же запуске, Esc; повтор со стартового экрана (введённое название
   сохраняется, слои/сохранения/настройки не трогаются); повтор не показывается после перезагрузки;
   существующие сохранения (слот 1 и только слот 2) не перекрываются заставкой, флаг при этом не пишется,
   сохранения не меняются и продолжают грузиться; обычная новая партия после заставки сохраняется и
   продолжается. Экраны 1440×900, 390×844 и 360×740 в светлой и тёмной темах; layoutCheck корня #firstCup
   на каждом шаге; ошибок консоли/страницы нет. Снимки стартовой сцены — qa/shots/first-cup/first-cup-*.png.
   Запуск: node qa/first-cup.js [папка=qa/shots/first-cup]   (BR=webkit — WebKit)
   Код выхода 1, если есть проблемы; итог — <папка>/first-cup-<browser>.json. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const pw = require('playwright');
const { chromium, openPage, layoutCheck } = require('./lib');

const OUT = path.resolve(process.argv[2] || path.join(__dirname, 'shots', 'first-cup'));
fs.mkdirSync(OUT, { recursive: true });

const MORNING = ['Утро', 'Калач', 'Первый гость'];
const SAVE_KEYS = ['bk-ufa-save-v1', 'bk-ufa-save-v1-slot2', 'bk-ufa-save-v1-slot3'];
const SAVED_COMPANY = 'Сохранённая пекарня';
const GAME_NAME = 'Сеть после заставки';
const REPLAY_NAME = 'Повтор без сброса';

let checks = 0;
const problems = [], notes = [], shots = [];

const norm = (s) => String(s == null ? '' : s).toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
const ok = (cond, msg) => { if (cond) checks++; else problems.push(msg); };
const eq = (got, want, msg) => {
  if (JSON.stringify(got) === JSON.stringify(want)) checks++;
  else problems.push(`${msg}: получено ${JSON.stringify(got)}, ожидалось ${JSON.stringify(want)}`);
};

async function safely(label, fn) {
  try { return await fn(); } catch (e) { problems.push(`[${label}] исключение: ${String(e && e.message || e).split('\n')[0]}`); return undefined; }
}

function recordErrors(p, label) {
  ok(p.errs.length === 0, `[${label}] ошибки консоли/страницы: ${p.errs.slice(0, 3).join(' | ')}`);
}

async function storageInfo(p) {
  return p.evaluate((keys) => {
    const saves = {};
    for (const k of keys) { try { saves[k] = localStorage.getItem(k); } catch (e) { saves[k] = null; } }
    let flag = null;
    try { flag = localStorage.getItem('bk-ufa-first-cup'); } catch (e) { /* без хранилища */ }
    return { flag, saves };
  }, SAVE_KEYS);
}
const noSaves = () => Object.fromEntries(SAVE_KEYS.map((k) => [k, null]));

async function waitForStart(p, label) {
  const good = await p.waitForFunction(() => {
    const s = document.getElementById('start');
    if (!s || s.hidden) return false;
    const cs = getComputedStyle(s), r = s.getBoundingClientRect();
    return cs.display !== 'none' && cs.visibility !== 'hidden' && r.width > 1 && r.height > 1;
  }, null, { timeout: 4500 }).then(() => true, () => false);
  if (!good) problems.push(`[${label}] штатный стартовый экран #start не виден`);
  return good;
}

async function fcInfo(p) {
  return p.evaluate(() => {
    const root = document.getElementById('firstCup');
    if (!root) return { present: false, visible: false, step: null, text: '', skip: false, buttons: [] };
    const vis = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return !el.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.01 && r.width > 1 && r.height > 1;
    };
    const visible = vis(root);
    const buttons = [...root.querySelectorAll('[data-fc]')].filter(vis).map((e) => e.dataset.fc);
    return {
      present: true, visible, step: root.dataset.fcStep || null,
      text: visible ? String(root.innerText || '').replace(/\s+/g, ' ').trim() : '',
      skip: vis(root.querySelector('[data-fc="skip"]')), buttons,
    };
  });
}

async function waitFirstCup(p, step, label) {
  const good = await p.waitForFunction((step) => {
    const root = document.getElementById('firstCup');
    if (!root || root.dataset.fcStep !== step) return false;
    const cs = getComputedStyle(root), r = root.getBoundingClientRect();
    return !root.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.01 && r.width > 1 && r.height > 1;
  }, step, { timeout: 4500 }).then(() => true, () => false);
  if (!good) {
    const info = await fcInfo(p);
    problems.push(`[${label}] не появился видимый шаг заставки «${step}» (сейчас present=${info.present}, visible=${info.visible}, step=${JSON.stringify(info.step)})`);
  }
  return good;
}

async function waitFcGone(p, label) {
  const gone = await p.waitForFunction(() => {
    const root = document.getElementById('firstCup');
    if (!root) return true;
    const cs = getComputedStyle(root), r = root.getBoundingClientRect();
    return root.hidden || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0 || r.width < 1 || r.height < 1;
  }, null, { timeout: 4500 }).then(() => true, () => false);
  if (!gone) problems.push(`[${label}] слой #firstCup не закрылся после действия`);
  return gone;
}

async function expectButton(p, what, expectedText, label) {
  const got = await p.evaluate((what) => {
    const root = document.getElementById('firstCup');
    const b = root && root.querySelector(`[data-fc="${what}"]`);
    if (!b) return null;
    const cs = getComputedStyle(b), r = b.getBoundingClientRect();
    if (b.hidden || cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity <= 0.01 || r.width < 1 || r.height < 1) return null;
    return String(b.innerText || b.textContent || '').replace(/\s+/g, ' ').trim();
  }, what);
  if (got == null) { problems.push(`[${label}] нет видимой кнопки [data-fc="${what}"]`); return false; }
  if (expectedText != null && !norm(got).includes(norm(expectedText))) {
    problems.push(`[${label}] кнопка [data-fc="${what}"]: «${got}», ожидалось вхождение «${expectedText}»`);
    return false;
  }
  checks++;
  return true;
}

async function clickFc(p, what, label) {
  const selector = `#firstCup [data-fc="${what}"]`;
  const visible = await p.waitForFunction((sel) => {
    const b = document.querySelector(sel);
    if (!b) return false;
    const cs = getComputedStyle(b), r = b.getBoundingClientRect();
    return !b.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.01 && r.width > 1 && r.height > 1;
  }, selector, { timeout: 3000 }).then(() => true, () => false);
  if (!visible) {
    const info = await fcInfo(p);
    problems.push(`[${label}] нет видимой кнопки [data-fc="${what}"] (шаг ${JSON.stringify(info.step)})`);
    return false;
  }
  try { await p.click(selector, { timeout: 3500 }); checks++; return true; }
  catch (e) { problems.push(`[${label}] клик по [data-fc="${what}"] не удался: ${String(e.message).split('\n')[0]}`); return false; }
}

/* Проверка одного шага: точный data-fc-step на #firstCup, якорные тексты, «Пропустить» видна,
   вёрстка корня #firstCup (layoutCheck), нет мусора, флаг ещё не записан, сохранений и партии нет. */
async function checkStep(p, base, step, anchors, mobile, opts = {}) {
  await p.waitForTimeout(200);
  const info = await fcInfo(p);
  if (!info.visible || info.step !== step) {
    problems.push(`[${base}] ожидался видимый шаг «${step}», сейчас ${JSON.stringify({ present: info.present, visible: info.visible, step: info.step })}`);
    return null;
  }
  const label = `${base} · ${step}`;
  if (info.skip) checks++; else problems.push(`[${label}] не видна кнопка «Пропустить» [data-fc="skip"]`);
  const txt = norm(info.text);
  for (const a of anchors) {
    if (txt.includes(norm(a))) checks++;
    else problems.push(`[${label}] нет текста «${a}»; видно: «${txt.slice(0, 180)}»`);
  }
  const junk = await p.evaluate(() => {
    const root = document.getElementById('firstCup');
    const t = root ? String(root.innerText || '') : '';
    return (t.match(/.{0,20}(NaN|не число|undefined|Infinity|\[object|null ₽).{0,20}/g) || []).slice(0, 3);
  });
  if (junk.length) problems.push(`[${label}] мусор в тексте: ${junk.join(' | ').replace(/\s+/g, ' ')}`); else checks++;
  const found = await layoutCheck(p, label, { root: '#firstCup', mobile });
  if (found.length) problems.push(...found); else checks++;
  const st = await storageInfo(p);
  if (opts.seenAllowed) {
    if (st.flag === 'seen') checks++;
    else problems.push(`[${label}] при повторе флаг bk-ufa-first-cup должен оставаться 'seen', а он ${JSON.stringify(st.flag)}`);
  } else if (st.flag == null) checks++;
  else problems.push(`[${label}] флаг bk-ufa-first-cup уже ${JSON.stringify(st.flag)} до finish/skip`);
  const made = SAVE_KEYS.filter((k) => st.saves[k] != null);
  if (!made.length) checks++; else problems.push(`[${label}] заставка создала сохранения: ${made.join(', ')}`);
  const stateNull = await p.evaluate(() => !!(window.BK && BK.App && BK.App.state == null));
  if (stateNull) checks++; else problems.push(`[${label}] партия уже создана (BK.App.state != null) до finish/skip`);
  return info;
}

/* Свойства штатного стартового экрана после finish/skip/повтора. */
async function verifyStartScreen(p, label, opts = {}) {
  await p.waitForTimeout(150);
  const s = await p.evaluate(() => {
    const vis = (el) => {
      if (!el) return false;
      const cs = getComputedStyle(el), r = el.getBoundingClientRect();
      return !el.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.01 && r.width > 1 && r.height > 1;
    };
    const st = document.getElementById('start'), f = document.getElementById('startForm');
    const root = document.getElementById('firstCup'), name = document.getElementById('companyName');
    return {
      start: vis(st), form: vis(f),
      modes: f ? f.querySelectorAll('input[name=startmode]').length : 0,
      replay: vis(st && st.querySelector('[data-fc="replay"]')),
      fc: vis(root),
      flag: localStorage.getItem('bk-ufa-first-cup'),
      stateNull: !!(window.BK && BK.App && BK.App.state == null),
      name: name ? name.value : null,
    };
  });
  ok(s.start, `[${label}] штатный стартовый экран #start виден`);
  ok(s.form, `[${label}] форма старта #startForm видна`);
  eq(s.modes, 5, `[${label}] на старте пять вариантов «С чего начать»`);
  ok(s.replay, `[${label}] на стартовом экране видна кнопка повтора #start [data-fc="replay"]`);
  ok(!s.fc, `[${label}] слой #firstCup закрыт`);
  eq(s.flag, 'seen', `[${label}] флаг bk-ufa-first-cup = seen`);
  if (opts.stateNull) ok(s.stateNull, `[${label}] партия не создана (BK.App.state == null)`);
  if (opts.noSaves) eq((await storageInfo(p)).saves, noSaves(), `[${label}] сохранения не созданы`);
  if (opts.name != null) eq(s.name, opts.name, `[${label}] введённое название сети сохранилось`);
  return s;
}

async function openReplay(p, label) {
  const sel = '#start [data-fc="replay"]';
  const vis = await p.waitForFunction((sel) => {
    const b = document.querySelector(sel);
    if (!b) return false;
    const cs = getComputedStyle(b), r = b.getBoundingClientRect();
    return !b.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.01 && r.width > 1 && r.height > 1;
  }, sel, { timeout: 3500 }).then(() => true, () => false);
  if (!vis) { problems.push(`[${label}] на стартовом экране не видна кнопка повтора ${sel}`); return false; }
  try { await p.click(sel, { timeout: 3500 }); checks++; return true; }
  catch (e) { problems.push(`[${label}] клик по повтору ${sel} не удался: ${String(e.message).split('\n')[0]}`); return false; }
}

async function waitState(p, company, label) {
  const good = await p.waitForFunction((name) => !!(window.BK && BK.App && BK.App.state && BK.App.state.company === name), company, { timeout: 6000 }).then(() => true, () => false);
  if (!good) problems.push(`[${label}] партия «${company}» не началась/не загрузилась (BK.App.state)`);
  return good;
}

/* Полная интерактивная цепочка: brew → serve → money → next → finish (утро уже проверено). */
async function passCupFlow(p, base, mobile) {
  if (!(await clickFc(p, 'brew', `${base} · morning`))) return false;
  let info = await checkStep(p, base, 'brew', ['Кофе готов'], mobile);
  if (!info) return false;
  await expectButton(p, 'serve', 'Выдать заказ', `${base} · brew`);
  ok(!info.buttons.includes('brew'), `[${base} · brew] кнопки brew уже нет`);

  if (!(await clickFc(p, 'serve', `${base} · brew`))) return false;
  info = await checkStep(p, base, 'serve', ['Заказ выдан', 'первые деньги за заказ', '1 ₽', 'символическая плата'], mobile);
  if (!info) return false;
  await expectButton(p, 'money', 'Забрать первые деньги', `${base} · serve`);

  if (!(await clickFc(p, 'money', `${base} · serve`))) return false;
  info = await checkStep(p, base, 'money', ['Первые деньги', '+1 ₽', 'символические'], mobile);
  if (!info) return false;
  await expectButton(p, 'next', 'К «Хлебной карте»', `${base} · money`);

  if (!(await clickFc(p, 'next', `${base} · money`))) return false;
  info = await checkStep(p, base, 'map', ['Хлебная карта', 'От первой чашки'], mobile);
  if (!info) return false;
  await expectButton(p, 'finish', 'Выбрать свой путь', `${base} · map`);

  if (!(await clickFc(p, 'finish', `${base} · map`))) return false;
  return waitFcGone(p, `${base} · после finish`);
}

/* Первый запуск без сохранений: полный проход, повтор (пропуск + Esc), перезагрузка,
   затем обычная партия сохраняется и продолжается. Снимок утра — для приёмки. */
async function mainScenario(browser, vp, dark) {
  const theme = dark ? 'dark' : 'light';
  const base = `${browser.browserType().name()}/${vp}/${theme}`;
  const mobile = vp !== 'd1440';
  const p = await openPage(browser, vp, { firstCup: true, dark, seed: 7919 });
  try {
    const info = await checkStep(p, base, 'morning', MORNING, mobile);
    if (info) {
      await expectButton(p, 'brew', 'Приготовить кофе', `${base} · morning`);
      await expectButton(p, 'skip', 'Пропустить', `${base} · morning`);
      const bname = browser.browserType().name();
      const shot = path.join(OUT, `first-cup-${bname === 'chromium' ? '' : bname + '-'}${vp}-${theme}.png`);
      await p.screenshot({ path: shot });
      shots.push(shot);
      notes.push(`${base}: стартовая сцена — ${path.relative(process.cwd(), shot)}`);

      if (await passCupFlow(p, base, mobile)) {
        if (await waitForStart(p, `${base} · finish`)) await verifyStartScreen(p, `${base} · finish`, { stateNull: true, noSaves: true });

        // повтор со стартового экрана: введённое название не сбрасывается, слои/сохранения не трогаются
        await p.fill('#start #companyName', REPLAY_NAME);
        if (await openReplay(p, `${base} · повтор`)) {
          const rInfo = await checkStep(p, base, 'morning', MORNING, mobile, { seenAllowed: true });
          if (rInfo) {
            eq(await p.evaluate(() => document.querySelector('#companyName') ? document.querySelector('#companyName').value : null), REPLAY_NAME,
              `[${base} · повтор] поле названия под оверлеем сохраняет введённое значение`);
            if (await clickFc(p, 'skip', `${base} · повтор`)) {
              if (await waitFcGone(p, `${base} · повтор/пропуск`)) {
                if (await waitForStart(p, `${base} · повтор/пропуск`)) {
                  await verifyStartScreen(p, `${base} · повтор/пропуск`, { stateNull: true, noSaves: true, name: REPLAY_NAME });
                }
              }
            }
          }
        }

        // повторное открытие страницы: заставка сама больше не появляется
        await p.reload();
        if (await waitForStart(p, `${base} · reload`)) {
          await p.waitForTimeout(300);
          const fc = await fcInfo(p);
          ok(!fc.visible, `[${base} · reload] заставка не показывается повторно после завершения`);
          await verifyStartScreen(p, `${base} · reload`, { stateNull: true, noSaves: true });

          if (await openReplay(p, `${base} · повтор/Esc`)) {
            const rInfo = await fcInfo(p);
            ok(rInfo.visible && rInfo.step === 'morning', `[${base} · повтор/Esc] повтор снова открывается на утре`);
            await p.keyboard.press('Escape');
            if (await waitFcGone(p, `${base} · повтор/Esc`)) {
              if (await waitForStart(p, `${base} · повтор/Esc`)) {
                await verifyStartScreen(p, `${base} · повтор/Esc`, { stateNull: true, noSaves: true });
              }
            }
          }

          // штатная новая партия после заставки: сохраняется и продолжается, заставка не мешает
          await p.fill('#start #companyName', GAME_NAME);
          await p.evaluate(() => {
            const r = document.querySelector('#start input[name=startmode][value=net]');
            if (r && !r.checked) { r.checked = true; r.dispatchEvent(new Event('change', { bubbles: true })); }
          });
          await p.click('#startForm button[type=submit]');
          if (await waitState(p, GAME_NAME, `${base} · новая игра`)) {
            const g = await p.evaluate(() => {
              BK.App.setSpeed(0); BK.App.save();
              const S = BK.App.state;
              return { company: S.company, day: S.day, stores: S.stores.length, raw: localStorage.getItem('bk-ufa-save-v1') };
            });
            eq(g.company, GAME_NAME, `[${base} · новая игра] имя сети в состоянии`);
            ok(!!g.raw, `[${base} · новая игра] сохранение партии записано в bk-ufa-save-v1`);
            ok(!(await fcInfo(p)).visible, `[${base} · новая игра] заставка не появляется поверх начатой партии`);

            await p.reload();
            if (await waitForStart(p, `${base} · reload игры`)) {
              await p.waitForTimeout(300);
              const fc2 = await fcInfo(p);
              ok(!fc2.visible, `[${base} · reload игры] заставка не появляется при существующем сохранении`);
              const st = await storageInfo(p);
              eq(st.flag, 'seen', `[${base} · reload игры] флаг заставки сохраняется`);
              eq(st.saves['bk-ufa-save-v1'], g.raw, `[${base} · reload игры] сохранение партии не изменено заставкой`);
              const cont = p.locator('[data-act="continue"]').first();
              if (await cont.count()) {
                await cont.click();
                if (await waitState(p, GAME_NAME, `${base} · продолжение партии`)) {
                  const loaded = await p.evaluate(() => {
                    BK.App.setSpeed(0);
                    return { company: BK.App.state.company, day: BK.App.state.day, stores: BK.App.state.stores.length };
                  });
                  eq(loaded.company, GAME_NAME, `[${base} · продолжение партии] имя сети после загрузки`);
                  ok(loaded.day >= g.day, `[${base} · продолжение партии] день не откатился: ${loaded.day} < ${g.day}`);
                  ok(loaded.stores >= g.stores, `[${base} · продолжение партии] точки не пропали`);
                  ok(!(await fcInfo(p)).visible, `[${base} · продолжение партии] заставка не перекрывает загруженную игру`);
                }
              } else problems.push(`[${base} · reload игры] нет кнопки продолжения сохранённой партии`);
            }
          }
        }
      }
    }
  } finally {
    recordErrors(p, base);
    await p.context().close();
  }
}

/* Первый запуск без сохранений: сразу «Пропустить» (свежая вкладка, флага нет), перезагрузка,
   повтор и Esc. */
async function skipScenario(browser, vp, dark) {
  const theme = dark ? 'dark' : 'light';
  const base = `${browser.browserType().name()}/${vp}/${theme}/skip`;
  const mobile = vp !== 'd1440';
  const p = await openPage(browser, vp, { firstCup: true, dark, seed: 7919 });
  try {
    const info = await checkStep(p, base, 'morning', MORNING, mobile);
    if (info && await clickFc(p, 'skip', `${base} · morning`)) {
      if (await waitFcGone(p, `${base} · skip`) && await waitForStart(p, `${base} · skip`)) {
        await verifyStartScreen(p, `${base} · skip`, { stateNull: true, noSaves: true });
      }
    }
    await p.reload();
    if (await waitForStart(p, `${base} · reload`)) {
      await p.waitForTimeout(300);
      const fc = await fcInfo(p);
      ok(!fc.visible, `[${base} · reload] после пропуска заставка не появляется снова`);
      await verifyStartScreen(p, `${base} · reload`, { stateNull: true, noSaves: true });
      if (await openReplay(p, `${base} · повтор`)) {
        const rInfo = await fcInfo(p);
        ok(rInfo.visible && rInfo.step === 'morning', `[${base} · повтор] повтор открывается на утре`);
        await p.keyboard.press('Escape');
        if (await waitFcGone(p, `${base} · Esc`) && await waitForStart(p, `${base} · Esc`)) {
          await verifyStartScreen(p, `${base} · Esc`, { stateNull: true, noSaves: true });
        }
      }
    }
  } finally {
    recordErrors(p, base);
    await p.context().close();
  }
}

/* Нормальное сохранение для сценариев «не мешать сохранениям» (создаётся штатной игрой). */
async function makeSavedGame(browser) {
  const label = `${browser.browserType().name()}/make-save`;
  const p = await openPage(browser, 'd1440', { seed: 7919 });
  try {
    if (!(await waitForStart(p, label))) return null;
    await p.fill('#start #companyName', SAVED_COMPANY);
    await p.click('#startForm button[type=submit]');
    if (!(await waitState(p, SAVED_COMPANY, label))) return null;
    const res = await p.evaluate(() => {
      BK.App.setSpeed(0); BK.App.save();
      const S = BK.App.state;
      return { raw: localStorage.getItem('bk-ufa-save-v1'), company: S.company, day: S.day, stores: S.stores.length };
    });
    if (!res.raw) { problems.push(`[${label}] не удалось получить сохранение`); return null; }
    checks++;
    return res;
  } finally {
    recordErrors(p, label);
    await p.context().close();
  }
}

/* Существующее сохранение (слот 1): заставка не показывается и не пишет флаг, игра грузится;
   она же доступна по «Повтору» и пропуск/повтор не меняют сохранения. */
async function savedScenario(browser, vp, save) {
  const base = `${browser.browserType().name()}/${vp}/saved`;
  const p = await openPage(browser, vp, { firstCup: true, save: save.raw, seed: 7919 });
  try {
    await p.waitForFunction(() => !!(window.BK && BK.App && BK.Slots && (document.getElementById('firstCup') || (document.getElementById('start') && !document.getElementById('start').hidden && document.getElementById('startForm')))), null, { timeout: 5000 }).catch(() => {});
    await p.waitForTimeout(350);
    const fc = await fcInfo(p);
    ok(!fc.visible, `[${base}] при существующем сохранении заставка не показывается`);
    const st = await storageInfo(p);
    eq(st.flag, null, `[${base}] при существующем сохранении флаг заставки не пишется`);
    eq(st.saves['bk-ufa-save-v1'], save.raw, `[${base}] сохранение слота 1 не изменено до загрузки`);
    if (!(await waitForStart(p, base))) return;

    await verifyStartNoIntro(p, base);
    const slotsText = norm(await p.evaluate(() => String((document.getElementById('slots') || {}).innerText || '')));
    ok(slotsText.includes(norm(SAVED_COMPANY)), `[${base}] сохранённая игра видна в слотах стартового экрана`);

    const cont = p.locator('[data-act="continue"]').first();
    if ((await cont.count()) === 0) { problems.push(`[${base}] нет кнопки продолжения сохранения`); return; }
    await cont.click();
    if (await waitState(p, SAVED_COMPANY, `${base} · загрузка`)) {
      const m = await p.evaluate(() => {
        BK.App.setSpeed(0);
        return { company: BK.App.state.company, day: BK.App.state.day, stores: BK.App.state.stores.length };
      });
      eq(m.company, save.company, `[${base} · загрузка] имя сети`);
      ok(m.day >= save.day, `[${base} · загрузка] день не меньше сохранённого`);
      ok(m.stores >= save.stores, `[${base} · загрузка] число точек не меньше сохранённого`);
      ok(!(await fcInfo(p)).visible, `[${base} · загрузка] заставка не перекрывает игру`);
      eq((await storageInfo(p)).flag, null, `[${base} · загрузка] флаг заставки не появился`);
    }

    // назад на стартовый экран; снимок сохранений ДО повтора
    await p.evaluate(() => { BK.App.setSpeed(0); BK.App.toStart(); });
    if (!(await waitForStart(p, `${base} · toStart`))) return;
    await p.waitForTimeout(200);
    const before = await storageInfo(p);
    ok(!!before.saves['bk-ufa-save-v1'], `[${base} · toStart] сохранение остаётся в слоте`);
    eq(before.flag, null, `[${base} · toStart] флаг заставки всё ещё не записан`);

    if (await openReplay(p, `${base} · повтор при сохранении`)) {
      const rInfo = await fcInfo(p);
      ok(rInfo.visible && rInfo.step === 'morning', `[${base} · повтор] открывается утро, даже когда есть сохранение`);
      eq((await storageInfo(p)).saves, before.saves, `[${base} · повтор] открытие повтора не меняет сохранения`);
      eq((await storageInfo(p)).flag, null, `[${base} · повтор] открытие повтора не ставит флаг`);
      if (await clickFc(p, 'skip', `${base} · повтор при сохранении`)) {
        if (await waitFcGone(p, `${base} · повтор/пропуск`) && await waitForStart(p, `${base} · повтор/пропуск`)) {
          const after = await storageInfo(p);
          eq(after.saves, before.saves, `[${base} · повтор/пропуск] пропуск не меняет и не удаляет сохранения`);
          eq(after.flag, 'seen', `[${base} · повтор/пропуск] флаг = seen после пропуска`);
          ok(await p.evaluate(() => BK.App.state == null), `[${base} · повтор/пропуск] партия не создана`);
          const cont2 = p.locator('[data-act="continue"]').first();
          if ((await cont2.count()) > 0) {
            await cont2.click();
            if (await waitState(p, SAVED_COMPANY, `${base} · продолжение после повтора`)) {
              const m2 = await p.evaluate(() => { BK.App.setSpeed(0); return { company: BK.App.state.company, day: BK.App.state.day }; });
              eq(m2.company, save.company, `[${base} · продолжение после повтора] сохранённая партия грузится`);
              ok(m2.day >= save.day, `[${base} · продолжение после повтора] день партии сохранился`);
            }
          }
        }
      }
    }
  } finally {
    recordErrors(p, base);
    await p.context().close();
  }
}

async function verifyStartNoIntro(p, label) {
  const st = await p.evaluate(() => {
    const vis = (el) => { if (!el) return false; const cs = getComputedStyle(el), r = el.getBoundingClientRect(); return !el.hidden && cs.display !== 'none' && cs.visibility !== 'hidden' && +cs.opacity > 0.01 && r.width > 1 && r.height > 1; };
    return {
      start: vis(document.getElementById('start')), form: vis(document.getElementById('startForm')),
      fc: vis(document.getElementById('firstCup')),
      replay: vis(document.querySelector('#start [data-fc="replay"]')),
      modes: document.querySelectorAll('#startForm input[name=startmode]').length,
    };
  });
  ok(st.start && st.form, `[${label}] стартовый экран и форма видны`);
  ok(!st.fc, `[${label}] заставки нет`);
  eq(st.modes, 5, `[${label}] пять путей старта на месте`);
  ok(st.replay, `[${label}] повтор доступен на стартовом экране`);
  return st;
}

/* Только слот 2 (не слот 1): сохранение всё равно не перекрывается заставкой и флаг не пишется;
   чужие ключи (тема/звук/обучение) показ не блокируют. */
async function slot2Scenario(browser, vp, save) {
  const base = `${browser.browserType().name()}/${vp}/slot2`;
  const p = await openPage(browser, vp, { firstCup: true, seed: 7919 });
  try {
    // чистый первый запуск: заставка есть
    await waitFirstCup(p, 'morning', `${base} · чистый запуск`);
    // чужие ключи не блокируют показ
    await p.evaluate(() => { try { localStorage.setItem('bk-ufa-tutorial', '0'); localStorage.setItem('bk-ufa-sound', '0'); localStorage.setItem('bk-ufa-theme', 'dark'); } catch (e) {} });
    await p.reload();
    const withKeys = await waitFirstCup(p, 'morning', `${base} · чужие ключи`);
    if (withKeys) checks++;
    const st0 = await storageInfo(p);
    eq(st0.flag, null, `[${base}] до пропуска флаг всё ещё не записан`);

    // сохранение только в слоте 2, слот 1 пуст, флага нет
    await p.evaluate((raw) => {
      try {
        localStorage.removeItem('bk-ufa-save-v1');
        localStorage.setItem('bk-ufa-save-v1-slot2', raw);
        localStorage.setItem('bk-ufa-slot', '2');
      } catch (e) {}
    }, save.raw);
    await p.reload();
    await p.waitForFunction(() => !!(window.BK && BK.App && BK.Slots && document.getElementById('startForm')), null, { timeout: 5000 }).catch(() => {});
    await p.waitForTimeout(350);
    const fc = await fcInfo(p);
    ok(!fc.visible, `[${base}] сохранение только в слоте 2 не запускает заставку`);
    const st = await storageInfo(p);
    eq(st.flag, null, `[${base}] при сохранении в слоте 2 флаг не пишется`);
    eq(st.saves['bk-ufa-save-v1'], null, `[${base}] слот 1 остаётся пустым`);
    eq(st.saves['bk-ufa-save-v1-slot2'], save.raw, `[${base}] сохранение слота 2 не тронуто`);
    if (!(await waitForStart(p, base))) return;
    await verifyStartNoIntro(p, base);
    const cont = p.locator('#slots [data-act="continue"][data-arg="2"]');
    if ((await cont.count()) === 0) { problems.push(`[${base}] нет кнопки продолжения слота 2`); return; }
    await cont.first().click();
    if (await waitState(p, SAVED_COMPANY, `${base} · загрузка слота 2`)) {
      const m = await p.evaluate(() => { BK.App.setSpeed(0); return { company: BK.App.state.company, day: BK.App.state.day, stores: BK.App.state.stores.length }; });
      eq(m.company, save.company, `[${base} · загрузка] имя сети из слота 2`);
      ok(m.day >= save.day, `[${base} · загрузка] день сохранения слота 2`);
      ok(m.stores >= save.stores, `[${base} · загрузка] точки сохранения слота 2`);
      ok(!(await fcInfo(p)).visible, `[${base} · загрузка] заставка не перекрывает игру из слота 2`);
      eq((await storageInfo(p)).flag, null, `[${base} · загрузка] флаг заставки не появился`);
    }
  } finally {
    recordErrors(p, base);
    await p.context().close();
  }
}

(async () => {
  const browser = await pw[process.env.BR === 'webkit' ? 'webkit' : 'chromium'].launch();
  const bname = browser.browserType().name();
  try {
    const views = ['d1440', 'm390', 'm360'];
    // 1) первый запуск без сохранений: полный интерактивный проход + повтор + перезагрузка + своя партия
    for (const vp of views) for (const dark of [false, true]) await safely(`main/${vp}/${dark ? 'dark' : 'light'}`, () => mainScenario(browser, vp, dark));
    // 2) первый запуск без сохранений: сразу пропуск кнопкой
    for (const vp of views) await safely(`skip/${vp}`, () => skipScenario(browser, vp, false));
    // 3) существующее сохранение (слот 1) не перекрывается заставкой; повтор его не портит
    const save = await safely('make-save', () => makeSavedGame(browser));
    // 4) сохранение только в слоте 2 тоже блокирует автозаставку; чужие ключи — нет
    if (save && save.raw) {
      for (const vp of ['d1440', 'm390']) await safely(`saved/${vp}`, () => savedScenario(browser, vp, save));
      for (const vp of ['d1440', 'm390']) await safely(`slot2/${vp}`, () => slot2Scenario(browser, vp, save));
    } else {
      problems.push('нет валидного сохранения для сценариев saved/slot2');
    }
  } finally {
    await browser.close();
  }
  const report = { browser: bname, checks, problems, notes, shots };
  fs.writeFileSync(path.join(OUT, `first-cup-${bname}.json`), JSON.stringify(report, null, 2) + '\n');
  if (problems.length) {
    console.error(`ПЕРВАЯ ЧАШКА (${bname}): ${checks} проверок, ${problems.length} проблем:\n- ` + problems.join('\n- '));
    process.exitCode = 1;
  } else {
    console.log(`ПЕРВАЯ ЧАШКА (${bname}): ${checks} проверок, 0 проблем`);
  }
  for (const n of notes) console.log('  ' + n);
})().catch((e) => { console.error(e); process.exit(1); });
