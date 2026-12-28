'use strict';

/* МЦД-3 «Зеленоград — Крюково — Раменское».
   Порядок станций и километраж рассчитаны по координатам станций линии. */
const BASE_STATIONS = [
  { name: 'Зеленоград-Крюково', km: 0.00 },
  { name: 'Фирсановская', km: 5.28 },
  { name: 'Сходня', km: 8.47 },
  { name: 'Подрезково', km: 10.90 },
  { name: 'Новоподрезково', km: 12.09 },
  { name: 'Молжаниново', km: 14.36 },
  { name: 'Химки', km: 19.83 },
  { name: 'Левобережная', km: 21.24 },
  { name: 'Ховрино', km: 22.64 },
  { name: 'Грачёвская', km: 24.42 },
  { name: 'Моссельмаш', km: 25.76 },
  { name: 'Лихоборы', km: 27.88 },
  { name: 'Петровско-Разумовская', km: 29.40 },
  { name: 'Останкино', km: 32.73 },
  { name: 'Митьково', km: 38.25 },
  { name: 'Электрозаводская', km: 40.41 },
  { name: 'Сортировочная', km: 42.59 },
  { name: 'Авиамоторная', km: 44.06 },
  { name: 'Андроновка', km: 45.43 },
  { name: 'Перово', km: 47.22 },
  { name: 'Плющево', km: 48.02 },
  { name: 'Вешняки', km: 49.83 },
  { name: 'Выхино', km: 51.12 },
  { name: 'Косино', km: 53.37 },
  { name: 'Ухтомская', km: 54.69 },
  { name: 'Люберцы I', km: 57.47 },
  { name: 'Панки', km: 59.61 },
  { name: 'Томилино', km: 62.16 },
  { name: 'Красково', km: 64.00 },
  { name: 'Малаховка', km: 65.69 },
  { name: 'Удельная', km: 68.21 },
  { name: 'Быково', km: 70.11 },
  { name: 'Ильинская', km: 72.30 },
  { name: 'Отдых', km: 75.14 },
  { name: 'Кратово', km: 76.94 },
  { name: 'Есенинская', km: 78.81 },
  { name: 'Фабричная', km: 80.56 },
  { name: 'Раменское', km: 82.05 },
  { name: 'Ипподром', km: 83.00 }
];

/* Подвижной состав МЦД-3. Характеристики — приближённые эксплуатационные значения. */
const TRAINS = [
  {
    id: 'ep2d',
    name: 'ЭП2Д',
    cardNote: 'ДМЗ · постоянный ток',
    role: 'Городской электропоезд',
    desc: 'Современный электропоезд постоянного тока. Плавный разгон, надёжные тормоза и вместительные тамбуры — универсальный выбор для линии D3.',
    cars: 6, capacity: 1050, maxSpeed: 120, accel: 0.78, brake: 1.08,
    nose: 'classic', windowBand: false, emblem: 'ЭП2Д',
    livery: {
      body: '#f1f5fb', shade: '#c7d4e6', roof: '#8493ab', stripe: '#1e55a5',
      stripe2: '#d93a32', accent: '#e95b0c', door: '#e8eef8', noseStripe: '#d93a32'
    }
  },
  {
    id: 'ivolga3',
    name: 'Иволга 3.0',
    cardNote: 'ЭГЭ2Тв · ТВЗ',
    role: 'Цифровой электропоезд',
    desc: 'Флагман МЦД: уверенный разгон, максимальная скорость 160 км/ч и отличный запас по графику. Лучший выбор для дальних участков линии.',
    cars: 7, capacity: 1250, maxSpeed: 160, accel: 0.96, brake: 1.18,
    nose: 'sleek', windowBand: true, emblem: 'Иволга 3.0',
    livery: {
      body: '#edf1f5', shade: '#b7c1ce', roof: '#2b3441', stripe: '#27313f',
      stripe2: '#e95b0c', accent: '#e95b0c', door: '#e2e8ee', noseStripe: '#e95b0c'
    }
  },
  {
    id: 'ivolga4',
    name: 'Иволга 4.0',
    cardNote: 'ЭГЭ2Тв · 4 вагона',
    role: 'Городской экспресс',
    desc: 'Компактная четырёхвагонная версия «Иволги». Самое уверенное ускорение и торможение среди всех поездов линии — идеальна для частых остановок.',
    cars: 4, capacity: 720, maxSpeed: 160, accel: 1.04, brake: 1.24,
    nose: 'aero', windowBand: true, emblem: 'Иволга 4.0',
    livery: {
      body: '#e8ecf1', shade: '#aab4c2', roof: '#343d4a', stripe: '#e95b0c',
      stripe2: '#202a36', accent: '#ff6a1a', door: '#dce2e9', noseStripe: '#e95b0c'
    }
  },
  {
    id: 'lastochka',
    name: 'ЭС2Г «Ласточка»',
    cardNote: 'Уральские локомотивы',
    role: 'Скоростной электропоезд',
    desc: 'Асинхронный электропоезд с обтекаемым кузовом. Быстро разгоняется, отлично держит 160 км/ч и славится плавным торможением.',
    cars: 5, capacity: 680, maxSpeed: 160, accel: 0.9, brake: 1.2,
    nose: 'rounded', windowBand: true, emblem: 'Ласточка',
    livery: {
      body: '#d6dce4', shade: '#a4aebb', roof: '#5b6471', stripe: '#e1252f',
      stripe2: '#8b95a4', accent: '#e1252f', door: '#c6cfda', noseStripe: '#e1252f'
    }
  },
  {
    id: 'et2m',
    name: 'ЭТ2М',
    cardNote: 'Торжокский завод',
    role: 'Ветеран линии',
    desc: 'Проверенная временем машина постоянного тока. Скромная динамика требует раннего торможения, зато каждая точная остановка — настоящее мастерство.',
    cars: 6, capacity: 1000, maxSpeed: 130, accel: 0.64, brake: 0.94,
    nose: 'boxy', windowBand: false, emblem: 'ЭТ2М',
    livery: {
      body: '#397594', shade: '#27566f', roof: '#23384a', stripe: '#f0e2bd',
      stripe2: '#d94b3d', accent: '#e95b0c', door: '#336c8a', noseStripe: '#f0e2bd'
    }
  },
  {
    id: 'ed4m',
    name: 'ЭД4М',
    cardNote: 'ДМЗ · постоянный ток',
    role: 'Классика пригорода',
    desc: 'Знакомый всем пригородный электропоезд. Ровный ход, вместительные салоны и предсказуемое управление для начинающего машиниста.',
    cars: 6, capacity: 1080, maxSpeed: 120, accel: 0.7, brake: 0.98,
    nose: 'flat', windowBand: false, emblem: 'ЭД4М',
    livery: {
      body: '#dce4ee', shade: '#acb9cd', roof: '#5f6c81', stripe: '#2856a3',
      stripe2: '#d13c35', accent: '#e95b0c', door: '#d2dcea', noseStripe: '#2856a3'
    }
  }
];

const SHIFT_OPTIONS = [
  { len: 5, label: '5 остановок', hint: 'Короткая смена' },
  { len: 9, label: '9 остановок', hint: 'Средняя смена' },
  { len: 39, label: 'Вся линия', hint: '39 остановок' }
];

/* Физика и правила рейса (значения в СИ, скорости — в км/ч для отображения). */
const GAME_RULES = {
  SEG_SCALE: 190,        // игровых метров на реальный километр линии
  MIN_SEG: 150,
  DWELL: 15,             // плановое время стоянки, с
  SEG_BASE: 14,          // плановое время на разгон/торможение, с
  SEG_DIV: 14,           // плановая скорость сообщения, м/с
  STOP_TOL: 10,          // допуск остановки у метки, м
  SPEED_GRACE: 5,        // допуск превышения ограничения, км/ч
  OVERSPEED_PENALTY: 5,  // штраф за каждое нарушение скоростного режима
  ACCURACY_BANDS: [
    { max: 1.5, pts: 200, label: 'Идеально' },
    { max: 4, pts: 150, label: 'Отлично' },
    { max: 8, pts: 80, label: 'Хорошо' },
    { max: 10, pts: 30, label: 'В допуске' }
  ],
  PUNCTUALITY_BANDS: [
    { max: 15, pts: 120, label: 'По расписанию' },
    { max: 30, pts: 80, label: 'Небольшое отставание' },
    { max: 50, pts: 40, label: 'Отставание' },
    { max: Infinity, pts: 0, label: 'Опоздание' }
  ]
};
