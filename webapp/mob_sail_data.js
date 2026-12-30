// «Человек за бортом» под парусом (mob.html, режим «Под парусом»): быстрый
// возврат (quick-stop). Корпус, руль и ветер считает boat.js, силы грота и
// стакселя добавляются через его крючок S.motion. Сторож: _mob_check.mjs.
//
// Манёвр: сразу к ветру и через линию ветра, стаксель-шкот не трогать; ниже
// человека; стаксель убрать; фордевинд с выбранным гротом; подход бейдевиндом,
// ход гасит потравленный грот. Источники в docs/superpowers/specs/2026-12-29-*.
//
// Метры и секунды, x на восток, y на юг, ветер с севера 13 узлов.
(function (global) {
"use strict";
const BOAT = global.BOAT || require("./boat.js");
const HULL = BOAT.HULLS.sail, R = BOAT.DEG, DT = 1 / 60, SLOW = 1.5, HARD = 2;
const WIND = 13, MAIN = 38, JIB = 30, FURL = 6;
// n — ключ названия курса в словаре; run/down/ease — образцовый возврат с него:
// угол ухода вниз, на сколько метров спуститься, где травить грот
const STARTS = [
  { n: "mobCrs1", psi: -42, u: 2.6, run: 130, down: -2, ease: 16 },
  { n: "mobCrs3", psi: 180, u: 3.1, run: 112, down: -2, ease: 16 },
  { n: "mobCrs4", psi: 45, u: 2.9, run: 90, down: -2, ease: 16 },
];
const Q = { turn: "q-243", gybe: "q-027" };   // вопросы банка: первая реакция и гик
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const wrap = (a) => ((a + 180) % 360 + 360) % 360 - 180;
const twa = (s) => wrap(-90 - s.psi / R);           // <0 ветер слева, >0 справа
const kn = (s) => Math.hypot(s.u, s.v) / BOAT.KN;
// курс относительно ветра: ключ словаря
const course = (a) => { a = Math.abs(a); return a < 32 ? "mobCrs0" : a < 52 ? "mobCrs1" : a < 83 ? "mobCrs2" : a < 100 ? "mobCrs3" : a < 165 ? "mobCrs4" : "mobCrs5"; };
// сила паруса: b — откуда вымпельный ветер (от носа, ° >0 справа), d — угол паруса, сила вперёд/вправо
function foil(aw, b, area, dmin, dmax, loose) {
  const side = b > 0 ? -1 : 1, B = Math.abs(b), d = loose ? clamp(B, dmin, dmax) : clamp(B - 18, dmin, dmax), a = B - d;
  const q = 0.613 * aw * aw * area;
  if (a < 4) return { x: -q * 0.08 * Math.cos(B * R), y: q * 0.08 * side * Math.sin(B * R), d: side * d, luff: true };
  const cl = a < 18 ? 1.25 * a / 18 : 1.25 * Math.cos((a - 18) / 72 * 90 * R), cd = 0.08 + 1.1 * Math.sin(a * R) ** 2;
  return { x: q * (cl * Math.sin(B * R) - cd * Math.cos(B * R)), y: side * q * (cl * Math.cos(B * R) + cd * Math.sin(B * R)), d: side * d, luff: false };
}
function sails(s) {
  const c = Math.cos(s.psi), n = Math.sin(s.psi), ux = s.u * c - s.v * n, uy = s.u * n + s.v * c;
  const w = BOAT.blowVec(s.wDirNow || 0, (s.wSpdNow || WIND) * BOAT.KN), ax = w.x - ux, ay = w.y - uy;
  const fx = ax * c + ay * n, fy = -ax * n + ay * c, aw = Math.hypot(fx, fy), b = Math.atan2(-fy, -fx) / R;
  const m = foil(aw, b, MAIN, 4, 80, !s.sheet), k = s.furl >= 1 ? 0 : 1 - s.furl;
  // стаксель остаётся на том борту, где был: шкот не перекладывают
  const lee = b > 0 ? -1 : 1; let j, back = false;
  if (!k) j = { x: 0, y: 0, d: 0 };
  else if (lee === s.jib || Math.abs(b) > 150) j = foil(aw, b, JIB * k, 10, 50, false);
  else { back = true; const q = 0.613 * aw * aw * JIB * k, B = Math.abs(b); const cn = 1.25 * Math.sin(Math.min(90, B + 14) * R); j = { x: -q * cn * 0.4, y: lee * q * cn * 0.97, d: s.jib * 14, luff: false }; }
  return { m, j, back, b, aw, fx: m.x + j.x, fy: m.y + j.y, mom: -0.4 * m.y + (back ? 3 : 1.15) * j.y };
}
function begin(i, gust) {
  const p = STARTS[i].psi * R, u = STARTS[i].u;
  const s = { i, x: 0, y: 0, psi: p, u, v: 0, r: 0, thr: [0, 0], thrT: [0, 0], rud: 0, rudT: 0, keyDiff: 0, thrusterDir: 0, hull: HULL,
    windKn: WIND, windDir: 0, curKn: 0, curDir: 0, gust: gust || 0, lines: [], helm: 0, hold: p, sheet: 1, furl: 0, furling: false,
    time: 0, far: 0, out: null, trail: [], tack0: null, tacks: 0, gybes: 0, crash: 0, crashT: 0, eased: false, gybeOk: null, first: null, psi0: p, back: false };
  s.px = -5 * Math.cos(p) - 2 * Math.sin(p); s.py = -5 * Math.sin(p) + 2 * Math.cos(p);
  s.side = Math.sign(twa(s)); s.jib = s.side > 0 ? -1 : 1; s.home = s.side;
  s.motion = { gust: 0.12, fx: 0, fy: 0, moment: 0, advance(S) { const f = sails(S); S.sail = f; this.fx = f.fx; this.fy = f.fy - 5200 * S.u * S.v; this.moment = f.mom + 4.6 * 700 * S.u * Math.abs(S.u) * Math.sin(S.rud); } };
  s.wDirNow = 0; s.wSpdNow = WIND; s.sail = sails(s);
  return s;
}
function rel(s) { const dx = s.px - s.x, dy = s.py - s.y, c = Math.cos(s.psi), n = Math.sin(s.psi); return { d: Math.hypot(dx, dy), along: dx * c + dy * n, lat: dy * c - dx * n, twa: wrap(-90 - Math.atan2(dy, dx) / R) }; }
function setHelm(s, h) { s.helm = h; if (!h) s.hold = s.psi + s.r * 0.8; }
function setMain(s, v) { if (!v) s.eased = true; s.sheet = v; }
function furl(s) { s.furling = true; }
function tick(s) {
  if (s.out) return;
  if (s.helm) s.rudT = s.helm * 28 * R;
  else s.rudT = clamp((1.6 * wrap((s.hold - s.psi) / R) * R - 1.6 * s.r) * (s.u < -0.05 ? -1 : 1), -25 * R, 25 * R);
  if (s.furling && s.furl < 1) s.furl = Math.min(1, s.furl + DT / FURL);
  BOAT.advance(s, DT, { rain: false, loads: () => ({ fx: 0, fy: 0, moment: 0 }) });
  s.time += DT; s.py += 0.05 * DT;
  s.back = s.back || s.sail.back;
  // первая реакция: куда пошёл нос, или 20 секунд без поворота
  if (!s.first) { const p = wrap((s.psi - s.psi0) / R) * s.home; s.first = p > 12 ? "luff" : p < -12 ? "bear" : s.time > 20 ? "late" : null; }
  const a = twa(s), sd = Math.sign(a);
  if (sd !== s.side && Math.abs(a) > 3 && Math.abs(a) < 177) {
    if (Math.abs(a) < 90) s.tacks++; else { if (!s.gybes && s.eased) s.gybeOk = !!s.sheet; s.gybes++; if (!s.sheet) { s.crash++; s.crashT = s.time; } }
    s.side = sd; if (!s.tack0) s.tack0 = { t: s.time, how: Math.abs(a) < 90 ? "tack" : "gybe" };
  }
  let r = rel(s); const L = HULL.L / 2, B = HULL.B / 2;
  if (s.far > 10 && Math.abs(r.along) < L && Math.abs(r.lat) < B) {
    if (kn(s) > HARD) s.out = "hit";
    const p = (r.lat < 0 ? -1 : 1) * B - r.lat; s.px -= Math.sin(s.psi) * p; s.py += Math.cos(s.psi) * p; r = rel(s);
  }
  s.far = Math.max(s.far, r.d);
  const z = s.trail[s.trail.length - 1]; if (!z || s.time - z[2] > 0.7) s.trail.push([s.x, s.y, s.time]);
  if (!s.out && s.far > 10 && s.tacks + s.gybes > 0 && kn(s) <= SLOW && r.along > -3 && r.along < 5 && Math.abs(r.lat) < 5) s.out = "ok";
}
// образцовый рулевой: показывает манёвр, рисует зелёный путь и проверяет физику
function pilot(s) {
  const o = STARTS[s.i], r = rel(s), a = twa(s), h = s.home, A = a * h, st = s.step = s.step || "luff";   // A>0 — исходный галс
  const steer = (t) => { s.helm = 0; s.hold = s.psi + wrap(a - t) * R; };        // лечь на угол t к ветру
  if (st === "luff") { s.helm = h; if (A < -35) s.step = "bear"; }
  else if (st === "bear") {
    if (A > -100) s.helm = h;
    else { furl(s); steer(-h * o.run); if (s.y - s.py > o.down) s.step = "gybe"; }
  } else if (st === "gybe") { s.sheet = 1; s.helm = h; if (A > 0 && A < 100) s.step = "up"; }
  else {
    const v = kn(s); steer(h * clamp(r.twa * h, 40, 100));
    s.sheet = r.d < o.ease && v > 1.3 ? 0 : v < 1.1 ? 1 : r.d < o.ease ? s.sheet : 1;
  }
}
function best(i) { const s = begin(i, 0); while (!s.out && s.time < 160) { pilot(s); tick(s); } return s; }

// Что происходит и что делать дальше. quiz — идёт первая попытка: пока решение
// засчитывается, верный ответ не подсказываем.
function say(s, quiz) {
  const r = rel(s), a = twa(s), A = a * s.home, v = kn(s), turned = s.tacks + s.gybes > 0, low = s.y - s.py;
  if (!turned) {
    if (quiz && !s.first) return ["Человек за бортом! Куда руль?", "Яхта уходит от него на пять метров каждые две секунды."];
    if (s.time > 4 && s.helm !== s.home && Math.abs(a) > 140) return ["Вы уходите по ветру", "Каждая секунда уносит дальше. Поверните к ветру."];
    if (v < 0.7 && Math.abs(a) < 40) return ["Застряли носом к ветру", "Без хода руль не работает. Держите его в сторону поворота, пока нос не пройдёт ветер."];
    if (s.helm === s.home) return ["Так, к ветру", "Стаксель-шкот не трогайте: после поворота парус поможет остановиться."];
    if (s.helm === -s.home) return ["Не туда: вы уваливаетесь", "Ветер с другой стороны. Руль к ветру."];
    return ["Человек за бортом! Руль к ветру", "Яхта уходит от него на пять метров каждые две секунды."];
  }
  if (s.crashT && s.time - s.crashT < 5) return ["Гик перелетел через палубу!", "Перед фордевиндом грот выбирают, иначе гик бьёт по людям и такелажу."];
  if (s.sail.back && low < 10) return ["Стаксель вынесло: яхта тормозит", s.helm === s.home || Math.abs(a) > 100 ? "Он же помогает увалиться. Уходите ниже человека по ветру." : "Продолжайте поворот в ту же сторону и уходите ниже человека по ветру."];
  const to = Math.abs(r.twa), aim = Math.abs(wrap(a - r.twa));
  const near = aim < 35 && to < 85;      // уже идём к человеку
  if (low < 8 && r.d > 9 && !near) return ["Уходите ниже человека по ветру", s.furling ? "Подходить будем снизу: только там грот можно обезветрить." : "Стаксель больше не нужен: уберите его."];
  if (near && r.d > 14 && !s.furling) return ["Уберите стаксель", "На подходе он не даст остановиться."];
  if (to < 34 && r.d > 14) return ["Человек прямо против ветра", "Под парусом туда не дойти. Пройдите дальше вбок и поверните к нему из зелёной зоны."];
  if (aim > 35 && r.d > 9) return ["Теперь носом к человеку", Math.abs(a) > 90 && !s.sheet && !quiz ? "Если пойдёте через фордевинд, сначала выберите грот." : quiz && !s.sheet ? "Ближе всего через фордевинд. Вторым оверштагом тоже можно, но дольше." : "Ближе всего через фордевинд с выбранным гротом. Вторым оверштагом тоже можно, но дольше."];
  if (to > 88 && r.d > 12) return ["Вы слишком высоко", "С попутным ветром грот не обезветрить. Спуститесь ниже человека."];
  if (near && r.d < 18 && v > SLOW + 0.3 && s.sheet) return ["Потравите грот", "Парус заполощет, и яхта потеряет ход."];
  if (v < 1 && r.d > 7) return ["Не доходите: подберите грот", "Чуть хода, и снова потравите."];
  return ["Подход", "Держите нос на человека. Грот выбран: ход есть. Потравлен: яхта встаёт."];
}
const failText = (s) => Math.abs(twa(s)) > 88
  ? "Вы подошли сверху, с попутным ветром: так грот не обезветрить и ход не погасить. Сначала спуститесь ниже человека и подходите бейдевиндом."
  : "Слишком быстро. Потравите грот раньше: яхте нужно два-три корпуса, чтобы потерять ход.";
// разбор: [верно ли, текст]
function report(s) {
  const tacked = s.tack0 && s.tack0.how === "tack", rows = [];
  rows.push(s.first === "luff" && tacked ? [true, `Сразу к ветру: линия ветра пройдена за ${Math.round(s.tack0.t)} с`]
    : s.first === "bear" ? [false, "Сначала увалились, и яхта ушла по ветру. Начинайте поворотом к ветру"]
    : s.first === "late" ? [false, "Поворот начат поздно: первые секунды решают, насколько далеко вы уйдёте"]
    : [false, "Первым был фордевинд, и яхта ушла по ветру. Начинайте с оверштага"]);
  rows.push([s.far < 60, `Дальше всего уходили на ${Math.round(s.far)} м`]);
  rows.push(s.furl >= 1 ? [true, "Стаксель убран до подхода"] : [false, "Стаксель не убран: он толкает яхту на человека"]);
  if (s.gybes) rows.push(s.crash ? [false, "Фордевинд с потравленным гротом: гик перелетел"] : [true, "Фордевинд с выбранным гротом: гик прошёл мягко"]);
  rows.push([Math.abs(twa(s)) < 90, `Подошли ${Math.abs(twa(s)) < 90 ? "против ветра" : "по ветру"}, ход ${kn(s).toFixed(1).replace(".", ",")} узла`]);
  return rows;
}

const api = { STARTS, Q, DT, SLOW, WIND, begin, tick, rel, twa, kn, course, setHelm, setMain, furl, pilot, best, say, failText, report };
global.MOB_SAIL = api;
if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
