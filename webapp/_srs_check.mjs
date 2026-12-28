// Проверка ядра повторений (FSRS-6): золотые векторы ts-fsrs, миграция Leitner,
// ограничение датой экзамена, битые записи, dueCount/pickDue/stats.
// Запуск: node webapp/_srs_check.mjs
import { readFileSync } from "fs";

const read = f => readFileSync(new URL(f, import.meta.url), "utf8");
const src = read("./srs.js");
const vectors = JSON.parse(read("./_fsrs_vectors.json"));

// srs.js в подменённом окружении с фейковым localStorage
const store = {};
const fakeWindow = {
  localStorage: {
    getItem: k => (k in store ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; },
  },
};
const mod = { exports: {} };
new Function("window", "module", "globalThis", src)(fakeWindow, mod, fakeWindow);
const SRS = fakeWindow.SRS;
const KEY = "issa_srs_v1", EXAM = "issa_exam_date_v1";
const put = map => { store[KEY] = JSON.stringify(map); };

let fails = 0;
const ok = (cond, msg) => {
  if (!cond) { console.log(`  ✗ ${msg}`); fails++; } else console.log(`  ✓ ${msg}`);
};
const eq = (got, exp, msg) => {
  const g = JSON.stringify(got), e = JSON.stringify(exp);
  ok(g === e, g === e ? msg : `${msg}: ожидали ${e}, получили ${g}`);
};
const near = (a, b, tol, msg) => ok(Math.abs(a - b) <= tol, `${msg} (${a} ~ ${b})`);
const sane = r => [r.s, r.d, r.due, r.reps, r.lapses].every(Number.isFinite)
  && r.s >= 0.001 && r.s <= 36500 && r.d >= 1 && r.d <= 10 && r.box >= 0 && r.box <= 5;

const MIN = 60_000, DAY = 86_400_000;
const T0 = new Date(2026, 5, 10, 12, 0, 0).getTime();   // 10.06.2026, полдень местного
const I = SRS.INTERVALS;

// 1. золотые векторы: весь путь ответов через nextState
eq(SRS.W, vectors.w, "веса = default_w эталона");
for (const c of vectors.cases) {
  let rec, now = T0, bad = "";
  for (const [i, st] of c.steps.entries()) {
    now += st.t * DAY;
    rec = SRS.nextState(rec, st.g === 3, now);
    if (Math.abs(rec.s - st.s) > 1e-4 || Math.abs(rec.d - st.d) > 1e-4)
      bad += ` шаг ${i}: s ${rec.s}/${st.s}, d ${rec.d}/${st.d};`;
  }
  ok(!bad, `вектор «${c.name}»${bad}`);
}

// 2. сроки и счётчики
const good = SRS.nextState(undefined, true, T0), bad = SRS.nextState(undefined, false, T0);
near((good.due - T0) / DAY, 2.3065, 1e-4, "новый+верно → повтор через 2,3 суток");
eq(bad.due - T0, 10 * MIN, "новый+ошибка → повтор через 10 минут");
eq([good.reps, good.lapses, bad.reps, bad.lapses], [1, 0, 1, 0], "первый ответ: reps 1, lapses 0");
const lapse = SRS.nextState({ ...good }, false, T0 + 3 * DAY);
eq([lapse.reps, lapse.lapses, lapse.due - T0 - 3 * DAY, lapse.box], [2, 1, 10 * MIN, 0],
   "ошибка после верного: lapses растёт, 10 минут, box 0");
ok(Number.isInteger(good.due), "due целое (сервер хранит целые мс)");
eq(Object.keys(good), ["box", "due", "ts", "s", "d", "reps", "lapses"], "состав записи");

// 3. box из интервала
eq([5 * MIN, 10 * MIN, 4 * 60 * MIN, DAY, 3 * DAY, 7 * DAY, 21 * DAY, 900 * DAY].map(SRS.boxFor),
   [0, 0, 1, 2, 3, 4, 5, 5], "boxFor по шкале Leitner, монотонна");

// 4. миграция записей Leitner: due не меняется
for (let box = 0; box <= 5; box++) {
  const due = T0 + 12345, prev = { box, due, ts: due - I[box] };
  put({ q: prev });
  const s = SRS.state("q"), m = SRS.memory(prev, T0);
  near(m.s, I[box] / DAY, 1e-4, `миграция box ${box}: s = интервал коробки`);
  near(m.d, box ? good.d : bad.d, 1e-4, `миграция box ${box}: d по правилу`);
  eq([s.due, s.box, s.reps, s.lapses], [due, box, box, 0], `миграция box ${box}: due и box прежние`);
}
near(SRS.memory({ box: 3, due: T0 }, T0).t, 3, 1e-9, "миграция без ts: последний ответ = due − интервал");

// 5. дата экзамена
const strong = { box: 5, due: T0, ts: T0 - 40 * DAY, s: 40, d: 5, reps: 5, lapses: 0 };
const free = SRS.nextState(strong, true, T0);
ok(free.due - T0 > 40 * DAY, "без экзамена интервал длинный");
const cap = d => SRS.nextState(strong, true, T0, { examDate: d }).due;
eq(cap("2026-06-20"), new Date(2026, 5, 19).getTime(), "экзамен через 10 дней → повтор накануне в 00:00");
eq(SRS.nextState(strong, true, T0, { examDate: "2026-06-20" }).s, free.s, "ограничен только due, s честная");
eq(cap("2026-06-11"), free.due, "экзамен завтра → без ограничения");
eq(cap("2026-01-01"), free.due, "дата в прошлом → без ограничения");
eq(["15.08", "", null, "2026-13-45", "2026-02-31"].map(cap), Array(5).fill(free.due), "мусорная дата → без ограничения");
eq(SRS.nextState(undefined, false, T0, { examDate: "2026-06-20" }).due, bad.due, "короткий повтор экзаменом не сдвигается");

// 6. часы назад, битые записи, год без повтора
ok(sane(SRS.nextState({ ...strong, ts: T0 + 60 * MIN }, true, T0)), "ts в будущем → всё конечно");
ok(sane(SRS.nextState({ ...strong, ts: T0 + 60 * MIN }, false, T0)), "ts в будущем, ошибка → всё конечно");
const broken = { box: 2, due: 5, ts: 1, s: "x", d: 50 };
near(SRS.memory(broken, T0).s, 1, 1e-9, "битые s/d → восстановлены из box");
ok(sane(SRS.nextState(broken, true, T0)), "ответ на битую запись → всё конечно");
eq([SRS.memory({ due: 5 }, T0), SRS.memory(null, T0), SRS.memory("x", T0)], [null, null, null], "без box и s → невиданный");
put({ a: { box: 1, due: null }, b: { due: 7 }, c: null, d: broken });
eq(["a", "b", "c", "d"].map(q => SRS.isDue(q, T0)), [true, true, true, true], "битые записи → пора, без падения");
eq([SRS.state("b"), SRS.state("c")], [null, null], "state битой записи без box → null");
eq(SRS.stats(["a", "b", "c", "d"]).started, 2, "stats не падает на битых записях");
eq(SRS.pickDue(["a", "b", "c", "d"], 0, T0).length, 4, "pickDue не падает на битых записях");
for (const r of [true, false])
  ok(sane(SRS.nextState({ ...strong, s: 30, ts: T0 - 365 * DAY }, r, T0)), `год без повтора, ${r ? "верно" : "ошибка"} → в границах`);
ok(sane(SRS.nextState({ ...strong, s: 36500, d: 1, ts: T0 - 9000 * DAY }, true, T0)), "потолок стабильности держится");
store[KEY] = "не json"; eq(SRS.state("q"), null, "мусор вместо хранилища → пусто");
store[KEY] = "[]"; ok(SRS.grade("q", true, T0) && SRS.state("q"), "массив вместо хранилища → ответ сохраняется");

// 7. хранилище, isDue, dueCount
SRS.reset();
SRS.grade("q1", true, T0);
eq(SRS.state("q1"), good, "grade сохраняет запись");
eq(SRS.isDue("new-q", T0), true, "невиданный → пора");
eq(SRS.isDue("q1", T0), false, "только что отвеченный → не пора");
eq(SRS.isDue("q1", good.due + 1), true, "после интервала → снова пора");
eq(SRS.dueCount(["q1", "q2", "q3"], T0), 2, "dueCount = невиданные + просроченные");
store[EXAM] = "2026-06-12"; SRS.grade("q9", true, T0);
eq(SRS.state("q9").due, new Date(2026, 5, 11).getTime(), "grade берёт дату экзамена с устройства");
delete store[EXAM];
// запись другим кодом (sync.js пишет localStorage напрямую) видна сразу
put({ z: { box: 4, due: T0 + DAY, ts: T0 } });
eq([SRS.state("z").box, SRS.state("q1")], [4, null], "чужая запись в localStorage видна сразу");
const got = SRS.state("z"); got.box = 0; eq(SRS.state("z").box, 4, "изменение ответа state() не портит хранилище");

// 8. вероятность вспомнить и порядок повторения
put({
  strong: { box: 5, due: T0 - 1, ts: T0 - 30 * DAY, s: 30, d: 5, reps: 3, lapses: 0 },
  weak: { box: 2, due: T0 - 1, ts: T0 - 30 * DAY, s: 1, d: 5, reps: 3, lapses: 1 },
  mid: { box: 3, due: T0 - 1, ts: T0 - 30 * DAY, s: 5, d: 5, reps: 3, lapses: 0 },
  later: { box: 3, due: T0 + DAY, ts: T0, s: 5, d: 5, reps: 3, lapses: 0 },
});
near(SRS.retrievability("strong", T0), 0.9, 1e-9, "R в срок = 0,9");
eq(SRS.retrievability("new", T0), null, "R невиданного = null");
eq(SRS.pickDue(["new", "strong", "later", "mid", "weak"], 0, T0), ["weak", "mid", "strong", "new"],
   "pickDue: сильнее забытое первым, невиданные в конце, ранние не берём");
eq(SRS.pickDue(["new", "strong", "mid", "weak"], 2, T0), ["weak", "mid"], "pickDue: не больше n");
const st = SRS.stats(["strong", "weak", "mid", "new"]);
eq([st.total, st.started, st.learned, st.boxes], [4, 3, 1, [0, 0, 1, 1, 0, 1]], "stats: закреплено = box ≥ 4");

if (fails) { console.log(`\nSRS CHECK: ${fails} провал(ов)`); process.exit(1); }
console.log("\nSRS CHECK OK");
