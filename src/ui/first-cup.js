/* «ПЕРВАЯ ЧАШКА» — интерактивное знакомство при первом запуске (src/ui/first-cup.js + first-cup.css).
   Сюжет: утро, кофейня «Калач», первый гость у прилавка; игрок жмёт «Приготовить кофе» → «Выдать заказ» →
   получает символические первые деньги (+1 ₽, только на экране — экономика и сохранение не затрагиваются) →
   «Хлебная карта» → штатный стартовый экран с выбором одного из пяти путей.
   Правила:
     • показывается только при первом запуске: нет флага 'bk-ufa-first-cup' = 'seen' и нет ни одного сохранения
       в трёх слотах (сырые ключи bk-ufa-save-v1 / -slot2 / -slot3); партия уже идёт — не показываем;
       без доступного localStorage (приватный режим) автопоказ не включаем — «первый запуск» не отличить от повтора;
     • не блокирует продолжение и QA: qa/lib.js ставит флаг 'seen' до загрузки; ?firstcup=0 — не показывать,
       ?firstcup=1 — показать принудительно; BK.App.skipFirstCup() — пропустить;
     • «Пропустить» видна сразу на каждом шаге (и Esc), Tab/Shift+Tab, Enter/Пробел — основное действие;
     • пиксельная сцена — существующим движком BK.Px (Px.stage + Px.scenes.kalach), сторонних файлов нет;
     • звук и музыка — только через BK.Sound.play/music: выключатели в настройках соблюдаются сами;
     • слой #firstCup удаляется из DOM при закрытии; флаг 'seen' пишется только по finish/skip;
     • повтор — кнопка [data-fc="replay"] внутри #start (её вставляет onStart); партию и слоты не трогает. */
var BK = globalThis.BK || (globalThis.BK = {});
(function () {
  const KEY = 'bk-ufa-first-cup';
  const SAVE_KEYS = ['bk-ufa-save-v1', 'bk-ufa-save-v1-slot2', 'bk-ufa-save-v1-slot3']; // BK.Slots: keyOf(1..3)
  const ORDER = ['cap']; // капучино → иконка latte в пузыре заказа

  /* шаги строго синхронные: один клик — один переход; никаких таймеров и удержаний */
  const STEPS = [
    { id: 'morning', n: 1, title: 'Утро. Кофейня «Калач»',
      text: 'Раннее утро, за окном просыпается город. Вы за стойкой, а к прилавку уже подошел первый гость — он ждёт свой кофе.',
      action: { id: 'brew', label: 'Приготовить кофе' } },
    { id: 'brew', n: 2, title: 'Кофе готов',
      text: 'Кофемашина тихо шипит и выпускает пар. Первый гость ждёт свой заказ — осталось его выдать.',
      action: { id: 'serve', label: 'Выдать заказ' } },
    { id: 'serve', n: 3, title: 'Заказ выдан',
      text: 'Гость улыбается, стакан уже у него в руках. В кассу впервые падают монеты — первые деньги за заказ.',
      receipt: true,
      action: { id: 'money', label: 'Забрать первые деньги' } },
    { id: 'money', n: 4, title: 'Первые деньги',
      text: 'Символические первые деньги за заказ. Настоящая экономика начнется с вашей партии: эти 1 ₽ только на этом экране и никуда не записываются.',
      money: true,
      action: { id: 'next', label: 'К «Хлебной карте»' } },
    { id: 'map', n: 5, title: 'Хлебная карта', map: true, subtitle: 'От первой чашки — к своей сети пекарен',
      text: 'Дальше — ваш ход. На стартовом экране выберите один из пяти путей: пролог «Бариста», сразу своя сеть, сразу своя кофейня, сразу Россия или сразу холдинг.',
      action: { id: 'finish', label: 'Выбрать свой путь' } },
  ];

  let open = false, root = null, step = null, stage = null, sceneOpts = null, pendingCoin = false, lastFocus = null;

  /* ---------------- хранилище и окружение ---------------- */
  function get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* без хранилища заставка живёт до перезагрузки */ } }
  function storageOk() { try { const k = '__bk_fc_probe'; localStorage.setItem(k, '1'); const ok = localStorage.getItem(k) === '1'; localStorage.removeItem(k); return ok; } catch (e) { return false; } }
  function seen() { const v = get(KEY); return v === 'seen' || v === '1'; }
  function hasSaves() {
    for (const k of SAVE_KEYS) { const v = get(k); if (v != null && String(v).trim() !== '') return true; }
    return false;
  }
  function query(name) { try { return new URLSearchParams(globalThis.location.search).get(name); } catch (e) { return null; } }
  function snd(name) { try { if (BK.Sound && BK.Sound.play) BK.Sound.play(name); } catch (e) { /* звук необязателен */ } }
  function music() { try { if (BK.Sound && BK.Sound.music) BK.Sound.music('game'); } catch (e) {} }

  /* ---------------- пиксельная сцена (существующий BK.Px) ---------------- */
  function makeStage() {
    const Px = BK.Px;
    if (!Px || !Px.stage || !Px.scenes || !Px.scenes.kalach) { stage = null; return; }
    stage = Px.stage({
      cls: 'fc-px', fps: 12,
      label: 'Утро в кофейне «Калач»: первый гость у прилавка, вы за стойкой',
      height: (W) => Math.round(W * 0.55),
      scale: (avail) => (avail >= 780 ? 3 : avail >= 520 ? 2 : 1),
      minW: 240, maxW: 300,
      draw: drawScene,
    });
  }
  // t — секунды; sceneOpts живёт между кадрами (в нём o.pos очереди и o.coin для монеток)
  function drawScene(b, t, W, H) {
    if (!sceneOpts) return;
    if (pendingCoin) { sceneOpts.coin = t; pendingCoin = false; } // «Выдать заказ»: монетки летят в кассу 0,9 с
    BK.Px.scenes.kalach(b, t, W, H, sceneOpts);
  }
  function applyScene(id) {
    if (!sceneOpts) return;
    const g = sceneOpts.queue[0];
    sceneOpts.heroEmo = 'smile'; sceneOpts.bubble = null; sceneOpts.coin = 0;
    sceneOpts.rashidEmo = 'neutral'; sceneOpts.gulyaEmo = 'smile';
    g.order = ORDER; g.pat = 1;
    if (id === 'morning') {
      sceneOpts.heroEmo = 'smile'; // утро, гость подходит к прилавку с заказом
    } else if (id === 'brew') {
      sceneOpts.heroEmo = 'happy'; sceneOpts.bubble = ['latte']; // вы готовите кофе, гость ждёт
    } else if (id === 'serve') {
      g.order = []; sceneOpts.heroEmo = 'happy'; sceneOpts.bubble = ['coin']; pendingCoin = true; // гость получил кофе, монетки в кассу
    } else if (id === 'money') {
      g.order = []; sceneOpts.heroEmo = 'happy'; sceneOpts.bubble = ['coin'];
    } else if (id === 'map') {
      g.order = []; sceneOpts.heroEmo = 'happy'; sceneOpts.bubble = ['heart'];
    }
  }

  /* ---------------- разметка шага ---------------- */
  function receiptHtml() {
    return `<div class="fc-receipt"><span class="fc-receipt-k">Первые деньги за заказ</span><b>+1 ₽</b><span class="fc-receipt-n">символическая плата</span></div>`;
  }
  function moneyHtml() {
    return `<div class="fc-money"><span class="fc-money-amt" aria-hidden="true">+1 ₽</span><span class="fc-money-lbl">первые деньги за заказ</span><span class="fc-money-note">Символические деньги — только для настроения. В экономику игры они не идут: считаться будет с вашей партии.</span></div>`;
  }
  function titleHtml(st) {
    if (st.map) return `<h2 class="fc-title fc-wordmark" id="fc-title"><span>Хлебная</span> <em>карта</em></h2>`;
    return `<h2 class="fc-title" id="fc-title">${st.title}</h2>`;
  }
  function cardHtml(st) {
    return `<div class="fc-card${st.map ? ' fc-card-map' : ''}">
      <div class="fc-top">
        <span class="fc-eyebrow">Первая чашка</span>
        <button type="button" class="fc-skip" data-fc="skip" aria-label="Пропустить знакомство">Пропустить <span aria-hidden="true">→</span></button>
      </div>
      <div class="fc-stage"></div>
      <div class="fc-body">
        <p class="fc-count" aria-hidden="true">Шаг ${st.n} из ${STEPS.length}</p>
        ${titleHtml(st)}
        ${st.subtitle ? `<p class="fc-mapnote">${st.subtitle}</p>` : ''}
        <p class="fc-text">${st.text}</p>
        ${st.receipt ? receiptHtml() : ''}
        ${st.money ? moneyHtml() : ''}
        <div class="fc-actions">
          <button type="button" class="btn primary fc-primary" data-fc="${st.action.id}">${st.action.label}</button>
        </div>
        <p class="fc-note">Enter или пробел — действие · Tab — кнопки · Esc — пропустить</p>
      </div>
    </div>`;
  }

  function render(id) {
    if (!open || !root) return;
    const st = STEPS.find((s) => s.id === id);
    if (!st) return;
    step = id;
    root.setAttribute('data-fc-step', id);
    root.innerHTML = cardHtml(st);
    applyScene(id);
    const slot = root.querySelector('.fc-stage');
    if (stage && slot) stage.attach(slot);
    else if (slot) slot.innerHTML = '<div class="fc-noart" aria-hidden="true">☕</div>';
    if (stage) { try { stage.paint(performance.now() / 1000); } catch (e) {} }
    focusPrimary();
  }
  function focusPrimary() {
    if (!root) return;
    const p = root.querySelector('.fc-primary');
    if (p) { try { p.focus({ preventScroll: true }); } catch (e) { try { p.focus(); } catch (e2) {} } }
  }

  /* ---------------- открыть / шаги / закрыть ---------------- */
  function show() {
    if (open || typeof document === 'undefined' || !document.body) return;
    open = true; lastFocus = document.activeElement;
    // состояние сцены одно на все шаги; позиции гостя и время монеток хранит сам объект
    sceneOpts = {
      mode: 'shift', light: 'morning', heroEmo: 'smile', gulyaEmo: 'smile', rashidEmo: 'neutral', fill: 1,
      bubble: null, coin: 0, queue: [{ id: 'first-guest', look: 0, pat: 1, order: ORDER }],
    };
    root = document.createElement('div');
    root.id = 'firstCup';
    root.className = 'fc';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'fc-title');
    document.body.appendChild(root);
    root.addEventListener('click', onClick);
    document.addEventListener('keydown', onKey, true);
    document.documentElement.classList.add('fc-open');
    makeStage();
    render('morning');
    music();
  }

  function teardown() {
    open = false;
    document.removeEventListener('keydown', onKey, true);
    if (root) { root.removeEventListener('click', onClick); root.remove(); root = null; }
    if (stage) { try { stage.destroy(); } catch (e) { try { stage.detachObs(); } catch (e2) {} } stage = null; }
    sceneOpts = null; pendingCoin = false; step = null;
    document.documentElement.classList.remove('fc-open');
  }
  function finish() {
    if (!open) return;
    snd('tap'); teardown(); set(KEY, 'seen'); restoreFocus(); music();
  }
  function skip() {
    if (!open) return;
    snd('click'); teardown(); set(KEY, 'seen'); restoreFocus(); music();
  }
  function close() { // программно: ушли в игру / перерисовали старт — без флага и без переноса фокуса
    if (!open) return;
    teardown();
  }
  function restoreFocus() {
    const start = document.querySelector('#start');
    const replay = start && !start.hidden ? start.querySelector('[data-fc="replay"]') : null;
    const el = replay || lastFocus;
    lastFocus = null;
    if (el && el.focus && el.isConnected) { try { el.focus({ preventScroll: true }); } catch (e) { try { el.focus(); } catch (e2) {} } }
  }

  function onClick(e) {
    const b = e.target && e.target.closest ? e.target.closest('[data-fc]') : null;
    if (!b || !root || !root.contains(b)) return;
    const act = b.getAttribute('data-fc');
    if (act === 'skip') { skip(); return; }
    if (act === 'brew' && step === 'morning') { snd('click'); render('brew'); }
    else if (act === 'serve' && step === 'brew') { render('serve'); snd('coin'); }
    else if (act === 'money' && step === 'serve') { render('money'); snd('money'); }
    else if (act === 'next' && step === 'money') { render('map'); snd('ribbon'); }
    else if (act === 'finish' && step === 'map') { finish(); }
  }

  // клавиатура: Esc — сразу пропустить; Tab/Shift+Tab — только внутри слоя; Enter/Пробел без фокуса на кнопке — основное действие
  function onKey(e) {
    if (!open || !root) return;
    if (e.key === 'Escape' || e.key === 'Esc') { e.preventDefault(); e.stopPropagation(); skip(); return; }
    if (e.key === 'Tab') {
      const list = [...root.querySelectorAll('button:not([disabled])')];
      if (!list.length) { e.preventDefault(); return; }
      const i = list.indexOf(document.activeElement);
      if (e.shiftKey) { if (i <= 0) { e.preventDefault(); list[list.length - 1].focus(); } }
      else if (i === -1 || i === list.length - 1) { e.preventDefault(); list[0].focus(); }
      return;
    }
    const onBtn = e.target && e.target.closest && e.target.closest('button');
    if (!onBtn && (e.key === 'Enter' || e.key === ' ' || e.key === 'Spacebar')) {
      e.preventDefault();
      const p = root.querySelector('.fc-primary'); if (p) p.click();
    }
  }

  /* ---------------- стартовый экран: автопоказ и кнопка повтора ---------------- */
  // вызывается из app.js boot() после startScreen()/continueGame(): решает, показывать ли знакомство
  function maybeShow() {
    if (open) return false;
    if (BK.App && BK.App.state) return false; // партия уже идёт или загружена — не мешаем продолжению
    const q = query('firstcup');
    if (q === '0') return false;
    if (q === '1') { show(); return true; } // принудительно (ручная отладка / отдельный QA-прогон)
    if (!storageOk()) return false; // хранилище недоступно (приватный режим): «первый запуск» не отличить от повторного — не навязываем; повтор есть кнопкой
    if (seen() || hasSaves()) return false; // уже видели или есть сохранение — всё как раньше
    show();
    return true;
  }
  // вызывается из app.js startScreen() после отрисовки #start: вставляет кнопку повтора (без дублей)
  function onStart(el) {
    if (!el) return;
    el.querySelectorAll('[data-fc="replay"]').forEach((n) => { const box = n.closest('.fc-replay'); (box || n).remove(); });
    const lead = el.querySelector('.start-in .lead') || el.querySelector('.lead');
    if (!lead) return;
    const box = document.createElement('div');
    box.className = 'fc-replay';
    box.innerHTML = '<button type="button" class="btn fc-replay-btn" data-fc="replay" aria-label="Первая чашка — посмотреть знакомство еще раз"><span class="fc-replay-ic" aria-hidden="true">☕</span><span>Первая чашка — посмотреть еще раз</span></button>';
    lead.insertAdjacentElement('afterend', box); // сразу под вводным абзацем — видно без прокрутки
    const btn = box.querySelector('[data-fc="replay"]');
    if (btn) btn.addEventListener('click', () => { close(); show(); }); // заново с шага morning, #start и сохранения не трогаем
  }
  function replay() { close(); show(); }

  BK.FirstCup = { show, close, skip, finish, replay, maybeShow, onStart, get active() { return open; }, get step() { return step; }, KEY, STEPS: STEPS.map((s) => s.id) };
})();
