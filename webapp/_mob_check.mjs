// Проверка тренажёра «Человек за бортом» (webapp/mob_data.js) на настоящей
// физике boat.js: подход по силам человеку, ошибки ловятся, вопросы есть в банке.
// Запуск: node webapp/_mob_check.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const M = require("./mob_data.js");
const win = {};
new Function("window", readFileSync(new URL("./quiz_data.js", import.meta.url), "utf8"))(win);
const ids = new Set(win.QUIZ_DATA.questions.map((q) => q.id));

let fails = 0;
const ok = (cond, msg) => { if (!cond) { console.log("  ✗ " + msg); fails++; } };
const norm = (a) => ((a + 540) % 360 + 360) % 360 - 180;

const qs = [...M.TODO.map((a) => a.q).filter(Boolean), M.APPROACH_Q, M.LIFT_Q];
ok(qs.length === 5 && new Set(qs).size === 5, "засчитываются пять разных вопросов");
for (const q of qs) ok(ids.has(q), `вопрос ${q} есть в банке`);
for (const a of M.TODO) ok(a.t && (a.bad ? !a.q : a.e && a.miss), `${a.id}: тексты на месте`);
ok(M.LIFT.filter((l) => l.ok).length === 1, "верный подъём один");

// Рулевой жмёт те же кнопки, что и человек: руль лево/прямо/право и три
// передачи. Заходит с подветра и встаёт носом к ветру, человек сбоку.
function helm(s, mem) {
  const r = M.rel(s), kn = M.knots(s);
  mem.leg ??= 1;
  const tx = s.px + (mem.leg === 1 ? 6 : 3), ty = s.py + (mem.leg === 1 ? 38 : -1);
  if (mem.leg === 1 && Math.hypot(tx - s.x, ty - s.y) < 14) mem.leg = 2;
  if (mem.leg === 2 && r.along < -6) mem.leg = 1;            // проскочил: новый заход
  const want = Math.atan2(ty - s.y, tx - s.x), e = norm((want - s.psi) * 180 / Math.PI) - s.r * 57 * 1.2;
  const rud = Math.abs(e) < 5 || (mem.leg === 2 && r.d < 6) ? 0 : Math.sign(e);
  const rem = r.along - 1;
  let gear = 1;
  if (mem.leg === 2 && (Math.abs(e) < 35 || r.d < 12)) {      // сперва довернуть: без хода руль не слушается
    if (rem < 5 || kn > 1 + rem * 0.11) gear = 0;
    if (kn > 1.5 + rem * 0.16 && r.d > 9) gear = -1;
  }
  return [rud, gear];
}
function rescue({ wait, delay, gust, stuck }) {
  const s = M.start(gust), mem = {}, queue = [], lag = Math.round(delay / M.DT);
  for (let i = 0; i < wait / M.DT; i++) M.tick(s);
  for (const a of M.TODO) if (!a.bad) M.act(s, a.id);
  for (let i = 0; i < 2 / M.DT; i++) M.tick(s);
  for (let i = 0; i < 300 / M.DT && !s.out; i++) {
    queue.push(helm(s, mem));
    const [rud, gear] = queue[Math.max(0, queue.length - 1 - lag)];
    M.setRudder(s, rud); M.setGear(s, stuck && mem.leg === 2 ? 1 : gear);
    M.tick(s, true);
  }
  return s;
}
const tally = {}; let slowest = 0;
for (const wait of [2, 5, 9, 15]) for (const delay of [0, 0.3, 0.6, 0.9]) for (const gust of [0, 13, 57]) {
  const s = rescue({ wait, delay, gust }), k = s.out || "не дошёл";
  tally[k] = (tally[k] || 0) + 1;
  if (k === "ok") slowest = Math.max(slowest, s.time);
  else console.log(`    ${k}: ждал ${wait} с, реакция ${delay} с, порыв ${gust}, ${Math.round(s.time)} с`);
}
console.log("  подходы:", JSON.stringify(tally), "самый долгий", Math.round(slowest), "с");
ok((tally.ok || 0) >= 44, "подход удаётся хотя бы в 44 прогонах из 48");
ok(["prop", "hit"].includes(rescue({ wait: 5, delay: 0, gust: 0, stuck: true }).out), "мотор вперёд у человека — провал");

// Пока яхта не ушла, исход не выносится; без нейтрали она уходит на 2,5 м/с
const s0 = M.start(0);
for (let i = 0; i < 2 / M.DT; i++) M.tick(s0, true);
ok(s0.out === null, "первые метры не судим");
for (let i = 0; i < 8 / M.DT; i++) M.tick(s0);
ok(Math.abs(M.rel(s0).d - 31) < 4, `через 10 с до человека ${M.rel(s0).d.toFixed(0)} м, на экране обещано 26 пути`);

// ───── Под парусом: быстрый возврат (mob_sail_data.js)
const W = require("./mob_sail_data.js");
for (const q of Object.values(W.Q)) ok(ids.has(q) && !qs.includes(q), `вопрос ${q} есть в банке и не повторяет моторные`);
const run = (s, f, sec = 170) => { while (!s.out && s.time < sec) { f(s); W.tick(s); } return s; };
const wrap = (a) => ((a + 180) % 360 + 360) % 360 - 180;
// образцовый рулевой, чьи нажатия (лево/прямо/право, грот, стаксель) доходят с задержкой
function late(i, delay, gust, nojib) {
  const s = W.begin(i, gust), queue = []; let next = 0;
  return run(s, () => {
    if (s.time >= next) {
      next = s.time + delay;
      const keep = [s.helm, s.hold, s.sheet, s.furling];
      W.pilot(s);
      const e = wrap((s.hold - s.psi) * 180 / Math.PI);
      queue.push([next, s.helm || (Math.abs(e) < 7 ? 0 : Math.sign(e)), s.sheet, s.furling && !nojib]);
      [s.helm, s.hold, s.sheet, s.furling] = keep;
    }
    while (queue.length && queue[0][0] <= s.time) {
      const [, h, sheet, f] = queue.shift();
      if (h !== s.helm) W.setHelm(s, h);
      if (sheet !== s.sheet) W.setMain(s, sheet);
      if (f) W.furl(s);
    }
  });
}
for (const i of [0, 1, 2]) {
  const b = W.best(i);
  ok(b.out === "ok" && b.far < 45 && b.tacks === 1 && b.gybes === 1 && !b.crash && b.first === "luff", `курс ${i}: образцовый возврат`);
  ok(W.report(b).every((q) => q[0]), `курс ${i}: в разборе образца нет ошибок`);
  let good = 0, far = 0, time = 0;
  for (const d of [0.4, 0.8]) for (const g of [0, 20, 50, 80]) { const s = late(i, d, g); if (s.out === "ok") good++; far = Math.max(far, s.far); time = Math.max(time, s.time); }
  console.log(`  парус, курс ${i}: ${good}/8, дальше всего ${Math.round(far)} м, самый долгий ${Math.round(time)} с`);
  ok(good === 8, `курс ${i}: возврат по силам человеку`);
  ok(late(i, 0.4, 0, true).out !== "ok", `курс ${i}: с неубранным стакселем не остановиться`);
  // увалиться с потравленным гротом: первая реакция неверна, гик перелетает
  const s = W.begin(i, 0); W.setMain(s, 0); W.setHelm(s, -s.home);
  run(s, () => {}, 60);
  ok(s.first === "bear" && s.crash > 0 && W.report(s)[0][0] === false, `курс ${i}: увалился: ${s.first}, гик ${s.crash}`);
  // q-027: судим первый фордевинд, и только если грот травили до него
  const gybe = () => { const m = W.begin(i, 0); W.setMain(m, 0); W.setMain(m, 1); run(m, W.pilot); return m; };
  const calm = W.begin(i, 0); run(calm, (m) => { W.pilot(m); if (m.gybes) W.setMain(m, 0); });
  ok(calm.gybes && calm.eased && calm.gybeOk === null, `курс ${i}: грот травили только после фордевинда, вопрос не засчитан`);
  ok(gybe().gybeOk === true, `курс ${i}: грот травили и выбрали до фордевинда: верно`);
  ok(s.gybeOk === false, `курс ${i}: фордевинд с потравленным гротом: ошибка`);
  const n = run(W.begin(i, 0), () => {}, 25);
  ok(n.first === "late" && !n.out, `курс ${i}: бездействие`);
  // пока ответ засчитывается, его не подсказывают
  const q = W.begin(i, 0), says = W.say(q, true).join(" ");
  ok(!/к ветру/i.test(says) && /к ветру/i.test(W.say(q, false).join(" ")), "подсказка до первой реакции");
}

console.log(fails ? `MOB PROBLEM (${fails})` : "MOB OK");
process.exit(fails ? 1 : 0);
