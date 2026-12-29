// Проверка тренажёра «Где мы?» (webapp/where_data.js): геометрия сцен, исход пути,
// подсказки и вопросы банка. Запуск: node webapp/_where_check.mjs
import { createRequire } from "node:module";
import { readFileSync } from "node:fs";
const N = createRequire(import.meta.url)("./where_data.js");
const win = {};
new Function("window", readFileSync(new URL("./quiz_data.js", import.meta.url), "utf8"))(win);
const bank = new Map(win.QUIZ_DATA.questions.map((q) => [q.id, q]));

let fails = 0;
const ok = (cond, msg) => { if (!cond) { console.log("  ✗ " + msg); fails++; } };
const near = (a, b, e = 0.02) => Math.abs(a - b) < e;

for (const [k, word] of Object.entries({ dr: /курсу и скорости/, ep: /конца вектора DR/, lop: /046/, tri: /стороны опасности/, cts: /Правее курса/ })) {
  const q = bank.get(N.Q[k]);
  ok(q && word.test(q.options[q.answer]), `${N.Q[k]}: есть в банке, ответ тот же, что учит шаг ${k}`);
}

N.SCENES.forEach((sc, i) => {
  const s = N.solve(sc), n = `сцена ${i + 1}`, h = sc.min / 60;
  ok(near(N.dist(sc.start, s.dr), sc.kn * h) && near(N.brg(sc.start, s.dr), sc.c, 0.1), `${n}: DR`);
  ok(near(N.dist(s.dr, s.ep), sc.drift * h) && near(N.brg(s.dr, s.ep), sc.set, 0.1), `${n}: EP`);
  ok(!N.placed(s, "ep", s.dr) && N.placed(s, "dr", s.dr) && N.placed(s, "ep", s.ep), `${n}: допуск не съедает течение`);
  for (const p of [s.dr, s.ep, s.fix, sc.start]) ok(p[0] > -0.4 && p[0] < 7.1 && p[1] > -2.35 && p[1] < 3.2, `${n}: точка на карте`);
  // каждый угол лежит на двух линиях пеленга
  s.tri.forEach((p, k) => ok(s.lops.filter((l) => Math.abs(N.diff(N.brg(p, l.m), l.t)) < 0.01).length === 2, `${n}: угол ${k + 1} на линиях`));
  const d = s.tri.map((p) => N.dist(p, s.rock));
  ok(d.indexOf(Math.min(...d)) === sc.near && N.dist(s.mid, s.rock) > Math.min(...d), `${n}: камень у нужного угла`);
  ok(N.dist(s.fix, s.ep) < 1, `${n}: место по пеленгам рядом с EP`);

  // E прибавляем, W вычитаем (как в q-331: истинный 040°, 6° W, магнитный 046°)
  const line = N.bearings(sc, s);
  ok(line.filter((x) => !x.e).length === 1 && N.D3(line[0].a) === N.D3(s.lops[0].t), `${n}: верная линия одна и она же на карте`);
  ok(new Set(line.map((x) => N.D3(x.a))).size === 3, `${n}: три разных варианта`);

  const good = [...Array(360).keys()].filter((a) => N.sail(sc, s, a).ok);
  ok(good.length >= 4 && good.length <= 16, `${n}: ширина верных курсов ${good.length}°`);
  ok(good.includes(Math.round(s.cts)) && N.sail(sc, s, Math.round(s.cts)).miss < 0.1, `${n}: расчётный курс доводит до порта`);
  ok(!good.includes(Math.round(s.way)), `${n}: прямо на порт не доводит`);
  for (let a = 0; a < 360; a++) {
    const turn = N.diff(s.cts, a);
    if (!good.includes(a) && Math.abs(turn) < 170) ok(N.missed(sc, s, a).includes(turn > 0 ? "правее" : "левее"), `${n}: подсказка при курсе ${a}`);
  }

  const from = { dr: sc.start, ep: s.dr };
  for (const k of ["dr", "ep"]) {
    const b = N.brg(from[k], s[k]), l = N.dist(from[k], s[k]);
    ok(/не то/.test(N.why(sc, s, k, N.go(from[k], b + 20, l))), `${n}/${k}: причина в направлении`);
    ok(/Длина/.test(N.why(sc, s, k, N.go(from[k], b, l / 2))), `${n}/${k}: причина в длине`);
    ok(N.answer(sc, s, k).includes(N.D3(b)), `${n}/${k}: ответ`);
  }
  ok(/куда течёт/.test(N.why(sc, s, "ep", N.go(s.dr, sc.set + 180, 1))), `${n}: течение наоборот`);
  ok(N.report(sc).map((r) => r[0]).join() === Object.keys(N.Q).join(), `${n}: разбор по всем шагам`);
});
if (fails) { console.log(`WHERE: ошибок ${fails}`); process.exit(1); }
console.log(`WHERE OK: ${N.SCENES.length} перехода, ${Object.keys(N.Q).length} вопросов`);
