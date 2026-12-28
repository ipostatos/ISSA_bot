// ===========================================================================
// SRS — интервальное повторение (FSRS-6) для тестов ISSA.
//
// Зачем: теория забывается. SRS возвращает вопрос ровно тогда, когда он вот-вот
// забудется. FSRS хранит для каждого вопроса стабильность памяти и сложность,
// поэтому трудные вопросы возвращаются чаще лёгких.
//
// Где хранится: localStorage (на устройстве; между устройствами состояние
// сводит sync.js). Ключ issa_srs_v1: { [qid]: {box,due,ts,s,d,reps,lapses} }.
//   box    — 0..5, ВЫЧИСЛЯЕТСЯ из интервала (для готовности, бейджей и старых
//            страниц из кэша); box ≥ 4 = интервал от 7 дней = «закреплено»;
//   due    — timestamp (мс), когда вопрос снова «созреет» для повтора;
//   ts     — timestamp (мс) последнего ответа; по нему же синхронизация решает,
//            чья запись свежее;
//   s      — стабильность, дни: через столько вероятность вспомнить падает до 90%;
//   d      — сложность вопроса, 1..10;
//   reps   — сколько ответов; lapses — сколько ошибок после первого ответа.
//
// Запись без s/d (Leitner до FSRS или старая страница из кэша) достраивается
// из box при чтении; due при этом НЕ меняется, иначе после обновления человек
// получил бы лавину повторов.
//
// Поведение: ошибка → повтор через 10 минут; верный ответ → через s дней, но
// не позже кануна экзамена, если дата задана. Невиданный вопрос «к повтору».
//
// API (window.SRS):
//   grade(qid, correct)      — записать результат ответа;
//   state(qid)               — запись или null;
//   isDue(qid, now?)         — пора ли повторять (или ещё не виден);
//   dueCount(allIds, now?)   — сколько из allIds пора повторить;
//   pickDue(allIds, n, now?) — до n вопросов к повтору (сильнее забытые первыми);
//   stats(allIds)            — сводка по коробкам (для прогресса);
//   retrievability(qid, now?) — вероятность вспомнить сейчас, 0..1, или null.
// Формулы сверены с ts-fsrs: webapp/_srs_check.mjs, _fsrs_vectors.json.
// ===========================================================================
(function (global) {
  "use strict";

  var KEY = "issa_srs_v1", EXAM_KEY = "issa_exam_date_v1";
  var MIN = 60 * 1000, HOUR = 60 * MIN, DAY = 24 * HOUR;
  // шкала Leitner: по ней вычисляется box и восстанавливаются старые записи
  var INTERVALS = [10 * MIN, 4 * HOUR, 1 * DAY, 3 * DAY, 7 * DAY, 21 * DAY];
  var AGAIN_STEP = 10 * MIN;
  // границы полей — те же, что в sync.js и api/merge.py
  var S_MIN = 0.001, S_MAX = 36500, N_MAX = 100000;

  // default_w FSRS-6
  var W = [0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722,
           0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425,
           0.0912, 0.0658, 0.1542];
  var FACTOR = Math.pow(0.9, -1 / W[20]) - 1;
  var AGAIN = 1, GOOD = 3, EASY = 4;

  // ── хранилище ───────────────────────────────────────────────────────────
  // Страницы спрашивают state() по каждому из сотен вопросов: разбираем JSON
  // заново, только если строка в localStorage изменилась (её пишет и sync.js).
  var memoRaw = null, memoMap = null;
  function load() {
    try {
      var raw = global.localStorage.getItem(KEY);
      if (!raw) return {};
      if (raw !== memoRaw) {
        var m = JSON.parse(raw);
        memoMap = (m && typeof m === "object" && !Array.isArray(m)) ? m : {};
        memoRaw = raw;
      }
      return memoMap;
    } catch (e) { return {}; }
  }
  function save(map) {
    memoRaw = memoMap = null;
    try { global.localStorage.setItem(KEY, JSON.stringify(map)); } catch (e) {}
  }

  // ── формулы FSRS-6 ──────────────────────────────────────────────────────
  function num(v) { return (typeof v === "number" && isFinite(v)) ? v : null; }
  function clamp(x, lo, hi) { return Math.min(Math.max(x, lo), hi); }
  function round4(x) { return Math.round(x * 1e4) / 1e4; }
  function recall(t, s) { return Math.pow(1 + FACTOR * t / s, -W[20]); }
  function initD(g) { return W[4] - Math.exp((g - 1) * W[5]) + 1; }

  function nextD(d, g) {
    var damped = d - W[6] * (g - 3) * (10 - d) / 9;
    return clamp(W[7] * initD(EASY) + (1 - W[7]) * damped, 1, 10);
  }
  function nextS(m, g) {
    var s = m.s, d = m.d;
    if (m.t < 1) {                                 // второй ответ за сутки
      var k = Math.pow(s, -W[19]) * Math.exp(W[17] * (g - 3 + W[18]));
      return s * (g >= GOOD ? Math.max(k, 1) : k);
    }
    var r = recall(m.t, s);
    if (g === AGAIN) {
      return Math.min(s / Math.exp(W[17] * W[18]),
        W[11] * Math.pow(d, -W[12]) * (Math.pow(s + 1, W[13]) - 1) * Math.exp((1 - r) * W[14]));
    }
    return s * (1 + Math.exp(W[8]) * (11 - d) * Math.pow(s, -W[9]) *
                (Math.exp((1 - r) * W[10]) - 1));
  }

  function boxFor(ms) {
    var box = 0;
    while (box < INTERVALS.length - 1 && INTERVALS[box + 1] <= ms) box++;
    return box;
  }

  function count(v, fallback) {
    v = num(v);
    return (v !== null && v >= 0 && v <= N_MAX && v === Math.floor(v)) ? v : fallback;
  }

  // Память о вопросе на момент now: {s, d, t — дней с ответа, reps, lapses}.
  // null — вопрос не виден. Без годных s/d достраиваем их из box.
  function memory(prev, now) {
    if (!prev || typeof prev !== "object") return null;
    var s = num(prev.s), d = num(prev.d), box = num(prev.box), last = num(prev.ts);
    if (box !== null) box = clamp(Math.floor(box), 0, 5);
    if (s === null || s < S_MIN || s > S_MAX || d === null || d < 1 || d > 10) {
      if (box === null) return null;
      s = INTERVALS[box] / DAY;
      d = clamp(initD(box ? GOOD : AGAIN), 1, 10);
    }
    if (last === null) {
      var due = num(prev.due);
      last = due === null ? now : due - (box === null ? s * DAY : INTERVALS[box]);
    }
    return { s: s, d: d, t: Math.max(0, (now - last) / DAY),   // часы могли уйти назад
             reps: count(prev.reps, box || 0), lapses: count(prev.lapses, 0) };
  }

  // Канун экзамена: 00:00 местного времени дня перед ним. null — даты нет.
  function examEve(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || "");
    if (!m) return null;
    var y = +m[1], mo = +m[2] - 1, d = +m[3], day = new Date(y, mo, d);
    if (day.getMonth() !== mo || day.getDate() !== d) return null;   // 31 февраля
    return new Date(y, mo, d - 1).getTime();
  }

  // Чистое ядро: запись до ответа → запись после.
  function nextState(prev, correct, now, opts) {
    var g = correct ? GOOD : AGAIN, m = memory(prev, now);
    var s = round4(clamp(m ? nextS(m, g) : W[g - 1], S_MIN, S_MAX));
    var d = round4(m ? nextD(m.d, g) : clamp(initD(g), 1, 10));
    var gap = correct ? Math.max(s * DAY, AGAIN_STEP) : AGAIN_STEP;
    var due = Math.round(now + gap);
    var eve = examEve(opts && opts.examDate);
    if (eve !== null && eve > now && due > eve) due = eve;
    return {
      box: correct ? boxFor(s * DAY) : 0, due: due, ts: now, s: s, d: d,
      reps: Math.min((m ? m.reps : 0) + 1, N_MAX),
      lapses: Math.min((m ? m.lapses : 0) + (!correct && m && m.reps > 0 ? 1 : 0), N_MAX),
    };
  }

  // Запись для чтения: нормализованная копия или null, если вопрос не виден.
  function view(rec, now) {
    var m = memory(rec, now);
    if (!m) return null;
    var box = num(rec.box), out = {
      box: box === null ? boxFor(m.s * DAY) : clamp(Math.floor(box), 0, 5),
      due: num(rec.due) || 0,                      // срок потерян → пора
    };
    if (num(rec.ts) !== null) out.ts = rec.ts;
    out.s = m.s; out.d = m.d; out.reps = m.reps; out.lapses = m.lapses;
    return out;
  }

  var SRS = {
    INTERVALS: INTERVALS,
    W: W,
    nextState: nextState,           // чистое ядро — для тестов
    memory: memory,
    boxFor: boxFor,

    grade: function (qid, correct, now) {
      now = now || Date.now();
      var exam = null;
      try { exam = global.localStorage.getItem(EXAM_KEY); } catch (e) {}
      var map = load();
      map[qid] = nextState(map[qid], correct, now, { examDate: exam });
      save(map);
      return map[qid];
    },

    state: function (qid) { return view(load()[qid], Date.now()); },

    retrievability: function (qid, now) {
      var m = memory(load()[qid], now || Date.now());
      return m ? recall(m.t, m.s) : null;
    },

    // «Пора» = срок прошёл; невиданный вопрос тоже считаем «к изучению».
    isDue: function (qid, now) { return SRS.dueCount([qid], now) === 1; },

    dueCount: function (allIds, now) {
      now = now || Date.now();
      var map = load(), n = 0;
      for (var i = 0; i < allIds.length; i++) {
        var s = view(map[allIds[i]], now);
        if (!s || s.due <= now) n++;
      }
      return n;
    },

    // До n вопросов к повтору: сначала те, что сильнее забыты (меньше
    // вероятность вспомнить); невиданные — в конце, чтобы не топить повтор.
    pickDue: function (allIds, n, now) {
      now = now || Date.now();
      var map = load(), seen = [], fresh = [];
      for (var i = 0; i < allIds.length; i++) {
        var id = allIds[i], m = memory(map[id], now);
        if (!m) fresh.push(id);
        else if ((num(map[id].due) || 0) <= now) seen.push({ id: id, r: recall(m.t, m.s) });
      }
      seen.sort(function (a, b) { return a.r - b.r; });
      var ids = seen.map(function (x) { return x.id; }).concat(fresh);
      return n ? ids.slice(0, n) : ids;
    },

    // Сводка по коробкам — для индикаторов прогресса.
    stats: function (allIds) {
      var map = load(), now = Date.now();
      var boxes = [0, 0, 0, 0, 0, 0], learned = 0, started = 0;
      for (var i = 0; i < allIds.length; i++) {
        var s = view(map[allIds[i]], now);
        if (!s) continue;
        started++;
        boxes[s.box]++;
        if (s.box >= 4) learned++;      // box 4-5 ≈ «закреплено»
      }
      return { total: allIds.length, started: started, learned: learned, boxes: boxes };
    },

    reset: function () { save({}); },
  };

  global.SRS = SRS;
  if (typeof module !== "undefined" && module.exports) module.exports = SRS;
})(typeof window !== "undefined" ? window : globalThis);
