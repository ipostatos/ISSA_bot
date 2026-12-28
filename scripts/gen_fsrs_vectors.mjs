// Генератор золотых векторов FSRS-6 для webapp/_srs_check.mjs (одноразовый).
//
// Эталон: ts-fsrs, независимая реализация. В репозиторий она не ставится:
//   mkdir /tmp/fsrs && cd /tmp/fsrs && npm i ts-fsrs@5   (точная версия: в шапке файла векторов)
//   node scripts/gen_fsrs_vectors.mjs /tmp/fsrs/node_modules/ts-fsrs
//
// s и d после каждого шага округляются до 4 знаков и подаются дальше уже
// округлёнными: ровно так их хранит srs.js.
import { createRequire } from "module";
import { readFileSync, writeFileSync } from "fs";
import { resolve } from "path";

const dir = resolve(process.argv[2] || "");
const { FSRSAlgorithm, default_w } = createRequire(import.meta.url)(dir);
const version = JSON.parse(readFileSync(resolve(dir, "package.json"), "utf8")).version;
const algo = new FSRSAlgorithm({ enable_short_term: true, w: default_w, request_retention: 0.9 });

// шаг: [прошло дней, оценка]; 1 = неверно (Again), 3 = верно (Good)
const cases = {
  "новый верно": [[0, 3]],
  "новый неверно": [[0, 1]],
  "верно по расписанию": [[0, 3], [2, 3], [5, 3], [15, 3], [40, 3]],
  "ошибка, потом верно": [[0, 1], [1, 3], [3, 3], [10, 3]],
  "ошибка после долгой памяти": [[0, 3], [3, 3], [12, 3], [50, 3], [120, 1], [1, 3]],
  "два верных в один день": [[0, 3], [0.01, 3]],
  "ошибка и верно в один день": [[0, 1], [0.01, 3], [0.02, 3]],
  "верно и ошибка в один день": [[0, 3], [0.01, 1]],
  "серия ошибок": [[0, 1], [1, 1], [1, 1], [2, 1], [1, 1]],
  "год без повтора, верно": [[0, 3], [2, 3], [365, 3]],
  "год без повтора, неверно": [[0, 3], [2, 3], [365, 1]],
  "раньше срока": [[0, 3], [1, 3], [1, 3], [1, 3]],
  "просрочка": [[0, 3], [20, 3], [90, 3]],
  "чередование": [[0, 3], [2, 1], [1, 3], [4, 1], [1, 3], [6, 3]],
};
const r4 = x => Math.round(x * 1e4) / 1e4;
const out = { source: `ts-fsrs ${version}, FSRS-6 default_w, retention 0.9`, w: [...default_w], cases: [] };
for (const [name, steps] of Object.entries(cases)) {
  let mem = null;
  out.cases.push({ name, steps: steps.map(([t, g]) => {
    // меньше суток = «тот же день»; эталон узнаёт его только по t === 0
    const n = algo.next_state(mem, t < 1 ? 0 : t, g);
    mem = { stability: r4(n.stability), difficulty: r4(n.difficulty) };
    return { t, g, s: mem.stability, d: mem.difficulty };
  }) });
}
writeFileSync(new URL("../webapp/_fsrs_vectors.json", import.meta.url), JSON.stringify(out, null, 1) + "\n");
console.log(`OK: ${out.cases.length} сценариев, ${out.source}`);
