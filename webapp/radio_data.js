// Тренажёр «Вызов по рации» (radio.html): какой сигнал, какая кнопка, порядок
// голосового вызова и ответ берегу. Сторож: _radio_check.mjs. Озвучка из тех же
// текстов: build_radio_voice.mjs пишет webapp/radio/*.mp3.
//
// Порядок частей: шаблоны images/src_mayday.png и src_panpan.png, вопрос q-248,
// памятка gov.uk «GMDSS VHF DSC procedures for small boat users».
// q — вопрос банка, в чьё повторение (SRS) идёт первая попытка.
(function (global) {
"use strict";
const YACHT = "ALBATROS", MMSI = "261 000 000", POS = "54°28′ N 018°58′ E", CREW = 5;
const HOLD = 3000;                       // мс: сколько держать DISTRESS
const SIGNALS = [["MAYDAY", "бедствие"], ["PAN-PAN", "срочность"], ["SÉCURITÉ", "безопасность"]];
const SCENES = [
  { sig: "MAYDAY", q: "vhf-src-001", name: "Пожар", text: "Горит моторный отсек. Огнетушитель пуст, огонь идёт в каюту.", why: "огонь не остановить, жизнь людей под угрозой прямо сейчас.", what: "FIRE ON BOARD", help: "I REQUIRE IMMEDIATE ASSISTANCE" },
  { sig: "PAN-PAN", q: "q-456", name: "Отказ мотора", text: "Мотор не заводится, ветра нет. До берега 7 миль, море спокойное, все здоровы.", why: "нужна помощь, но жизни людей сейчас ничего не угрожает.", what: "ENGINE FAILURE, DRIFTING", help: "I REQUIRE A TOW" },
  { sig: "MAYDAY", q: "vhf-src-021", name: "Пробоина", text: "Пробоина. Помпа не справляется, вода выше пайолов и быстро прибывает.", why: "яхта тонет, это прямая угроза жизни.", what: "TAKING WATER, SINKING", help: "I REQUIRE IMMEDIATE ASSISTANCE" },
  { sig: "PAN-PAN", q: "vhf-src-022", name: "Травма", text: "Матрос сломал руку. Он в сознании, крови нет, но до порта ещё 5 часов.", why: "человеку нужна помощь, но жизнь вне опасности. Если станет хуже, переходите на MAYDAY.", what: "CREW MEMBER, BROKEN ARM", help: "I REQUIRE MEDICAL ADVICE" },
];
const DSC_Q = "vhf-src-011", ORDER_Q = "q-248", AGAIN_Q = "vhf-src-018", OUT_Q = "vhf-src-013";   // DSC и порядок только при MAYDAY

const BAD = {
  securite: "SÉCURITÉ предупреждает других: шторм, бревно в воде. Помощь так не просят.",
  tooHigh: "MAYDAY только при прямой угрозе жизни или судну. Здесь её пока нет.",
  tooLow: "PAN-PAN слабее, чем нужно: здесь прямая угроза жизни.",
  urgency: "Urgency это срочность. При бедствии нужна красная кнопка: она пошлёт ваше место и номер.",
  falseAlert: "Ушёл ложный сигнал бедствия. По-настоящему его сразу отменяют голосом на 16-м.",
  out: "OUT значит «конец связи, ответа не жду». А вы ждёте ответа.",
};
function wrongSignal(sc, s) { return s === sc.sig ? "" : s === "SÉCURITÉ" ? BAD.securite : s === "MAYDAY" ? BAD.tooHigh : BAD.tooLow; }

// части вызова по порядку; помощь и число людей можно поменять местами
function parts(sc) {
  const may = sc.sig === "MAYDAY";
  return [
    { id: "sig", t: may ? "MAYDAY ×3" : "PAN-PAN ×3", r: "сигнал" },
    ...(may ? [] : [{ id: "all", t: "ALL STATIONS ×3", r: "кому" }]),
    { id: "who", t: "THIS IS " + YACHT + " ×3, MMSI", r: "кто" },
    ...(may ? [{ id: "again", t: "MAYDAY " + YACHT, r: "ещё раз" }] : []),
    { id: "pos", t: "MY POSITION IS " + POS, r: "где" },
    { id: "what", t: sc.what, r: "что" },
    { id: "help", t: sc.help, r: "помощь" },
    { id: "pob", t: CREW + " PERSONS ON BOARD", r: "сколько" },
    { id: "over", t: "OVER", r: "приём" },
  ];
}
const HINT = {
  sig: "Начните с сигнала, три раза: его услышат даже сквозь помехи.",
  all: "Сначала скажите, кому вызов: всем станциям.",
  who: "Теперь назовите себя, три раза.",
  again: "Само сообщение начинается снова с MAYDAY и названия судна.",
  pos: "Сначала место. Если связь оборвётся, вас хотя бы найдут.",
  what: "Теперь скажите, что случилось.",
  help: "Осталось сказать, какая помощь нужна и сколько вас.",
  pob: "Осталось сказать, какая помощь нужна и сколько вас.",
  over: "В конце слово, после которого ждут ответа.",
};
function canSay(list, said, id) {
  const next = list[said.length].id;
  if (id === next) return true;
  return (id === "pob" && next === "help") || (id === "help" && next === "pob") || (said.includes("pob") && !said.includes("help") && id === "help");
}
function need(list, said) { return list.find((p) => !said.includes(p.id)); }
const AIR = [
  { q: "Прошло 15 секунд, никто не ответил. Что делаете?", a: [
    { t: "Повторить весь вызов на 16-м", ok: 1 },
    { t: "Перейти на 72-й и вызвать там", e: "Бедствие и срочность слушают на 16-м. На 72-м вас могут не услышать." },
    { t: "Выключить рацию, беречь батарею", e: "Тогда вы не услышите ответ. Рация остаётся включённой на 16-м." } ] },
  { q: "Береговая станция просит повторить место. Что отвечаете?", a: [
    { t: "MY POSITION IS " + POS + ", OVER", ok: 1 },
    { t: "ROGER, OUT", e: "SAY AGAIN значит «повторите». А после OUT связь закончена." },
    { t: "WILCO, OVER", e: "WILCO значит «понял, выполню», но места станция так и не узнала." } ] },
];
function reply(sc) {
  const may = sc.sig === "MAYDAY";
  return (may ? "MAYDAY " : "") + YACHT + ", THIS IS COASTGUARD. " + (may ? "RECEIVED MAYDAY. " : "") + "SAY AGAIN YOUR POSITION. OVER";
}

// ── озвучка: тот же вызов словами, цифры по одной ──
const DIGIT = ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];
const digits = (s) => s.replace(/\D/g, "").split("").map((d) => DIGIT[d]).join(" ");
const x3 = (w) => w + ", " + w + ", " + w + ". ";
function speech(sc) {
  const [la, lam, lo, lom] = POS.match(/\d+/g), name = "Albatross";
  const low = (t) => t.charAt(0) + t.slice(1).toLowerCase().replace(/\bi\b/g, "I");
  const say = {
    sig: x3(sc.sig === "MAYDAY" ? "Mayday" : "Pan-pan"), all: x3("All stations"),
    who: "This is " + x3(name) + "M M S I, " + digits(MMSI) + ". ", again: "Mayday, " + name + ". ",
    pos: "My position is, " + digits(la) + " degrees, " + digits(lam) + " minutes north. " + digits(lo) + " degrees, " + digits(lom) + " minutes east. ",
    what: low(sc.what) + ". ", help: low(sc.help) + ". ", pob: DIGIT[CREW].replace(/^./, (c) => c.toUpperCase()) + " persons on board. ", over: "Over.",
  };
  return parts(sc).map((p) => say[p.id]).join("").trim();
}
function replySpeech(sc) {
  const may = sc.sig === "MAYDAY";
  return (may ? "Mayday, " : "") + "Albatross. This is Coastguard. " + (may ? "Received Mayday. " : "") + "Say again your position. Over.";
}
// имя файла → { голос, текст }
function voices() {
  const out = {};
  SCENES.forEach((sc, i) => { out["call-" + (i + 1)] = { who: "yacht", text: speech(sc) }; });
  for (const sc of SCENES) out[replyFile(sc)] = { who: "coast", text: replySpeech(sc) };
  return out;
}
const callFile = (i) => "call-" + (i + 1);
const replyFile = (sc) => (sc.sig === "MAYDAY" ? "coast-mayday" : "coast-panpan");

const api = { YACHT, MMSI, POS, CREW, HOLD, SIGNALS, SCENES, DSC_Q, ORDER_Q, AGAIN_Q, OUT_Q, BAD, HINT, AIR, wrongSignal, parts, canSay, need, reply, voices, callFile, replyFile };
if (typeof module !== "undefined" && module.exports) module.exports = api;
global.RADIO = api;
})(typeof window !== "undefined" ? window : globalThis);
