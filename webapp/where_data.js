// Тренажёр «Где мы?»: один переход по карте. Счисление, течение, пеленги, курс в порт.
// Координаты в милях: x на восток, y на север. Тексты подсказок на русском, интерфейс в i18n.dict.js.
(function (global) {
"use strict";
// вопросы банка, которые засчитывает каждый шаг
const Q = { dr: "q-067", ep: "q-335", lop: "q-331", tri: "colreg-058", cts: "q-414" };
const PLACE_R = 0.25;   // точка верна, если ближе четверти мили
const PORT_R = 0.3;     // попали в порт
const RAD = Math.PI / 180, norm = (a) => ((a % 360) + 360) % 360;
const go = (p, brg, d) => [p[0] + d * Math.sin(brg * RAD), p[1] + d * Math.cos(brg * RAD)];
const brg = (a, b) => norm(Math.atan2(b[0] - a[0], b[1] - a[1]) / RAD);
const dist = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const diff = (a, b) => norm(a - b + 180) - 180;
const COAST = [[-30, 4], [-1, 4], [0.3, 3.65], [0.8, 3.35], [1.2, 3.2], [1.6, 3.4], [2.3, 3.75], [3.3, 4.1], [4.4, 3.85], [5.3, 3.95], [5.9, 3.6], [6.25, 3.45], [6.6, 3.65], [7.2, 3.9], [8.5, 4.2], [40, 4.2]];
// ориентиры: имена на карте в словаре (whMark0..2)
const MARKS = [[6.75, 3.85], [3.3, 4.2], [0.3, 3.75]];
// set и drift: куда и как быстро несёт; off: где яхта на самом деле относительно EP;
// err: погрешность пеленгов; vari: склонение (E плюс); near: угол треугольника у камня
const SCENES = [
  { start: [0, 0], c: 80, kn: 5, min: 60, set: 230, drift: 1.5, off: [0.12, -0.25], err: [1, -1.2, 1], vari: 6, port: [1.2, 3.15], near: 0 },
  { start: [6.6, 1.4], c: 255, kn: 6, min: 40, set: 160, drift: 2.1, off: [-0.2, -0.1], err: [-1, 1.2, -1], vari: -4, port: [6.25, 3.4], near: 1 },
  { start: [0, -1], c: 100, kn: 4, min: 90, set: 330, drift: 1.6, off: [0.15, 0.1], err: [1, -1.2, 1], vari: 5, port: [6.25, 3.4], near: 2 },
];
function solve(sc) {
  const h = sc.min / 60, dr = go(sc.start, sc.c, sc.kn * h), ep = go(dr, sc.set, sc.drift * h), real = [ep[0] + sc.off[0], ep[1] + sc.off[1]];
  const lops = MARKS.map((m, i) => ({ m, t: norm(brg(real, m) + sc.err[i]) }));
  const cross = (a, b) => { // пересечение двух линий пеленга
    const u = [Math.sin(a.t * RAD), Math.cos(a.t * RAD)], v = [Math.sin(b.t * RAD), Math.cos(b.t * RAD)], w = [b.m[0] - a.m[0], b.m[1] - a.m[1]];
    const k = (w[0] * v[1] - w[1] * v[0]) / (u[0] * v[1] - u[1] * v[0]); return [a.m[0] + k * u[0], a.m[1] + k * u[1]];
  };
  const tri = [cross(lops[0], lops[1]), cross(lops[1], lops[2]), cross(lops[0], lops[2])];
  const mid = [0, 1].map((k) => (tri[0][k] + tri[1][k] + tri[2][k]) / 3), fix = tri[sc.near];
  const zoom = 180 / Math.max(...[0, 1].map((k) => Math.max(...tri.map((p) => p[k])) - Math.min(...tri.map((p) => p[k])))), rock = go(fix, brg(mid, fix), 58 / zoom);
  // курс с поправкой на течение
  const way = brg(fix, sc.port), lee = Math.asin(sc.drift * Math.sin((sc.set - way) * RAD) / sc.kn) / RAD;
  const cts = norm(way - lee), sog = sc.kn * Math.cos(lee * RAD) + sc.drift * Math.cos((sc.set - way) * RAD), run = dist(fix, sc.port) / sog;
  return { h, dr, ep, lops, tri, mid, fix, zoom, rock, way, cts, sog, run };
}
const coastY = (x) => { const i = Math.max(1, COAST.findIndex((p) => p[0] >= x)), a = COAST[i - 1], b = COAST[i]; return a[1] + (b[1] - a[1]) * (x - a[0]) / (b[0] - a[0]); };
// куда придём курсом hdg: ближайшая точка к порту
function sail(sc, sol, hdg) {
  const v = go(go([0, 0], hdg, sc.kn), sc.set, sc.drift), d = [sc.port[0] - sol.fix[0], sc.port[1] - sol.fix[1]], s2 = v[0] ** 2 + v[1] ** 2;
  let t = Math.max(0, Math.min(3, (d[0] * v[0] + d[1] * v[1]) / s2));
  if (t < 0.2) t = 0.5;                       // пошли не туда: покажем полчаса пути
  const at = (k) => [sol.fix[0] + v[0] * k, sol.fix[1] + v[1] * k];
  let shore = false;                          // берег раньше порта: дальше не едем
  for (let k = 0; k < t; k += 0.01) if (at(k)[1] > coastY(at(k)[0]) && dist(at(k), sc.port) > PORT_R) { t = k; shore = true; break; }
  const end = at(t); return { t, at, end, shore, miss: dist(end, sc.port), ok: dist(end, sc.port) < PORT_R };
}

const F = (n) => n.toFixed(1).replace(".", ","), D3 = (a) => String(Math.round(norm(a)) % 360).padStart(3, "0") + "°";
const HRS = { 40: "40 минут", 60: "1 час", 90: "1 час 30 минут" };
const SIDE = (a) => ["к северу", "к северо-востоку", "к востоку", "к юго-востоку", "к югу", "к юго-западу", "к западу", "к северо-западу"][Math.round(norm(a) / 45) % 8];
const placed = (sol, kind, p) => dist(p, sol[kind]) <= PLACE_R;
const moved = (from, to) => dist(from, to) >= 0.15;

// почему точка не там
function why(sc, sol, kind, to) {
  const from = kind === "dr" ? sc.start : sol.dr, want = sol[kind], d = dist(from, to), w = dist(from, want), a = diff(brg(from, to), brg(from, want));
  if (kind === "ep" && Math.abs(a) > 150) return "Set показывает, куда течёт вода, а не откуда.";
  if (Math.abs(a) > 4) return kind === "ep" ? `Направление не то. Течение несёт на ${D3(sc.set)}.` : "Направление не то. Курс считают от севера по часовой стрелке.";
  if (sc.min !== 60) return `Длина не та. Прошло не час, а ${HRS[sc.min]}: узлы умножьте на ${sc.min} и разделите на 60.`;
  return `Длина не та. ${kind === "ep" ? "Drift" : "Скорость"} в узлах это мили за час. ${d > w ? "У вас больше." : "У вас меньше."}`;
}
const answer = (sc, sol, kind) => { const from = kind === "dr" ? sc.start : sol.dr; return `Ответ: ${D3(brg(from, sol[kind]))}, ${F(dist(from, sol[kind]))} мили.`; };

// маяк по ручному компасу и три варианта линии на карте; верный без e
const magnetic = (sc, sol) => norm(Math.round(sol.lops[0].t) - sc.vari);
const ruleVar = (sc) => `Склонение ${sc.vari > 0 ? "E" : "W"}: от компаса к карте ${sc.vari > 0 ? "прибавляем" : "вычитаем"}`;
const bearings = (sc, sol) => [
  { a: magnetic(sc, sol) + sc.vari },
  { a: magnetic(sc, sol) - sc.vari, e: "Наоборот. " + ruleVar(sc) + "." },
  { a: magnetic(sc, sol), e: "Это по компасу. На карте линии строят от истинного севера." },
];
const CORNER = {
  mid: "В середине спокойнее, но если вы на самом деле ближе к камню, узнаете об этом слишком поздно.",
  far: "Этот угол дальше от камня. Считайте, что вы в самом опасном месте.",
};
function missed(sc, sol, hdg, tell) {
  const r = sail(sc, sol, hdg), turn = diff(sol.cts, hdg);
  return (Math.abs(diff(hdg, sol.way)) < 3 ? "Нос смотрел на порт, но течение тянуло вбок. " : r.shore ? "Вы вышли к берегу мимо порта. " : "")
    + `Мимо на ${F(Math.max(r.miss, PORT_R))} мили ${SIDE(brg(sc.port, r.end))}. Возьмите ${turn > 0 ? "правее" : "левее"}${tell ? `, курс ${D3(sol.cts)}` : ""}.`;
}
// строки разбора: [шаг, верно сразу, правило после ошибки]
const report = (sc) => [
  ["dr", "Счислимое место", "Счислимое место: скорость × время, курс от севера по часовой"],
  ["ep", "Течение от счислимой точки", "Течение откладывают от счислимой точки, туда, куда несёт"],
  ["lop", "Склонение", ruleVar(sc)],
  ["tri", "Угол ближе к опасности", "В треугольнике берут угол ближе к опасности"],
  ["cts", "Поправка на течение", "Нос держат не на порт, а немного навстречу течению"],
];

const api = { Q, PLACE_R, PORT_R, COAST, MARKS, SCENES, CORNER, norm, go, brg, dist, diff, D3, solve, sail, placed, moved, why, answer, magnetic, bearings, missed, report };
if (typeof module !== "undefined" && module.exports) module.exports = api;
global.WHERE = api;
})(typeof window !== "undefined" ? window : globalThis);
