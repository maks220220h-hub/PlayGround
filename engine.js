'use strict';

/* Игровая модель рейса: маршрут, физика, двери, посадка, расписание и очки. */
const GameEngine = (() => {
  const R = GAME_RULES;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  function segmentMeters(a, b) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const km = BASE_STATIONS[hi].km - BASE_STATIONS[lo].km;
    return Math.max(R.MIN_SEG, Math.round(km * R.SEG_SCALE));
  }
  function segmentLimit(a, b) {
    /* первые 6 перегонов от Крюково до Химок — скоростной участок 140 км/ч */
    return Math.max(a, b) <= 6 ? 140 : 120;
  }

  function buildShiftMeta(dir, len) {
    const n = BASE_STATIONS.length;
    const count = Math.min(len, n);
    const order = [];
    for (let i = 0; i < count; i++) order.push(dir >= 0 ? i : n - 1 - i);
    const first = BASE_STATIONS[order[0]];
    const last = BASE_STATIONS[order[order.length - 1]];
    const realKm = Math.abs(last.km - first.km);
    let gameM = 0;
    for (let i = 1; i < order.length; i++) gameM += segmentMeters(order[i - 1], order[i]);
    return { order, first, last, realKm, gameM, count };
  }

  function buildStops(train, dir, len) {
    const meta = buildShiftMeta(dir, len);
    const order = meta.order;
    const stops = [];
    let x = 0;
    let sched = 0;
    order.forEach((baseIndex, k) => {
      let segM = 0;
      let limit = 120;
      if (k === 0) {
        limit = order.length > 1 ? segmentLimit(order[0], order[1]) : 120;
      } else {
        const prev = order[k - 1];
        segM = segmentMeters(prev, baseIndex);
        x += segM;
        limit = segmentLimit(prev, baseIndex);
        sched += R.DWELL + R.SEG_BASE + segM / R.SEG_DIV;
      }
      const isLast = k === order.length - 1;
      let waiting = 0;
      if (!isLast) {
        const baseFrac = k === 0 ? 0.055 : 0.03;
        waiting = Math.round(train.capacity * (baseFrac + Math.random() * 0.045));
      }
      stops.push({
        index: k,
        baseIndex,
        name: BASE_STATIONS[baseIndex].name,
        realKm: BASE_STATIONS[baseIndex].km,
        x, segM, limit, schedArr: sched,
        waiting, origWaiting: waiting,
        serviced: false, departed: false, rated: null, arrivedAt: null
      });
    });
    return { meta, stops };
  }

  class Session {
    constructor({ train, dir, len, emit }) {
      this.train = train;
      this.emit = emit || (() => {});
      this.dir = dir;
      this.len = len;
      const built = buildStops(train, dir, len);
      this.meta = built.meta;
      this.stops = built.stops;
      this.reset();
    }

    reset() {
      const built = buildStops(this.train, this.dir, this.len);
      this.meta = built.meta;
      this.stops = built.stops;
      const s = this.state = {
        frontX: this.stops[0].x,
        v: 0,
        doors: 0,
        doorState: 'closed', // closed | opening | open | closing
        doorsOpen: 0,
        boarding: { active: false, p: 0, dur: 0, alight: 0, board: 0, left: 0, startOnboard: 0, done: true },
        exchange: { alight: 0, board: 0, left: 0, done: true },
        idx: 0,
        time: 0,
        onboard: 0,
        totalBoarded: 0,
        nextBoarded: 0,
        stopScored: false,
        boardingDone: true,
        arrived: false,
        reverser: 1,
        accPoints: 0,
        punPoints: 0,
        stopPoints: 0,
        safety: 100,
        overspeedActive: false,
        overspeedTimer: 0,
        overspeedEvents: 0,
        accuracySum: 0,
        accuracyCount: 0,
        finished: false,
        exchangeCount: 0,
        stationMsg: '',
        lastStop: null
      };
      this.input = { throttle: false, brake: false };
      this._cooldown = 0;
      this._lastBlockMsg = '';
      this._blockCooldown = 0;
    }

    get currentStop() { return this.stops[this.state.idx]; }
    get isLastStation() { return this.state.idx === this.stops.length - 1; }
    speedKmh() { return Math.abs(this.state.v) * 3.6; }
    limitKmh() { return this.currentStop ? this.currentStop.limit : 120; }
    distanceToStop() { return this.currentStop.x - this.state.frontX; }
    isOverspeed() {
      const s = this.state;
      return s.doorState === 'closed' && this.speedKmh() > this.limitKmh() + R.SPEED_GRACE;
    }
    score() {
      const s = this.state;
      return s.stopPoints + s.totalBoarded;
    }
    getSummary() {
      const s = this.state;
      const stopsCount = this.stops.length;
      const maxAcc = stopsCount * 200;
      const maxPun = stopsCount * 120;
      const maxStop = maxAcc + maxPun;
      const safetyBonus = Math.round(s.safety * 2);
      const total = s.stopPoints + s.totalBoarded + safetyBonus;
      const maxTotal = maxStop + s.totalBoarded + 200;
      const percent = maxTotal > 0 ? Math.round((total / maxTotal) * 100) : 0;
      let rank = 'Нужна практика';
      if (percent >= 90) rank = 'Машинист-эксперт';
      else if (percent >= 75) rank = 'Опытный машинист';
      else if (percent >= 55) rank = 'Стажёр депо';
      return {
        trainName: this.train.name,
        stopsCount,
        first: this.meta.first.name,
        last: this.meta.last.name,
        accPoints: s.accPoints, maxAcc,
        punPoints: s.punPoints, maxPun,
        stopPoints: s.stopPoints, maxStop,
        boarded: s.totalBoarded, safety: Math.round(s.safety), safetyBonus,
        overspeedEvents: s.overspeedEvents,
        avgError: s.accuracyCount ? s.accuracySum / s.accuracyCount : 0,
        time: s.time,
        total, maxTotal, percent, rank
      };
    }

    /* ---------- Управление ---------- */
    setThrottle(on) { this.input.throttle = !!on; }
    setBrake(on) { this.input.brake = !!on; }

    toggleReverser() {
      const s = this.state;
      if (s.finished) return;
      if (Math.abs(s.v) > 0.08) {
        this.emit('toast', { text: 'Реверс переключается только на стоянке', kind: 'warn' });
        return;
      }
      if (s.doorState !== 'closed') {
        this.emit('toast', { text: 'Сначала закройте двери', kind: 'warn' });
        return;
      }
      if (s.stopScored && s.boardingDone && s.reverser > 0) {
        this.emit('toast', { text: 'Станция обслужена — реверс заблокирован вперёд', kind: 'info' });
        return;
      }
      s.reverser = -s.reverser;
      this.emit('reverser', { reverser: s.reverser });
      this.emit('sound', { name: 'click' });
      this.emit('toast', {
        text: s.reverser > 0 ? 'Реверс: вперёд' : 'Реверс: назад — можно осадить состав к метке',
        kind: s.reverser > 0 ? 'info' : 'warn'
      });
    }

    requestDoors() {
      const s = this.state;
      if (s.finished) return;
      if (s.doorState === 'opening' || s.doorState === 'closing') return;
      if (s.doorState === 'closed') {
        if (Math.abs(s.v) > 0.12) {
          this.emit('toast', { text: 'Сначала полностью остановите поезд', kind: 'warn' });
          this.emit('sound', { name: 'warn' });
          return;
        }
        const dist = this.distanceToStop();
        if (Math.abs(dist) > R.STOP_TOL) {
          const msg = dist > 0
            ? `До метки «СТОП» ещё ${Math.round(dist)} м — подъедьте ближе`
            : `Переезд ${Math.round(-dist)} м — включите реверс и осадите состав к метке`;
          this.emit('toast', { text: msg, kind: 'warn' });
          this.emit('sound', { name: 'warn' });
          return;
        }
        /* Начало открытия дверей */
        s.doorState = 'opening';
        if (s.reverser !== 1) {
          s.reverser = 1;
          this.emit('reverser', { reverser: 1 });
        }
        this.emit('sound', { name: 'doorOpen' });
        if (!s.stopScored) {
          this.evaluateStop();
        }
        return;
      }
      if (s.doorState === 'open') {
        if (s.boarding.active) {
          this.emit('toast', { text: 'Идёт посадка — дождитесь её окончания', kind: 'info' });
          return;
        }
        s.doorState = 'closing';
        this.currentStop.waiting = 0;
        s.boardingDone = true;
        this.emit('sound', { name: 'doorClose' });
      }
    }

    /* ---------- Оценка остановки ---------- */
    evaluateStop() {
      const s = this.state;
      const st = this.currentStop;
      const err = Math.abs(this.distanceToStop());
      const accBand = R.ACCURACY_BANDS.find(b => err <= b.max + 1e-6) || R.ACCURACY_BANDS[R.ACCURACY_BANDS.length - 1];
      const delay = s.time - st.schedArr;
      const punBand = R.PUNCTUALITY_BANDS.find(b => delay <= b.max);
      s.accPoints += accBand.pts;
      s.punPoints += punBand.pts;
      s.stopPoints += accBand.pts + punBand.pts;
      s.accuracySum += err;
      s.accuracyCount += 1;
      s.stopScored = true;
      s.arrived = true;
      s.boardingDone = false;
      st.serviced = true;
      st.arrivedAt = s.time;
      const detail = {
        stationName: st.name,
        err, accLabel: accBand.label, accPts: accBand.pts,
        delay, punLabel: punBand.label, punPts: punBand.pts,
        total: accBand.pts + punBand.pts
      };
      st.rated = detail;
      s.lastStop = detail;
      s.boardingDone = false;
      this.emit('stopRated', detail);
    }

    /* ---------- Посадка и высадка ---------- */
    computeService() {
      const s = this.state;
      const st = this.currentStop;
      const cap = this.train.capacity;
      if (this.isLastStation) {
        return { alight: s.onboard, board: 0, left: 0 };
      }
      let alight = 0;
      if (s.onboard > 0) {
        alight = Math.max(1, Math.round(s.onboard * (0.16 + Math.random() * 0.2)));
        alight = Math.min(alight, s.onboard);
      }
      const freeAfterAlight = cap - (s.onboard - alight);
      const board = Math.max(0, Math.min(st.waiting, freeAfterAlight));
      const left = Math.max(0, st.waiting - board);
      return { alight, board, left };
    }

    startBoarding() {
      const s = this.state;
      const st = this.currentStop;
      if (s.boardingDone && s.stopScored && st.serviced && s.exchangeCount > 0) {
        /* Повторное открытие дверей на уже обслуженной станции */
        s.boarding = { active: false, p: 1, dur: 0, alight: 0, board: 0, left: 0, startOnboard: s.onboard, done: true };
        s.exchange = { ...s.exchange, done: true };
        return;
      }
      const svc = this.computeService();
      const total = svc.alight + svc.board;
      const dur = clamp(2.2 + 0.045 * total, 3.4, 9.5);
      s.boarding = {
        active: total > 0,
        p: 0, dur, alight: svc.alight, board: svc.board, left: svc.left,
        startOnboard: s.onboard, done: total === 0, origWaiting: st.waiting
      };
      s.exchange = { alight: svc.alight, board: svc.board, left: svc.left, done: total === 0 };
      if (total === 0) {
        this.finishBoarding();
      }
    }

    finishBoarding() {
      const s = this.state;
      const b = s.boarding;
      b.active = false;
      b.p = 1;
      b.done = true;
      s.onboard = clamp(b.startOnboard - b.alight + b.board, 0, this.train.capacity);
      s.totalBoarded += b.board;
      this.currentStop.waiting = b.left;
      s.exchange = { alight: b.alight, board: b.board, left: b.left, done: true };
      s.exchangeCount += 1;
      s.boardingDone = true;
      this.emit('boardingDone', { ...s.exchange, isLast: this.isLastStation, stationName: this.currentStop.name });
    }

    updateBoarding(dt) {
      const s = this.state;
      const b = s.boarding;
      if (!b.active) return;
      b.p = Math.min(1, b.p + dt / b.dur);
      const p = b.p;
      const aPh = 0.38;
      if (p < aPh) {
        s.onboard = Math.round(b.startOnboard - b.alight * (p / aPh));
        this.currentStop.waiting = b.origWaiting;
      } else {
        const q = (p - aPh) / (1 - aPh);
        s.onboard = Math.round(b.startOnboard - b.alight + b.board * q);
        this.currentStop.waiting = b.left + Math.round(b.board * (1 - q));
      }
      s.exchange = { alight: b.alight, board: b.board, left: b.left, done: false };
      if (p >= 1) this.finishBoarding();
    }

    updateDoors(dt) {
      const s = this.state;
      const doorSpeed = 1 / 1.15;
      if (s.doorState === 'opening') {
        s.doors = Math.min(1, s.doors + dt * doorSpeed);
        if (s.doors >= 1) {
          s.doors = 1;
          s.doorState = 'open';
          this.startBoarding();
        }
      } else if (s.doorState === 'open') {
        this.updateBoarding(dt);
      } else if (s.doorState === 'closing') {
        s.doors = Math.max(0, s.doors - dt * doorSpeed);
        if (s.doors <= 0) {
          s.doors = 0;
          s.doorState = 'closed';
          if (s.boardingDone) {
            if (this.isLastStation && s.stopScored) {
              s.finished = true;
              this.input.throttle = false;
              this.input.brake = false;
              this.emit('finish', this.getSummary());
            } else if (s.stopScored) {
              this.emit('doorsClosed');
            }
          }
        }
      }
      s.doorsOpen = s.doors;
    }

    /* ---------- Основной шаг симуляции ---------- */
    update(dt) {
      const s = this.state;
      if (s.finished) { s.v = 0; return; }
      dt = clamp(dt, 0, 0.05);
      s.time += dt;
      if (this._cooldown > 0) this._cooldown -= dt;
      if (this._blockCooldown > 0) this._blockCooldown -= dt;

      this.updateDoors(dt);
      if (s.finished) return;

      const doorsClosed = s.doorState === 'closed' && s.doors <= 0.001;
      const throttleHeld = this.input.throttle;
      const brakeHeld = this.input.brake;
      const maxV = this.train.maxSpeed / 3.6;
      let throttleActive = false;

      /* Проверка блокировок тяги */
      if (throttleHeld && !brakeHeld) {
        if (!doorsClosed) {
          this._block('Двери открыты — движение запрещено (блокировка)', 'interlock');
        } else if (s.idx === 0 && !s.stopScored) {
          this._block('Сначала откройте двери и посадите пассажиров', 'interlock');
        } else {
          throttleActive = true;
        }
      }

      /* Отправление со станции */
      if (throttleActive && doorsClosed && s.stopScored && s.boardingDone && !this.isLastStation && s.reverser === 1 && s.v >= -0.02) {
        const st = this.currentStop;
        if (!st.departed) {
          st.departed = true;
          const fromName = st.name;
          s.idx += 1;
          s.stopScored = false;
          s.boardingDone = true;
          s.arrived = false;
          s.boarding = { active: false, p: 0, dur: 0, alight: 0, board: 0, left: 0, startOnboard: s.onboard, done: true };
          const next = this.currentStop;
          this.emit('departure', { fromName, nextName: next.name, nextIndex: next.index, limit: next.limit });
        }
      }

      /* Физика */
      if (brakeHeld) {
        const dec = this.train.brake;
        if (s.v > 0) s.v = Math.max(0, s.v - dec * dt);
        else if (s.v < 0) s.v = Math.min(0, s.v + dec * dt);
      } else if (throttleActive) {
        if (s.reverser > 0) {
          s.v = Math.min(maxV, s.v + this.train.accel * dt);
        } else {
          s.v = Math.max(-6, s.v - this.train.accel * dt);
        }
      } else {
        const drag = 0.025 + 0.00022 * s.v * s.v;
        if (s.v > 0) s.v = Math.max(0, s.v - drag * dt);
        else if (s.v < 0) s.v = Math.min(0, s.v + drag * dt);
      }
      if (Math.abs(s.v) < 0.004 && !throttleActive) s.v = 0;

      s.frontX += s.v * dt;

      /* Контроль скорости */
      const kmh = Math.abs(s.v) * 3.6;
      const limit = this.limitKmh();
      if (doorsClosed && s.reverser > 0 && kmh > limit + R.SPEED_GRACE) {
        if (!s.overspeedActive) {
          s.overspeedActive = true;
          s.overspeedTimer = 0;
          s.safety = Math.max(0, s.safety - R.OVERSPEED_PENALTY);
          s.overspeedEvents += 1;
          this.emit('overspeed', { kmh, limit, first: true });
        } else {
          s.overspeedTimer += dt;
          if (s.overspeedTimer >= 4) {
            s.overspeedTimer = 0;
            s.safety = Math.max(0, s.safety - R.OVERSPEED_PENALTY);
            s.overspeedEvents += 1;
            this.emit('overspeed', { kmh, limit, first: false });
          }
        }
      } else if (kmh <= limit + 1) {
        s.overspeedActive = false;
        s.overspeedTimer = 0;
      }
      this._throttleActive = throttleActive;
      this._brakeActive = brakeHeld;
    }

    _block(msg, type) {
      if (this._blockCooldown > 0) {
        if (type === 'interlock') this.emit('interlockSilent', { msg });
        return;
      }
      this._blockCooldown = 1.4;
      this.emit('toast', { text: msg, kind: 'warn' });
      if (type === 'interlock') this.emit('interlock', { msg });
      this.emit('sound', { name: 'warn' });
    }

    /* ---------- Подсказка помощника ---------- */
    getHint() {
      const s = this.state;
      const st = this.currentStop;
      if (s.finished) return { text: 'Рейс завершён', tone: 'good' };
      const kmh = this.speedKmh();
      const limit = this.limitKmh();
      const dist = this.distanceToStop();
      const inZone = Math.abs(dist) <= R.STOP_TOL;
      if (s.doorState === 'opening') return { text: 'Открытие дверей…', tone: 'info' };
      if (s.doorState === 'closing') {
        return { text: this.isLastStation ? 'Закрытие дверей · завершаем рейс…' : 'Закрытие дверей…', tone: 'info' };
      }
      if (s.doorState === 'open') {
        if (s.boarding.active) {
          return { text: s.boarding.p < 0.38 ? 'Идёт высадка пассажиров…' : 'Идёт посадка пассажиров…', tone: 'info' };
        }
        if (this.isLastStation) return { text: 'Конечная станция: закройте двери, чтобы завершить рейс', tone: 'good' };
        return { text: 'Посадка завершена — закройте двери', tone: 'good' };
      }
      /* Двери закрыты */
      if (s.stopScored && s.boardingDone) {
        return { text: 'Двери закрыты — можно отправляться', tone: 'good' };
      }
      if (kmh > limit + R.SPEED_GRACE) {
        return { text: `Превышение скорости! Сбросьте до ${limit} км/ч`, tone: 'warn' };
      }
      if (Math.abs(s.v) > 0.3) {
        if (dist > R.STOP_TOL) {
          const zone = dist < 160;
          return {
            text: zone
              ? `Тормозите: до знака «СТОП» ${Math.round(dist)} м`
              : `Следующая остановка — ${st.name}, до метки ${Math.round(dist)} м`,
            tone: 'info'
          };
        }
        if (dist < -R.STOP_TOL) {
          return { text: `Метка «${st.name}» позади на ${Math.round(-dist)} м — остановитесь и включите реверс`, tone: 'warn' };
        }
        return { text: 'Вы в зоне остановки — плавно остановитесь у знака «СТОП»', tone: 'info' };
      }
      /* Стоим, двери закрыты */
      if (inZone) {
        if (s.idx === 0 && !s.stopScored) return { text: 'Откройте двери для посадки пассажиров', tone: 'good' };
        return { text: 'Вы у метки — откройте двери', tone: 'good' };
      }
      if (dist > 0) return { text: `До метки ${Math.round(dist)} м — подъедьте ближе`, tone: 'info' };
      return { text: `Переезд ${Math.round(-dist)} м — включите реверс (R) и осадите состав назад`, tone: 'warn' };
    }

    /* Короткий статус для карточки следующей остановки */
    getNextInfo() {
      const s = this.state;
      const st = this.currentStop;
      const dist = this.distanceToStop();
      let status = 'Подъезжаете';
      if (s.finished) status = 'Рейс завершён';
      else if (s.doorState === 'opening') status = 'Открытие дверей';
      else if (s.doorState === 'open') status = s.boarding.active ? 'Идёт посадка' : 'Стоянка';
      else if (s.doorState === 'closing') status = 'Закрытие дверей';
      else if (s.stopScored && s.boardingDone) status = 'Готов к отправлению';
      else if (Math.abs(s.v) <= 0.3) {
        if (Math.abs(dist) <= R.STOP_TOL) status = 'У метки — откройте двери';
        else if (dist > 0) status = 'Остановлен до метки';
        else status = 'Переезд — нужен реверс';
      } else if (Math.abs(dist) <= R.STOP_TOL) status = 'В зоне остановки';
      else if (dist < 0) status = 'Метка позади';
      return { dist, status, isLast: this.isLastStation, index: st.index, name: st.name, limit: st.limit };
    }
  }

  return { Session, buildShiftMeta, segmentMeters, segmentLimit };
})();
