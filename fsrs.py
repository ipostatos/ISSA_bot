"""FSRS-6 на Python: те же расчёты, что в webapp/srs.js, для ответов в чате.

Меняешь формулы здесь — меняй и там: обе стороны сверяются с одним файлом
эталонных векторов webapp/_fsrs_vectors.json (test_daily.py, _srs_check.mjs).
Дату экзамена бот не знает (она хранится только на устройстве), поэтому
ограничения «не позже кануна» здесь нет.
"""
from __future__ import annotations

import math
import random

MIN = 60_000
DAY = 86_400_000
INTERVALS = (10 * MIN, 240 * MIN, DAY, 3 * DAY, 7 * DAY, 21 * DAY)
AGAIN_STEP = 10 * MIN
S_MIN, S_MAX, N_MAX = 0.001, 36500, 100_000
W = (0.212, 1.2931, 2.3065, 8.2956, 6.4133, 0.8334, 3.0194, 0.001, 1.8722,
     0.1666, 0.796, 1.4835, 0.0614, 0.2629, 1.6483, 0.6014, 1.8729, 0.5425,
     0.0912, 0.0658, 0.1542)
FACTOR = 0.9 ** (-1 / W[20]) - 1
AGAIN, GOOD, EASY = 1, 3, 4


def _num(v):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v):
        return None
    return v


def _clamp(x, lo, hi):
    return min(max(x, lo), hi)


def _init_d(g):
    return W[4] - math.exp((g - 1) * W[5]) + 1


def recall(t: float, s: float) -> float:
    """Вероятность вспомнить через t дней при стабильности s."""
    return (1 + FACTOR * t / s) ** -W[20]


def box_for(ms: float) -> int:
    return max(i for i, v in enumerate(INTERVALS) if i == 0 or v <= ms)


def memory(prev, now: int) -> dict | None:
    """Память о вопросе; запись без годных s/d достраивается из box."""
    if not isinstance(prev, dict):
        return None
    s, d, box, last = (_num(prev.get(k)) for k in ("s", "d", "box", "ts"))
    if box is not None:
        box = _clamp(int(box), 0, 5)
    if s is None or not S_MIN <= s <= S_MAX or d is None or not 1 <= d <= 10:
        if box is None:
            return None
        s = INTERVALS[box] / DAY
        d = _clamp(_init_d(GOOD if box else AGAIN), 1, 10)
    if last is None:
        due = _num(prev.get("due"))
        last = now if due is None else due - (s * DAY if box is None else INTERVALS[box])

    def count(key, fallback):
        v = _num(prev.get(key))
        return int(v) if v is not None and 0 <= v <= N_MAX and v == int(v) else fallback
    return {"s": s, "d": d, "t": max(0, (now - last) / DAY),
            "reps": count("reps", box or 0), "lapses": count("lapses", 0)}


def _next_s(m, g):
    s, d = m["s"], m["d"]
    if m["t"] < 1:                                   # второй ответ за сутки
        k = s ** -W[19] * math.exp(W[17] * (g - 3 + W[18]))
        return s * (max(k, 1) if g >= GOOD else k)
    r = recall(m["t"], s)
    if g == AGAIN:
        return min(s / math.exp(W[17] * W[18]),
                   W[11] * d ** -W[12] * ((s + 1) ** W[13] - 1) * math.exp((1 - r) * W[14]))
    return s * (1 + math.exp(W[8]) * (11 - d) * s ** -W[9] * (math.exp((1 - r) * W[10]) - 1))


def _next_d(d, g):
    damped = d - W[6] * (g - 3) * (10 - d) / 9
    return _clamp(W[7] * _init_d(EASY) + (1 - W[7]) * damped, 1, 10)


def next_state(prev, correct: bool, now: int) -> dict:
    """Запись issa_srs_v1 до ответа → запись после."""
    g, m = (GOOD if correct else AGAIN), memory(prev, now)
    s = round(_clamp(_next_s(m, g) if m else W[g - 1], S_MIN, S_MAX), 4)
    d = round(_next_d(m["d"], g) if m else _clamp(_init_d(g), 1, 10), 4)
    gap = max(s * DAY, AGAIN_STEP) if correct else AGAIN_STEP
    return {"box": box_for(s * DAY) if correct else 0, "due": round(now + gap), "ts": now,
            "s": s, "d": d,
            "reps": min((m["reps"] if m else 0) + 1, N_MAX),
            "lapses": min((m["lapses"] if m else 0)
                          + (1 if not correct and m and m["reps"] > 0 else 0), N_MAX)}


def pick(srs: dict, ids: list[str], now: int, skip=()) -> str | None:
    """Один вопрос для повторения: сильнее забытый из созревших, иначе новый,
    иначе (весь банк пройден и ничего не созрело) — самый забытый из всех."""
    due, fresh, early = [], [], []
    for qid in ids:
        if qid in skip:
            continue
        rec = srs.get(qid)
        m = memory(rec, now)
        if m is None:
            fresh.append(qid)
        else:
            (due if (_num(rec.get("due")) or 0) <= now else early).append(
                (recall(m["t"], m["s"]), qid))
    if due:
        return min(due)[1]
    if fresh:
        return random.choice(fresh)
    return min(early)[1] if early else None
