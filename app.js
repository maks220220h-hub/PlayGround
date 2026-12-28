'use strict';

/* ============================================================
   МЦД-3: Машинист — интерфейс, меню, модальные окна и игровой цикл
   ============================================================ */
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const ui = {
  screen: 'menu',
  modal: null,
  paused: false,
  helpFrom: null,
  finished: false,
  active: null,
  hold: { throttle: false, brake: false },
  holdSources: { throttle: new Set(), brake: new Set() },
  routeSig: '',
  popupTimer: 0,
  previewRaf: 0,
  previewStart: 0,
  gameRaf: 0,
  lastTs: 0,
  lastHud: {}
};

const menu = { trainId: 'ivolga3', dir: 1, len: 5 };
let session = null;
let soundOn = true;

/* ---------- Утилиты ---------- */
function clamp(v, a, b) { return Math.max(a, Math.min(b, v)); }
function fmtTime(sec) {
  sec = Math.max(0, Math.floor(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
function fmtDelay(sec) {
  const sign = sec >= 0 ? '+' : '-';
  sec = Math.abs(Math.round(sec));
  const m = Math.floor(sec / 60), s = sec % 60;
  return `${sign}${m}:${String(s).padStart(2, '0')}`;
}
function setText(el, value) {
  if (!el) return;
  const v = String(value);
  if (el._lastText !== v) { el._lastText = v; el.textContent = v; }
}
function setClass(el, cls, on) {
  if (!el) return;
  if (el.classList.contains(cls) !== !!on) el.classList.toggle(cls, !!on);
}
function safeGet(key) { try { return localStorage.getItem(key); } catch (e) { return null; } }
function safeSet(key, val) { try { localStorage.setItem(key, val); } catch (e) { /* ignore */ } }

/* ---------- Звук ---------- */
(function initSound() {
  const saved = safeGet('mcd3-sound');
  if (saved === '0') soundOn = false;
})();

function applySoundUI() {
  GameAudio.setEnabled(soundOn);
  const mBtn = $('#menuSoundBtn'), gBtn = $('#soundBtn');
  if (mBtn) {
    mBtn.setAttribute('aria-pressed', String(soundOn));
    mBtn.classList.toggle('muted', !soundOn);
    const sp = mBtn.querySelector('span');
    if (sp) sp.textContent = soundOn ? 'Звук' : 'Без звука';
  }
  if (gBtn) {
    gBtn.setAttribute('aria-pressed', String(soundOn));
    gBtn.classList.toggle('off', !soundOn);
    gBtn.setAttribute('aria-label', soundOn ? 'Выключить звук' : 'Включить звук');
  }
}
function toggleSound() {
  soundOn = !soundOn;
  safeSet('mcd3-sound', soundOn ? '1' : '0');
  GameAudio.setEnabled(soundOn);
  applySoundUI();
  if (soundOn) { GameAudio.ensure(); GameAudio.click(); }
  else if (ui.screen === 'game') GameAudio.update({ active: false });
}

/* ---------- Тосты и всплывающие сообщения ---------- */
const toastsEl = $('#toasts');
let lastToast = { text: '', at: 0 };
function showToast(text, kind = 'info') {
  if (!text || !toastsEl) return;
  const now = performance.now();
  if (lastToast.text === text && now - lastToast.at < 900) return;
  lastToast = { text, at: now };
  while (toastsEl.children.length >= 3) toastsEl.firstElementChild.remove();
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  toastsEl.appendChild(el);
  setTimeout(() => {
    el.classList.add('out');
    setTimeout(() => el.remove(), 300);
  }, 2600);
}
function showStopPopup(detail) {
  const el = $('#stopPopup');
  if (!el) return;
  const arrow = detail.accPts >= 150 ? '★ ' : '';
  el.innerHTML = `
    <div class="sp-title">${arrow}${detail.accLabel} · ${detail.err.toFixed(1)} м</div>
    <div class="sp-sub">${detail.punLabel} · ${fmtDelay(detail.delay)}</div>
    <div class="sp-pts">+${detail.total} очков</div>`;
  el.classList.add('show');
  clearTimeout(ui.popupTimer);
  ui.popupTimer = setTimeout(() => el.classList.remove('show'), 2600);
}

/* ---------- Модальные окна ---------- */
const modalBackdrop = $('#modalBackdrop');
const modalContent = $('#modalContent');
const modalClose = $('#modalClose');

function openModal(name, html, opts = {}) {
  ui.modal = name;
  modalContent.innerHTML = html;
  modalClose.hidden = !!opts.hideClose;
  modalBackdrop.hidden = false;
  modalContent.parentElement.scrollTop = 0;
}
function closeModal() {
  modalBackdrop.hidden = true;
  modalContent.innerHTML = '';
  ui.modal = null;
}

const HELP_HTML = `
  <div class="modal-kicker">Инструкция машиниста</div>
  <h2 id="modalTitle">Как играть</h2>
  <p>Вы ведёте электропоезд по МЦД-3. Задача — пройти смену без нарушений, точно останавливаясь у платформ, вовремя открывая двери и соблюдая график.</p>
  <div class="help-cards">
    <div class="help-card"><span class="hc-num">1</span><div><b>Начните с посадки</b><span>На стартовой станции поезд уже стоит у метки. Нажмите «Открыть двери», дождитесь посадки и закройте двери.</span></div></div>
    <div class="help-card"><span class="hc-num">2</span><div><b>Разгон и торможение</b><span>Удерживайте «Тяга» для разгона и «Тормоз» для замедления. Тормозите заранее: остановитесь так, чтобы нос поезда оказался у знака «СТОП» (допуск ±10 м).</span></div></div>
    <div class="help-card"><span class="hc-num">3</span><div><b>Двери и пассажиры</b><span>Двери открываются только на стоянке у платформы. С открытыми дверями тяга заблокирована. Дождитесь окончания посадки перед закрытием.</span></div></div>
    <div class="help-card"><span class="hc-num">4</span><div><b>Скорость и график</b><span>Следите за знаком ограничения: на участке Крюково — Химки разрешено 140 км/ч, далее — 120 км/ч. Превышение снижает безопасность.</span></div></div>
    <div class="help-card"><span class="hc-num">5</span><div><b>Если проехали метку</b><span>Остановитесь, нажмите «Реверс» (R) и осадите состав назад к знаку «СТОП». Реверс переключается только на стоянке при закрытых дверях.</span></div></div>
    <div class="help-card"><span class="hc-num">6</span><div><b>Конечная станция</b><span>Откройте двери, дождитесь высадки и закройте двери — рейс завершён, вы увидите итоговую оценку.</span></div></div>
  </div>
  <div class="keys-table">
    <div><span>Тяга</span><kbd>W / ↑</kbd></div>
    <div><span>Тормоз</span><kbd>S / ↓</kbd></div>
    <div><span>Двери</span><kbd>Пробел / E</kbd></div>
    <div><span>Реверс</span><kbd>R</kbd></div>
    <div><span>Сигнал</span><kbd>H</kbd></div>
    <div><span>Пауза / звук</span><kbd>P / M</kbd></div>
  </div>
  <div class="modal-actions"><button class="btn-primary" type="button" data-action="help-close">Понятно</button></div>`;

function openHelp(from) {
  ui.helpFrom = from;
  if (from === 'menu') {
    openModal('help', HELP_HTML);
  } else {
    ui.paused = true;
    clearHolds();
    openModal('help', HELP_HTML);
  }
}
function closeHelp() {
  const from = ui.helpFrom;
  ui.helpFrom = null;
  if (from === 'pause') {
    openPauseModal();
  } else if (from === 'game') {
    closeModal();
    ui.paused = false;
    ui.lastTs = performance.now();
  } else {
    closeModal();
  }
}
function openPauseModal() {
  openModal('pause', `
    <div class="modal-kicker">Пауза</div>
    <h2 id="modalTitle">Поезд остановлен</h2>
    <p>Рейс приостановлен. Можно перевести дух, повторить правила или начать смену заново.</p>
    <div class="pause-grid">
      <button class="btn-primary" type="button" data-action="resume">Продолжить рейс</button>
      <button class="btn-secondary" type="button" data-action="restart">Начать заново</button>
      <button class="btn-secondary" type="button" data-action="help-pause">Как играть</button>
      <button class="btn-secondary span-2" type="button" data-action="menu">В главное меню</button>
    </div>`);
}

modalClose.addEventListener('click', () => {
  if (ui.modal === 'help') closeHelp();
  else if (ui.modal === 'pause') resumeGame();
  else if (ui.modal === 'route') closeRouteSheet();
});
modalContent.addEventListener('click', e => {
  const btn = e.target.closest('[data-action]');
  if (!btn) return;
  const action = btn.dataset.action;
  if (action === 'resume') resumeGame();
  else if (action === 'restart') restartGame();
  else if (action === 'menu') returnToMenu();
  else if (action === 'help-pause') openHelp('pause');
  else if (action === 'help-game') openHelp('game');
  else if (action === 'help-close') closeHelp();
  else if (action === 'again') restartGame();
  else if (action === 'route-close') closeRouteSheet();
});

/* ---------- Меню ---------- */
function currentTrain() {
  return TRAINS.find(t => t.id === menu.trainId) || TRAINS[1];
}

function miniTrainSVG(cfg) {
  const l = cfg.livery;
  const cid = `clip-${cfg.id}`;
  const windows = [10, 22, 46, 58, 84, 96].map((x, i) =>
    `<rect x="${x}" y="19" width="9.5" height="8" rx="2" fill="${i % 3 === 0 ? '#ffd98e' : '#f3c777'}" opacity="0.92"/>`
  ).join('');
  return `<svg viewBox="0 0 120 56" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
    <defs><clipPath id="${cid}"><rect x="4" y="14" width="112" height="27" rx="9"/></clipPath></defs>
    <rect x="16" y="9" width="80" height="8" rx="4" fill="${l.roof}"/>
    <rect x="4" y="14" width="112" height="27" rx="9" fill="${l.body}" stroke="rgba(5,12,24,0.55)"/>
    <g clip-path="url(#${cid})">
      <rect x="4" y="14" width="112" height="6" fill="rgba(255,255,255,0.2)"/>
      <rect x="4" y="30" width="112" height="6" fill="${l.stripe}"/>
      <rect x="4" y="36" width="112" height="2.6" fill="${l.stripe2}"/>
      ${windows}
      <rect x="33" y="16.5" width="9" height="22" rx="2" fill="${l.door}" stroke="rgba(8,16,30,0.45)" stroke-width="1"/>
      <rect x="71" y="16.5" width="9" height="22" rx="2" fill="${l.door}" stroke="rgba(8,16,30,0.45)" stroke-width="1"/>
      <rect x="36" y="20" width="3" height="8" rx="1" fill="#162640"/>
      <rect x="74" y="20" width="3" height="8" rx="1" fill="#162640"/>
    </g>
    <path d="M96 14 C106 14 113 17 116 24 L116 41 L96 41 Z" fill="${l.body}" stroke="rgba(5,12,24,0.5)"/>
    <path d="M101 19 L111 21.5 L113 30 L101 30 Z" fill="#0b1930"/>
    <rect x="110" y="32.5" width="5" height="3" rx="1.5" fill="#ffe8b0"/>
    <circle cx="24" cy="41.5" r="4.2" fill="#101a2a"/><circle cx="24" cy="41.5" r="1.7" fill="#5a6a82"/>
    <circle cx="48" cy="41.5" r="4.2" fill="#101a2a"/><circle cx="48" cy="41.5" r="1.7" fill="#5a6a82"/>
    <circle cx="74" cy="41.5" r="4.2" fill="#101a2a"/><circle cx="74" cy="41.5" r="1.7" fill="#5a6a82"/>
    <circle cx="100" cy="41.5" r="4.2" fill="#101a2a"/><circle cx="100" cy="41.5" r="1.7" fill="#5a6a82"/>
  </svg>`;
}

function renderTrainCards() {
  const grid = $('#trainGrid');
  grid.innerHTML = TRAINS.map(t => `
    <button type="button" class="train-card${t.id === menu.trainId ? ' selected' : ''}" data-train="${t.id}"
      role="radio" aria-checked="${t.id === menu.trainId}" aria-label="${t.name}">
      <span class="train-thumb">${miniTrainSVG(t)}</span>
      <span class="train-info">
        <b>${t.name}</b>
        <small>${t.cardNote}</small>
        <span class="train-specs">${t.maxSpeed} км/ч · ${t.accel.toFixed(2)} м/с² · ${t.capacity} чел.</span>
      </span>
    </button>`).join('');
}

function updateTrainSelection() {
  $$('.train-card').forEach(card => {
    const on = card.dataset.train === menu.trainId;
    card.classList.toggle('selected', on);
    card.setAttribute('aria-checked', String(on));
  });
}

function updateMenuView() {
  const cfg = currentTrain();
  $('#previewRole').textContent = cfg.role;
  $('#previewName').textContent = cfg.name;
  $('#previewNote').textContent = `${cfg.cardNote} · ${cfg.cars} вагонов`;
  $('#previewDesc').textContent = cfg.desc;
  const stats = [
    { label: 'Скорость', val: `${cfg.maxSpeed} км/ч`, pct: cfg.maxSpeed / 160 },
    { label: 'Разгон', val: `${cfg.accel.toFixed(2)} м/с²`, pct: cfg.accel / 1.1 },
    { label: 'Торможение', val: `${cfg.brake.toFixed(2)} м/с²`, pct: cfg.brake / 1.3 },
    { label: 'Вместимость', val: `${cfg.capacity} чел.`, pct: cfg.capacity / 1300 }
  ];
  $('#previewStats').innerHTML = stats.map(s => `
    <div class="stat-row">
      <div class="stat-top"><span>${s.label}</span><b>${s.val}</b></div>
      <div class="stat-track"><div class="stat-fill" style="width:${Math.round(clamp(s.pct, 0.05, 1) * 100)}%"></div></div>
    </div>`).join('');

  const meta = GameEngine.buildShiftMeta(menu.dir, menu.len);
  $('#routeSummary').innerHTML = `
    <span class="rs-chip"><b>${meta.first.name}</b> <span class="rs-arrow">→</span> <b>${meta.last.name}</b></span>
    <span class="rs-chip">Остановок: <b>${meta.count}</b></span>
    <span class="rs-chip">По линии: <b>${meta.realKm.toFixed(1)} км</b></span>`;
  $('#startSub').textContent = `Поездка на ${cfg.name} · ${meta.count} ост.`;

  // сегментированные переключатели
  $$('#dirSeg button').forEach(b => {
    const on = Number(b.dataset.dir) === menu.dir;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  $$('#shiftSeg button').forEach(b => {
    const on = Number(b.dataset.len) === menu.len;
    b.classList.toggle('active', on);
    b.setAttribute('aria-pressed', String(on));
  });
  renderTrainCards();
  // перезапуск отрисовки превью не нужен — цикл читает currentTrain()
}

/* ---------- Превью-канвас ---------- */
function fitCanvas(canvas, wrap) {
  if (!canvas || !wrap) return null;
  const w = Math.round(wrap.clientWidth), h = Math.round(wrap.clientHeight);
  if (!w || !h) return null;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (canvas.width !== pw || canvas.height !== ph) { canvas.width = pw; canvas.height = ph; }
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w, h };
}

function previewLoop(now) {
  ui.previewRaf = 0;
  if (ui.screen !== 'menu') return;
  const canvas = $('#previewCanvas');
  const wrap = canvas ? canvas.parentElement : null;
  const fit = fitCanvas(canvas, wrap);
  if (fit) {
    const t = (now - ui.previewStart) / 1000;
    TrainArt.drawPreview(fit.ctx, fit.w, fit.h, currentTrain(), t);
  }
  ui.previewRaf = requestAnimationFrame(previewLoop);
}
function startPreviewLoop() {
  if (ui.previewRaf) return;
  ui.previewStart = performance.now();
  ui.previewRaf = requestAnimationFrame(previewLoop);
}
function stopPreviewLoop() {
  if (ui.previewRaf) cancelAnimationFrame(ui.previewRaf);
  ui.previewRaf = 0;
}

/* ---------- Привязка меню ---------- */
function initMenu() {
  renderTrainCards();
  updateMenuView();
  applySoundUI();

  $('#trainGrid').addEventListener('click', e => {
    const card = e.target.closest('.train-card');
    if (!card) return;
    if (menu.trainId === card.dataset.train) return;
    menu.trainId = card.dataset.train;
    GameAudio.ensure();
    GameAudio.click();
    updateTrainSelection();
    updateMenuView();
  });
  $('#dirSeg').addEventListener('click', e => {
    const btn = e.target.closest('button[data-dir]');
    if (!btn) return;
    menu.dir = Number(btn.dataset.dir);
    updateMenuView();
  });
  $('#shiftSeg').addEventListener('click', e => {
    const btn = e.target.closest('button[data-len]');
    if (!btn) return;
    menu.len = Number(btn.dataset.len);
    updateMenuView();
  });
  $('#startBtn').addEventListener('click', () => startGame({ ...menu }));
  $('#howBtn').addEventListener('click', () => openHelp('menu'));
  $('#menuHelpBtn').addEventListener('click', () => openHelp('menu'));
  $('#menuSoundBtn').addEventListener('click', toggleSound);
  $('#soundBtn').addEventListener('click', toggleSound);
  startPreviewLoop();
}

/* ============================================================
   Игровой экран: запуск рейса, ввод, HUD, отрисовка
   ============================================================ */
function syncHold() {
  const th = ui.holdSources.throttle.size > 0;
  const br = ui.holdSources.brake.size > 0;
  ui.hold.throttle = th;
  ui.hold.brake = br;
  const tb = $('#throttleBtn'), bb = $('#brakeBtn');
  if (tb) tb.classList.toggle('active', th);
  if (bb) bb.classList.toggle('active', br);
  if (session) {
    session.setThrottle(th);
    session.setBrake(br);
  }
}
function clearHolds() {
  ui.holdSources.throttle.clear();
  ui.holdSources.brake.clear();
  syncHold();
}
function addHold(action, src) {
  if (ui.screen !== 'game' || ui.paused || ui.finished || ui.modal) return;
  ui.holdSources[action].add(src);
  syncHold();
}
function removeHold(action, src) {
  if (ui.holdSources[action].delete(src)) syncHold();
}
function releasePointerHold(action, pointerId) {
  if (ui.holdSources[action].delete('ptr:' + pointerId)) syncHold();
}

function bindHoldButton(el, action) {
  if (!el) return;
  el.addEventListener('pointerdown', e => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (ui.screen !== 'game' || ui.paused || ui.finished || ui.modal) return;
    e.preventDefault();
    const id = e.pointerId;
    try { el.setPointerCapture(id); } catch (err) { /* ignore */ }
    ui.holdSources[action].add('ptr:' + id);
    syncHold();
    GameAudio.ensure();
  });
  const up = e => releasePointerHold(action, e.pointerId);
  el.addEventListener('pointerup', up);
  el.addEventListener('pointercancel', up);
  el.addEventListener('lostpointercapture', up);
  el.addEventListener('contextmenu', e => e.preventDefault());
  el.addEventListener('dragstart', e => e.preventDefault());
}

function onDoorAction() {
  if (!session || ui.paused || ui.finished || ui.modal) return;
  GameAudio.ensure();
  session.requestDoors();
  updateGameDom();
}
function onReverser() {
  if (!session || ui.paused || ui.finished || ui.modal) return;
  GameAudio.ensure();
  session.toggleReverser();
  updateGameDom();
}
function onHorn() {
  if (!session || ui.paused || ui.finished || ui.modal) return;
  GameAudio.ensure();
  GameAudio.horn();
}

function pauseGame() {
  if (ui.screen !== 'game' || !session || ui.paused || ui.finished) return;
  if (session.state.finished) return;
  ui.paused = true;
  clearHolds();
  openPauseModal();
}
function resumeGame() {
  if (ui.screen !== 'game' || !session) { closeModal(); return; }
  if (ui.finished || session.state.finished) return;
  closeModal();
  ui.paused = false;
  ui.lastTs = performance.now();
}
function restartGame() {
  if (!ui.active) { returnToMenu(); return; }
  startGame({ ...ui.active });
}
function returnToMenu() {
  clearHolds();
  if (ui.gameRaf) { cancelAnimationFrame(ui.gameRaf); ui.gameRaf = 0; }
  closeModal();
  ui.modal = null; ui.helpFrom = null; ui.paused = false; ui.finished = false;
  ui.screen = 'menu';
  session = null;
  const pp = $('#stopPopup'); if (pp) pp.classList.remove('show');
  const sm = $('#stageMsg'); if (sm) sm.classList.remove('show');
  if (toastsEl) toastsEl.innerHTML = '';
  $('#gameScreen').hidden = true;
  $('#menuScreen').hidden = false;
  GameAudio.update({ active: false });
  startPreviewLoop();
  window.scrollTo(0, 0);
}

function startGame(settings) {
  const cfg = TRAINS.find(t => t.id === settings.trainId) || TRAINS[1];
  const len = clamp(Number(settings.len) || 5, 2, BASE_STATIONS.length);
  const dir = settings.dir >= 0 ? 1 : -1;
  GameAudio.ensure();
  stopPreviewLoop();
  closeModal();
  ui.active = { trainId: cfg.id, dir, len };
  ui.screen = 'game';
  ui.paused = false; ui.finished = false; ui.modal = null; ui.helpFrom = null;
  ui.routeSig = ''; ui.lastHud = {};
  clearHolds();
  toastsEl.innerHTML = '';
  lastToast = { text: '', at: 0 };
  $('#stopPopup').classList.remove('show');
  $('#stageMsg').classList.remove('show');
  $('#menuScreen').hidden = true;
  $('#gameScreen').hidden = false;

  session = new GameEngine.Session({ train: cfg, dir, len, emit: handleEngineEvent });
  $('#gameRouteLabel').textContent = `${session.meta.first.name} → ${session.meta.last.name}`;
  $('#tripTrain').textContent = cfg.name;
  buildRouteList();
  updateGameDom();
  ui.lastTs = performance.now();
  if (!ui.gameRaf) ui.gameRaf = requestAnimationFrame(gameLoop);
}

function handleEngineEvent(type, data) {
  switch (type) {
    case 'toast':
      showToast(data.text, data.kind || 'info');
      break;
    case 'sound':
      if (data.name === 'doorOpen') GameAudio.doorChime(true);
      else if (data.name === 'doorClose') GameAudio.doorChime(false);
      else if (data.name === 'warn') GameAudio.warn();
      else if (data.name === 'click') GameAudio.click();
      break;
    case 'stopRated':
      showStopPopup(data);
      if (data.total >= 160) GameAudio.success(); else GameAudio.warn();
      break;
    case 'boardingDone':
      if (data.isLast) showToast(`Конечная станция «${data.stationName}»: закройте двери, чтобы завершить рейс`, 'good');
      else if (data.left > 0) showToast(`Состав заполнен: ${data.left} пасс. остались на платформе`, 'warn');
      break;
    case 'departure':
      showToast(`Отправление · следующая остановка «${data.nextName}»`, 'info');
      GameAudio.click();
      break;
    case 'overspeed':
      if (data.first) showToast(`Превышение скорости! Ограничение ${data.limit} км/ч`, 'warn');
      GameAudio.overspeed();
      break;
    case 'interlock':
    case 'interlockSilent': {
      const btn = $('#throttleBtn');
      if (btn) {
        btn.classList.remove('shake');
        void btn.offsetWidth;
        btn.classList.add('shake');
        setTimeout(() => btn.classList.remove('shake'), 360);
      }
      break;
    }
    case 'finish':
      showResults(data);
      break;
    default:
      break;
  }
}

function showResults(summary) {
  ui.finished = true;
  ui.paused = true;
  clearHolds();
  if (toastsEl) toastsEl.innerHTML = '';
  const popup = $('#stopPopup'); if (popup) popup.classList.remove('show');
  const pctClamped = clamp(summary.percent, 0, 100);
  openModal('results', `
    <div class="modal-kicker">Рейс завершён</div>
    <div class="result-top">
      <div class="result-ring" style="--pct:${pctClamped}%"><b>${summary.percent}%</b><span>итог</span></div>
      <div class="result-headline">
        <div class="rank">${summary.rank}</div>
        <h2 id="modalTitle">${summary.first} → ${summary.last}</h2>
        <p>${summary.trainName} · ${summary.stopsCount} остановок · ${fmtTime(summary.time)} в пути</p>
      </div>
    </div>
    <div class="result-table">
      <div class="result-row"><span>Точность остановок · ср. ошибка ${summary.avgError.toFixed(1)} м</span><strong>${summary.accPoints} / ${summary.maxAcc}</strong></div>
      <div class="result-row"><span>График движения</span><strong>${summary.punPoints} / ${summary.maxPun}</strong></div>
      <div class="result-row"><span>Перевезено пассажиров</span><strong>${summary.boarded} чел. · +${summary.boarded}</strong></div>
      <div class="result-row"><span>Безопасность · нарушений скорости: ${summary.overspeedEvents}</span><strong>${summary.safety}% · +${summary.safetyBonus}</strong></div>
      <div class="result-row total"><span>Итого очков</span><strong>${summary.total} / ${summary.maxTotal}</strong></div>
    </div>
    <div class="modal-actions">
      <button class="btn-primary" type="button" data-action="again">Ещё рейс</button>
      <button class="btn-secondary" type="button" data-action="menu">В главное меню</button>
    </div>`, { hideClose: true });
}

function buildRouteList() {
  const list = $('#routeList');
  if (!list || !session) return;
  const total = session.stops.length;
  list.innerHTML = session.stops.map((st, k) => {
    const sub = k === 0
      ? 'Старт смены'
      : k === total - 1
        ? `Конечная · ${(st.segM / 1000).toFixed(1)} км`
        : `${(st.segM / 1000).toFixed(1)} км · лимит ${st.limit} км/ч`;
    return `<div class="route-item" data-k="${k}"><span class="route-dot">${k + 1}</span><div class="route-txt"><b>${st.name}</b><small>${sub}</small></div></div>`;
  }).join('');
  list.scrollTop = 0;
}

function updateRouteList() {
  if (!session) return;
  const s = session.state;
  const sig = `${s.idx}|${s.finished ? 1 : 0}|${s.stopScored ? 1 : 0}|${s.boardingDone ? 1 : 0}|${s.doorState}`;
  if (sig !== ui.routeSig) {
    ui.routeSig = sig;
    const list = $('#routeList');
    const items = $$('#routeList .route-item');
    items.forEach((el, k) => {
      const done = s.finished ? true : k < s.idx || (k === s.idx && s.stopScored && s.boardingDone && s.doorState === 'closed');
      const cur = !s.finished && k === s.idx && !done;
      el.classList.toggle('done', done);
      el.classList.toggle('current', cur);
      const dot = el.querySelector('.route-dot');
      const mark = done ? '✓' : cur ? '●' : String(k + 1);
      if (dot.textContent !== mark) dot.textContent = mark;
    });
    const total = session.stops.length;
    setText($('#routeProgressText'), `${Math.min(s.idx + 1, total)} / ${total}${s.finished ? ' · готово' : ''}`);
    const curEl = list ? list.querySelector('.route-item.current') : null;
    if (curEl && list) {
      const lr = list.getBoundingClientRect(), er = curEl.getBoundingClientRect();
      if (er.top < lr.top + 4 || er.bottom > lr.bottom - 4) {
        list.scrollTop += (er.top - lr.top) - list.clientHeight / 2 + er.height / 2;
      }
    }
  }
}

function openRouteSheet() {
  if (!session || ui.paused || ui.finished || ui.modal) return;
  ui.paused = true;
  clearHolds();
  const s = session.state;
  const total = session.stops.length;
  const items = session.stops.map((st, k) => {
    const done = k < s.idx || (k === s.idx && s.stopScored && s.boardingDone && s.doorState === 'closed');
    const cur = k === s.idx && !done;
    const sub = k === 0 ? 'Старт смены' : `${(st.segM / 1000).toFixed(1)} км · лимит ${st.limit} км/ч`;
    return `<div class="route-item ${done ? 'done' : ''} ${cur ? 'current' : ''}"><span class="route-dot">${done ? '✓' : cur ? '●' : k + 1}</span><div class="route-txt"><b>${st.name}</b><small>${sub}</small></div></div>`;
  }).join('');
  openModal('route', `
    <div class="modal-kicker">Смена машиниста</div>
    <h2 id="modalTitle">${session.meta.first.name} → ${session.meta.last.name}</h2>
    <p>Остановок: ${total} · по линии ${session.meta.realKm.toFixed(1)} км · сейчас ${Math.min(s.idx + 1, total)} из ${total}</p>
    <div class="modal-route-list">${items}</div>
    <div class="modal-actions"><button class="btn-primary" type="button" data-action="route-close">Продолжить рейс</button></div>`);
}
function closeRouteSheet() {
  closeModal();
  ui.paused = false;
  ui.lastTs = performance.now();
}

function gameLoop(now) {
  if (ui.screen !== 'game') { ui.gameRaf = 0; return; }
  ui.gameRaf = requestAnimationFrame(gameLoop);
  let dt = (now - ui.lastTs) / 1000;
  ui.lastTs = now;
  if (!isFinite(dt) || dt < 0) dt = 0;
  if (dt > 0.25) dt = 0.25;

  if (session && !ui.paused && !ui.modal && !ui.finished) {
    session.setThrottle(ui.hold.throttle);
    session.setBrake(ui.hold.brake);
    /* Подшаги по 50 мс: при низком FPS симуляция сохраняет реальный темп */
    let remaining = dt;
    while (remaining > 0.0001 && !ui.paused && !ui.finished) {
      const stepDt = Math.min(0.05, remaining);
      session.update(stepDt);
      remaining -= stepDt;
    }
  }

  const fit = fitCanvas($('#scene'), $('#stage'));
  if (fit && session) {
    const s = session.state, cfg = session.train;
    const stop = session.currentStop;
    TrainArt.drawScene(fit.ctx, fit.w, fit.h, {
      trainCfg: cfg,
      frontX: s.frontX,
      doorsOpen: s.doors,
      occupancy: s.onboard / cfg.capacity,
      time: now / 1000,
      stations: session.stops,
      targetIndex: s.idx,
      stopTol: GAME_RULES.STOP_TOL,
      waiting: stop ? stop.waiting : 0,
      boarding: {
        active: s.boarding.active,
        p: s.boarding.p,
        alight: s.boarding.alight
      }
    });
  }
  if (session) updateGameDom();
  updateAudio();
}

function updateAudio() {
  const playing = ui.screen === 'game' && session && !ui.paused && !ui.modal && !ui.finished && !session.state.finished;
  GameAudio.update({
    active: !!playing,
    speed: session ? Math.abs(session.state.v) : 0,
    throttle: session && session._throttleActive ? 1 : 0,
    brake: session && session._brakeActive ? 1 : 0
  });
}

function updateGameDom() {
  if (!session) return;
  const s = session.state;
  const cfg = session.train;
  const total = session.stops.length;
  const st = session.currentStop;
  const kmh = session.speedKmh();
  const limit = session.limitKmh();
  const dist = session.distanceToStop();
  const info = session.getNextInfo();
  const hint = session.getHint();
  const over = kmh > limit + GAME_RULES.SPEED_GRACE && s.doorState === 'closed' && s.reverser > 0;

  /* HUD */
  setText($('#hudTime'), fmtTime(s.time));
  setText($('#hudPax'), String(s.onboard));
  setText($('#hudScore'), String(session.score()));
  const delay = s.finished ? 0 : s.time - st.schedArr;
  let delayText, delayShort, delayCls;
  if (delay <= -20) { delayText = 'Впереди графика'; delayShort = 'Впереди'; delayCls = 'good'; }
  else if (delay <= 15) { delayText = 'По расписанию'; delayShort = 'В графике'; delayCls = 'good'; }
  else if (delay <= 35) { delayText = `Отставание ${fmtDelay(delay)}`; delayShort = 'Отставание'; delayCls = 'warn'; }
  else { delayText = `Опоздание ${fmtDelay(delay)}`; delayShort = 'Опоздание'; delayCls = 'bad'; }
  setText($('#hudDelay'), delayShort);
  setText($('#delayChipText'), delayText);
  const hudDelayItem = $('#hudDelayItem');
  if (hudDelayItem) {
    hudDelayItem.classList.toggle('good', delayCls === 'good');
    hudDelayItem.classList.toggle('warn', delayCls === 'warn');
    hudDelayItem.classList.toggle('bad', delayCls === 'bad');
  }
  const delayChip = $('#delayChip');
  if (delayChip) {
    delayChip.classList.toggle('warn', delayCls === 'warn');
    delayChip.classList.toggle('bad', delayCls === 'bad');
  }
  setText($('#limitChipVal'), String(limit));
  setText($('#limitSignVal'), String(limit));

  /* Спидометр */
  setText($('#speedVal'), String(Math.round(kmh)));
  const ring = $('#speedRing');
  if (ring) {
    const frac = clamp(kmh / cfg.maxSpeed, 0, 1);
    ring.style.strokeDashoffset = (263.9 * (1 - frac)).toFixed(1);
  }
  const speedo = $('.speedo');
  if (speedo) {
    speedo.classList.toggle('warn', kmh > limit && !over);
    speedo.classList.toggle('bad', over);
  }

  /* Карточка остановки */
  let nextLabel = 'Следующая остановка';
  if (s.finished) nextLabel = 'Рейс завершён';
  else if (s.stopScored) nextLabel = 'Текущая остановка';
  else if (s.idx === 0) nextLabel = 'Станция отправления';
  setText($('#nextLabel'), nextLabel);
  setText($('#nextName'), st.name);
  let distText;
  if (s.finished) distText = 'Рейс завершён';
  else if (s.stopScored && s.boardingDone && s.doorState === 'closed') distText = session.isLastStation ? 'Рейс завершён' : 'Можно отправляться';
  else if (s.stopScored && s.doorState === 'open') distText = s.boarding.active ? 'Двери открыты' : (session.isLastStation ? 'Высадка завершена' : 'Посадка завершена');
  else if (Math.abs(dist) < 0.5) distText = '0 м до метки';
  else if (dist > 0) distText = `${Math.round(dist)} м до метки`;
  else distText = `переезд ${Math.round(-dist)} м`;
  setText($('#stopDistance'), distText);
  setText($('#stopStatus'), info.status);
  const nextCard = $('#nextCard');
  if (nextCard) nextCard.classList.toggle('arrived', (Math.abs(dist) <= GAME_RULES.STOP_TOL && Math.abs(s.v) <= 0.3) || s.stopScored);

  /* Подсказка и предупреждение о скорости */
  setText($('#hintText'), hint.text);
  const coachHint = $('#coachHint');
  if (coachHint) {
    coachHint.classList.toggle('good', hint.tone === 'good');
    coachHint.classList.toggle('warn', hint.tone === 'warn');
  }
  const stageMsg = $('#stageMsg');
  if (stageMsg) {
    stageMsg.classList.toggle('show', over && !ui.finished);
    if (over) setText(stageMsg, `ПРЕВЫШЕНИЕ СКОРОСТИ · ЛИМИТ ${limit} КМ/Ч`);
  }

  /* Двери */
  const doorBtn = $('#doorBtn');
  const doorLabelEl = $('#doorBtnLabel');
  let doorDisabled = false, doorLabel = 'Открыть двери', closeMode = false, attention = false;
  if (s.finished) { doorDisabled = true; doorLabel = 'Рейс завершён'; }
  else if (s.doorState === 'opening') { doorDisabled = true; doorLabel = 'Открытие…'; }
  else if (s.doorState === 'closing') { doorDisabled = true; doorLabel = 'Закрытие…'; }
  else if (s.doorState === 'open') {
    if (s.boarding.active) { doorDisabled = true; doorLabel = 'Идёт посадка…'; }
    else { doorLabel = 'Закрыть двери'; closeMode = true; attention = s.boardingDone; }
  } else {
    if (!(s.stopScored && s.boardingDone) && Math.abs(s.v) <= 0.12 && Math.abs(dist) <= GAME_RULES.STOP_TOL) attention = true;
  }
  setText(doorLabelEl, doorLabel);
  if (doorBtn) {
    doorBtn.disabled = doorDisabled;
    doorBtn.classList.toggle('close', closeMode);
    doorBtn.classList.toggle('attention', attention && !doorDisabled);
    doorBtn.classList.toggle('close-attention', attention && !doorDisabled && closeMode);
  }
  let stateText, countText;
  if (s.doorState === 'closed') {
    stateText = 'Двери закрыты';
    if (s.stopScored && s.boardingDone) countText = session.isLastStation ? 'Завершение рейса' : 'Готов к отправлению';
    else countText = `Ожидают: ${st.waiting}`;
  } else if (s.doorState === 'opening') {
    stateText = 'Открытие дверей';
    countText = `Ожидают: ${st.waiting}`;
  } else if (s.doorState === 'open') {
    stateText = 'Двери открыты';
    countText = `Вышло ${s.exchange.alight} · Вошло ${s.exchange.board}`;
  } else {
    stateText = 'Закрытие дверей';
    countText = `Вышло ${s.exchange.alight} · Вошло ${s.exchange.board}`;
  }
  setText($('#doorState'), stateText);
  setText($('#doorCount'), countText);
  const boardProgress = $('#boardProgress');
  const showBoard = s.doorState === 'open' && s.boarding.active;
  if (boardProgress) {
    boardProgress.hidden = !showBoard;
    if (showBoard) {
      const p = s.boarding.p;
      const fill = $('#boardFill');
      if (fill) fill.style.width = `${Math.round(p * 100)}%`;
      setText($('#boardLabel'), `${p < 0.38 ? 'Высадка' : 'Посадка'}… ${Math.round(p * 100)}%`);
    }
  }

  /* Реверс */
  setText($('#reverserLabel'), s.reverser > 0 ? 'Вперёд' : 'Назад');
  const revBtn = $('#reverserBtn');
  if (revBtn) revBtn.classList.toggle('reverse', s.reverser < 0);

  /* Показатели рейса */
  setText($('#tripBoarded'), `${s.totalBoarded} чел.`);
  setText($('#tripAccuracy'), s.accuracyCount > 0 ? `${(s.accuracySum / s.accuracyCount).toFixed(1)} м` : '—');
  setText($('#tripSafety'), `${Math.round(s.safety)}%`);
  setText($('#tripExchange'), s.exchangeCount > 0 ? `−${s.exchange.alight} / +${s.exchange.board}` : '—');

  updateRouteList();
}

/* ---------- Клавиатура и служебные события ---------- */
window.addEventListener('keydown', e => {
  const code = e.code;
  if (code === 'Escape') {
    if (ui.modal === 'pause') { e.preventDefault(); resumeGame(); }
    else if (ui.modal === 'help') { e.preventDefault(); closeHelp(); }
    else if (ui.modal === 'route') { e.preventDefault(); closeRouteSheet(); }
    else if (!ui.modal && ui.screen === 'game' && !ui.finished) { e.preventDefault(); pauseGame(); }
    return;
  }
  if (ui.screen === 'menu') {
    if ((code === 'Enter' || code === 'NumpadEnter') && !ui.modal) {
      const tag = e.target && e.target.tagName;
      if (tag !== 'BUTTON') { e.preventDefault(); startGame({ ...menu }); }
    }
    return;
  }
  if (ui.screen !== 'game') return;
  if (ui.modal) {
    if (ui.modal === 'pause' && code === 'KeyP') { e.preventDefault(); resumeGame(); }
    else if (ui.modal === 'results' && (code === 'Enter' || code === 'NumpadEnter')) { e.preventDefault(); restartGame(); }
    return;
  }
  if (ui.finished) return;
  const isThrottle = code === 'KeyW' || code === 'ArrowUp';
  const isBrake = code === 'KeyS' || code === 'ArrowDown';
  if (isThrottle) {
    e.preventDefault();
    if (!e.repeat) { addHold('throttle', 'key'); GameAudio.ensure(); }
    return;
  }
  if (isBrake) {
    e.preventDefault();
    if (!e.repeat) { addHold('brake', 'key'); GameAudio.ensure(); }
    return;
  }
  if (e.repeat) {
    if (code === 'Space' || code === 'KeyE' || code === 'KeyR' || code === 'KeyH' || code === 'KeyP') e.preventDefault();
    return;
  }
  if (code === 'Space' || code === 'KeyE') { e.preventDefault(); onDoorAction(); }
  else if (code === 'KeyR') { e.preventDefault(); onReverser(); }
  else if (code === 'KeyH') { e.preventDefault(); onHorn(); }
  else if (code === 'KeyP') { e.preventDefault(); pauseGame(); }
  else if (code === 'KeyM') { e.preventDefault(); toggleSound(); }
});

window.addEventListener('keyup', e => {
  const code = e.code;
  if (code === 'KeyW' || code === 'ArrowUp') {
    removeHold('throttle', 'key');
    if (ui.screen === 'game' && !ui.modal) e.preventDefault();
  } else if (code === 'KeyS' || code === 'ArrowDown') {
    removeHold('brake', 'key');
    if (ui.screen === 'game' && !ui.modal) e.preventDefault();
  }
});

window.addEventListener('blur', () => {
  if (ui.screen === 'game') clearHolds();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden && ui.screen === 'game' && !ui.paused && !ui.modal && !ui.finished) pauseGame();
});
window.addEventListener('contextmenu', e => {
  if (ui.screen === 'game' && e.target.closest && e.target.closest('.control-deck')) e.preventDefault();
});

/* ---------- Инициализация ---------- */
function bindGameControls() {
  $('#pauseBtn').addEventListener('click', pauseGame);
  $('#routeSheetBtn').addEventListener('click', openRouteSheet);
  $('#helpGameBtn').addEventListener('click', () => openHelp('game'));
  $('#doorBtn').addEventListener('click', onDoorAction);
  $('#reverserBtn').addEventListener('click', onReverser);
  $('#hornBtn').addEventListener('click', onHorn);
  bindHoldButton($('#throttleBtn'), 'throttle');
  bindHoldButton($('#brakeBtn'), 'brake');
}

function init() {
  initMenu();
  bindGameControls();
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
else init();
