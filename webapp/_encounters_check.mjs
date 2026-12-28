// Проверка тренажёра «Расхождение» (webapp/encounters_data.js): тексты обязаны
// сходиться с посчитанным движением, ответы — с банком вопросов, огни — с МППСС.
// Запуск: node webapp/_encounters_check.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const E = require("./encounters_data.js");
const win = {};
new Function("window", readFileSync(new URL("./quiz_data.js", import.meta.url), "utf8"))(win);
const ids = new Set(win.QUIZ_DATA.questions.map((q) => q.id));

let fails = 0;
const ok = (cond, msg) => { if (!cond) { console.log("  ✗ " + msg); fails++; } };

ok(E.SCENES.length === 6, "сцен шесть");
for (const sc of E.SCENES) {
  const n = sc.name;
  ok(sc.right >= 0 && sc.right < sc.who.length, `${n}: right указывает на вариант`);
  ok(sc.actQ && ids.has(sc.actQ), `${n}: actQ ${sc.actQ} есть в банке`);
  ok(sc.whoQ === null || ids.has(sc.whoQ), `${n}: whoQ ${sc.whoQ} есть в банке`);
  ok(sc.whoQ !== sc.actQ, `${n}: шаги засчитываются в разные вопросы`);
  ok(sc.acts.some((a) => a.ok) && sc.acts.some((a) => !a.ok), `${n}: есть и верное, и неверное решение`);
  if (sc.me === E.SAIL || sc.it === E.SAIL) ok(sc.wind !== undefined, `${n}: под парусом нужен ветер`);
  // экран пишет «пеленг не меняется» — до решения так и должно быть
  const free = E.run(sc, null).path, b0 = E.sight(free[0], sc.it).brg;
  for (let t = 0; t <= sc.look; t++)
    ok(Math.abs(E.norm(E.sight(free[t], sc.it).brg - b0)) < 1, `${n}: пеленг меняется на ${t}-й секунде`);
  for (const a of sc.acts) {
    const r = E.run(sc, a), m = Math.round(r.min);
    ok(a.e && a.t, `${n}: у решения есть текст и разбор`);
    if (a.ok) ok(!r.hit && r.min >= E.SAFE, `${n} / ${a.t}: верное решение, а разошлись в ${m} м`);
    console.log(`  ${n} / ${a.t}: ${r.hit ? "столкновение" : m + " м"}`);
  }
}
// Правило 15: верное решение не ведёт перед носом у того, кому уступаю
const [right] = E.SCENES;
for (const a of right.acts) {
  const ahead = E.run(right, a).path.some((p) => p.t > right.look && p.d > 25 && Math.abs(E.sight(p, right.it).from) < 3);
  ok(ahead === !a.ok || a.e.includes("Пеленг не менялся"), `Судно справа / ${a.t}: проход по носу`);
}
// Огни: он справа и идёт влево — вижу красный; слева — зелёный; навстречу — оба; догоняю — кормовой
const at0 = (i) => E.sight(E.run(E.SCENES[i], null).path[0], E.SCENES[i].it).lights;
const lamps = (l) => Object.keys(l).filter((k) => l[k]).join();
ok(lamps(at0(0)) === "top,red", "судно справа: топовый и красный");
ok(lamps(at0(1)) === "top,green", "судно слева: топовый и зелёный");
ok(lamps(at0(2)) === "top,red,green", "навстречу: топовый и оба бортовых");
ok(lamps(at0(3)) === "stern", "обгон: только кормовой");
ok(lamps(at0(4)) === "red", "парус: топового нет");

console.log(fails ? `ENCOUNTERS PROBLEM (${fails})` : "ENCOUNTERS OK");
process.exit(fails ? 1 : 0);
