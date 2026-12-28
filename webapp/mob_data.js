// Тренажёр «Человек за бортом» (mob.html): действия первых секунд, подъём и
// правила подхода. Движение яхты считает boat.js, та же физика, что в швартовке.
// Сторож: _mob_check.mjs.
//
// Метры и секунды, x на восток, y на юг, ветер с севера 10 узлов. Парусная яхта
// под мотором идёт на восток 5 узлов, человек падает с кормы.
//
// Поля действия: e — подтверждение; miss — что значит забыть; bad — почему
// нельзя; q — вопрос банка, в чьё повторение (SRS) идёт первая попытка.
(function (global) {
"use strict";
const BOAT = global.BOAT || require("./boat.js");
const HULL = BOAT.HULLS.sail, STERN = -HULL.L / 2, BEAM = HULL.B / 2;
const DT = 1 / 60, GEAR = 0.45, RUDDER = 25 * BOAT.DEG;
const SLOW = 1.5, HARD = 2;              // узлы: подъём возможен / удар корпусом

const TODO = [
  { id: "shout", t: "Крикнуть «Человек за бортом!»", e: "Экипаж поднят.", miss: "Экипаж не поднят по тревоге: помочь некому." },
  { id: "jump", t: "Прыгнуть за ним", bad: "Нельзя: в воде станет двое, а на яхте на одного меньше." },
  { id: "watch", t: "Поставить наблюдателя", q: "q-118", e: "Наблюдатель показывает на человека рукой.", miss: "Наблюдателя нет: в волне человек теряется за секунды." },
  { id: "neutral", t: "Мотор в нейтраль", q: "q-198", e: "Винт остановлен.", miss: "Нейтраль не включена: винт опасен, и яхта уходит." },
  { id: "radio", t: "Спуститься к рации", bad: "Рано: сначала круг, наблюдатель и отметка. MAYDAY дают, если теряете контроль." },
  { id: "ring", t: "Бросить круг", e: "Круг в воде: он держит человека и виден издалека.", miss: "Круг не брошен: человеку не за что держаться." },
  { id: "mark", t: "Нажать MOB на плоттере", q: "q-247", e: "Точка падения отмечена.", miss: "Точка не отмечена: без неё не найти, если потеряли из виду." },
  { id: "astern", t: "Полный назад", bad: "Нельзя: винт затянет человека, он ещё у кормы." },
];
const APPROACH_Q = "q-134", LIFT_Q = "q-249";
const LIFT = [
  { t: "Горизонтально, снять мокрое, греть постепенно", ok: 1, e: "Верно: вертикальный подъём и резкий нагрев могут вызвать остановку сердца." },
  { t: "За руки вертикально, потом горячая ванна", e: "Нет. Поднимать лучше горизонтально, а греть постепенно: иначе возможна остановка сердца." },
  { t: "Растереть и дать алкоголь", e: "Нет. Алкоголь и растирание усиливают потерю тепла. Снимите мокрое и грейте постепенно." },
];
const FAIL = {
  prop: "Это смертельно опасно. В нескольких метрах от человека мотор всегда в нейтрали, последние метры идут по инерции.",
  hit: "Слишком быстро. Включайте нейтраль раньше: против ветра яхта сама погасит ход.",
};

// gust: фаза порывов; в тестах задаётся, на экране случайна
function start(gust) {
  return {
    x: 0, y: 0, psi: 0, u: 2.57, v: 0, r: 0, thr: [0.67, 0.67], thrT: [0.67, 0.67], rud: 0, rudT: 0, keyDiff: 0, thrusterDir: 0,
    windKn: 10, windDir: 0, curKn: 0, curDir: 0, gust: gust || 0, lines: [],
    time: 0, px: STERN + 0.2, py: 2, mark: null, done: {}, errs: 0, far: 0, out: null, trail: [],
  };
}
// где человек относительно корпуса: along — вперёд от миделя, lat — вправо
function rel(s) {
  const dx = s.px - s.x, dy = s.py - s.y, c = Math.cos(s.psi), n = Math.sin(s.psi);
  return { d: Math.hypot(dx, dy), along: dx * c + dy * n, lat: dy * c - dx * n };
}
const knots = (s) => Math.hypot(s.u, s.v) / BOAT.KN;
const gear = (s) => Math.sign(s.thrT[0]);
function setGear(s, g) { s.thrT = [g * GEAR, g * GEAR]; }
function setRudder(s, r) { s.rudT = r * RUDDER; }
// сколько метров яхта пройдёт по инерции, пока ход не упадёт до SLOW
function coast(s) {
  const [a, b] = HULL.dragU, v = knots(s) * BOAT.KN, end = SLOW * BOAT.KN;
  return v <= end ? 0 : (HULL.m * HULL.amU / b) * Math.log((a + b * v) / (a + b * end));
}
function act(s, id) {
  s.done[id] = Math.max(1, Math.round(s.time));
  if (id === "neutral") setGear(s, 0);
  if (id === "mark") s.mark = [s.px, s.py];
}
// один шаг DT; judge — идёт подход, исход оценивается
function tick(s, judge) {
  s.hull = HULL;
  BOAT.advance(s, DT, { rain: false });
  s.time += DT;
  s.py += 0.05 * DT;                      // человека несёт ветром слабее, чем яхту
  let r = rel(s);
  // корпус отжимает человека в сторону, а не проходит сквозь него
  if (s.far > 12 && Math.abs(r.along) < -STERN && Math.abs(r.lat) < BEAM) {
    if (judge && !s.out && knots(s) > HARD) s.out = "hit";
    const push = (r.lat < 0 ? -1 : 1) * BEAM - r.lat;
    s.px -= Math.sin(s.psi) * push; s.py += Math.cos(s.psi) * push;
    r = rel(s);
  }
  s.far = Math.max(s.far, r.d);
  const last = s.trail[s.trail.length - 1];
  if (!last || s.time - last[2] > 0.8) s.trail.push([s.x, s.y, s.time]);
  if (!judge || s.out || s.far <= 12) return s;   // сначала яхта должна уйти
  s.kn = knots(s);
  const turning = Math.abs(s.thr[0]) > 0.05;
  if (turning && Math.hypot(r.along - STERN, r.lat) < 4) s.out = "prop";
  else if (!turning && s.kn <= SLOW && r.along > -3 && r.along < 4 && Math.abs(r.lat) < 4) s.out = "ok";
  return s;
}

const api = { TODO, LIFT, FAIL, APPROACH_Q, LIFT_Q, DT, SLOW, HULL, start, tick, rel, act, knots, coast, gear, setGear, setRudder };
global.MOB = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
