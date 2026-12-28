// Сетка активности: каждый календарный день ровно один раз, недели с понедельника,
// число недель по ширине карточки. Запуск: node webapp/_heatmap_check.mjs
process.env.TZ = "Europe/Warsaw";              // есть перевод часов
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const RealDate = Date;
const src = readFileSync(new URL("./heatmap.js", import.meta.url), "utf8");

function render(today, width, days = {}) {
  class FakeDate extends RealDate {
    constructor(...a) { a.length ? super(...a) : super(today + "T12:00:00"); }
  }
  const attrs = {};
  const el = { clientWidth: width, innerHTML: "", querySelector: () => null,
    setAttribute: (k, v) => { attrs[k] = String(v); }, getAttribute: k => attrs[k] };
  const win = { Progress: { days: () => days },
    document: { getElementById: () => ({}) } };
  new Function("window", "Date", src)(win, FakeDate);
  win.Heatmap.render(el);
  return { html: el.innerHTML, weeks: win.Heatmap.weeksFor(width),
    dates: [...el.innerHTML.matchAll(/title="(\d{4}-\d\d-\d\d)/g)].map(m => m[1]) };
}

// понедельник, воскресенье, дни перевода часов и после них
for (const today of ["2026-12-28", "2026-12-27", "2026-10-25", "2026-10-26", "2026-03-29", "2026-03-30"]) {
  for (const width of [254, 324, 726]) {
    const r = render(today, width), where = `${today} ширина ${width}`;
    assert.equal(new Set(r.dates).size, r.dates.length, where + ": день нарисован дважды");
    assert.equal(r.dates.at(-1), today, where + ": последний день не сегодня");
    assert.equal(new RealDate(r.dates[0] + "T12:00").getDay(), 1, where + ": первая строка не понедельник");
    const span = Math.round((new RealDate(today + "T12:00Z") - new RealDate(r.dates[0] + "T12:00Z")) / 864e5) + 1;
    assert.equal(r.dates.length, span, where + ": пропущен день");
    assert.equal((r.html.match(/class="hm-col"/g) || []).length, r.weeks, where + ": число недель");
  }
}
const w = render("2026-12-28", 324).weeks, pad = render("2026-12-28", 726).weeks;
assert.equal(w, 18); assert.ok(pad > 26 && pad <= 52, "на планшете сетка шире: " + pad);
assert.match(render("2026-12-28", 324, { "2026-12-28": 7 }).html, /l2" title="2026-12-28: 7"/);
console.log("heatmap: ok (недель: телефон " + w + ", планшет " + pad + ")");
