// Проверка тренажёра «Вызов по рации» (webapp/radio_data.js): порядок вызова,
// вопросы банка, подсказки и то, что озвучка сделана из нынешних текстов.
// Запуск: node webapp/_radio_check.mjs
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
const R = createRequire(import.meta.url)("./radio_data.js");
const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
const win = {};
new Function("window", read("./quiz_data.js"))(win);
const bank = new Map(win.QUIZ_DATA.questions.map((q) => [q.id, q]));

let fails = 0;
const ok = (cond, msg) => { if (!cond) { console.log("  ✗ " + msg); fails++; } };

const qs = [...R.SCENES.map((s) => s.q), R.DSC_Q, R.ORDER_Q, R.AGAIN_Q, R.OUT_Q];
ok(new Set(qs).size === 8, "засчитываются восемь разных вопросов");
for (const q of qs) ok(bank.has(q), `вопрос ${q} есть в банке`);
// верный сигнал сцены = верный ответ её вопроса
const plain = (s) => s.toUpperCase().replace(/[^A-Z]/g, "");
for (const s of R.SCENES) {
  const q = bank.get(s.q);
  ok(plain(q.options[q.answer]) === plain(s.sig), `${s.name}: ответ ${s.q} совпадает с ${s.sig}`);
  ok(R.SIGNALS.filter(([x]) => !R.wrongSignal(s, x)).length === 1, `${s.name}: верный сигнал один`);
}

const ORDER = { MAYDAY: "sig who again pos what help pob over", "PAN-PAN": "sig all who pos what help pob over" };
for (const s of R.SCENES) {
  const list = R.parts(s), ids = list.map((p) => p.id);
  ok(ids.join(" ") === ORDER[s.sig], `${s.name}: порядок частей`);
  for (const p of list) ok(p.t && p.r && R.HINT[p.id], `${s.name}/${p.id}: текст и подсказка`);
  // жадная сборка: на каждом шаге есть верный ход, до конца доходим, OVER последний
  const orders = new Set();
  const walk = (said) => {
    if (said.length === list.length) return void orders.add(said.join(" "));
    const can = ids.filter((id) => !said.includes(id) && R.canSay(list, said, id));
    ok(can.length > 0, `${s.name}: тупик после ${said.join(" ")}`);
    ok(can.includes(R.need(list, said).id), `${s.name}: подсказка ведёт к верной части`);
    for (const id of can) walk([...said, id]);
  };
  walk([]);
  ok(orders.size === 2 && [...orders].every((o) => o.endsWith(" over")), `${s.name}: два верных порядка, получено ${orders.size}`);
}
for (const a of R.AIR) ok(a.a.filter((x) => x.ok).length === 1 && a.a.every((x) => x.ok || x.e), "у ответа один верный вариант и пояснения к остальным");

const index = JSON.parse(read("./radio/index.json")), voices = R.voices();
ok(Object.keys(index).sort().join() === Object.keys(voices).sort().join(), "набор файлов озвучки");
for (const [name, v] of Object.entries(voices)) {
  ok(index[name] === createHash("sha1").update(v.text).digest("hex"), `${name}: текст изменился, запустите build_radio_voice.mjs`);
  ok(statSync(new URL(`./radio/${name}.mp3`, import.meta.url)).size > 10000, `${name}.mp3 на месте`);
  ok(read("../deploy/smoke.sh").includes(`radio/${name}.mp3`), `${name}.mp3 в смоуке деплоя`);
}
if (fails) { console.log(`RADIO: ошибок ${fails}`); process.exit(1); }
console.log("RADIO OK: 4 сцены, 8 вопросов, 6 записей");
