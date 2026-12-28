"""«Вопрос дня»: чистая логика без Telegram (обработчики — в bot.py).

Карточка — HTML-виджет Telegram (sendWidget, Bot API 10.4). Вопрос зашит в её
HTML, ответ проверяет бот, итог приходит в карточку через chat_data. Ответ
пишется в общий прогресс через тот же API, что и у Mini App.

Настройки и карточки человека лежат в progress/<id>.json, ключ "daily":
  on, time "ЧЧ:ММ" (Варшава), day — день последней отправки, n — сколько
  вопросов отправлено за этот день, miss — отправок подряд без ответа,
  ok — карточка точно видна, poll — присылать опросом, paused,
  cards — последние карточки, pending — ответы, не доехавшие до API.
"""
from __future__ import annotations

import datetime as dt
import importlib.util
import json
import random
import zlib
from pathlib import Path
from zoneinfo import ZoneInfo

import aiohttp

import fsrs

TZ = ZoneInfo("Europe/Warsaw")
TIMES = ("08:00", "09:00", "13:00", "18:00", "20:00", "21:00")
PER_DAY = 3             # вопросов в день: первый и ещё два по кнопке
MISS_LIMIT = 3          # столько отправок без ответа — и бот замолкает
LATE = dt.timedelta(hours=3)   # опоздали сильнее (бот лежал) — пропускаем день
KEEP_CARDS = 10
STATE_LIMIT = 1024      # байт в chat_data и в ответе на запрос (Telegram)
HTML_LIMIT = 4096       # байт HTML после zlib (Telegram)
# Знаков в вопросе, двух видимых вариантах и разборе: выше карточка на узком
# телефоне перерастает 560 px и обрезается (замер на всём банке, ширина 320).
TEXT_LIMIT = 540

BASE = Path(__file__).parent
TEMPLATE = (BASE / "daily_card.html").read_text(encoding="utf-8")

_spec = importlib.util.spec_from_file_location("issa_api_auth", BASE / "api" / "auth.py")
_auth = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_auth)


def _dump(obj) -> str:
    return json.dumps(obj, ensure_ascii=False, separators=(",", ":"))


# ── время ──

def now_local() -> dt.datetime:
    return dt.datetime.now(TZ)


def is_time(d: dict, now: dt.datetime) -> bool:
    """Пора ли слать сегодняшний вопрос."""
    if not d.get("on") or d.get("day") == now.date().isoformat():
        return False
    h, m = map(int, d["time"].split(":"))
    at = now.replace(hour=h, minute=m, second=0, microsecond=0)
    return at <= now < at + LATE


def set_time(d: dict, time: str, now: dt.datetime) -> None:
    """Включить на time. Если время сегодня уже прошло — начнём завтра, иначе
    человек, выбравший 9:00 в 10:30, получил бы вопрос немедленно."""
    today = now.date().isoformat()
    sent_today = d.get("day") == today and d.get("n", 0) > 0
    d.update(on=True, time=time, miss=0)
    d.pop("paused", None)
    if not sent_today:
        d["day"] = today if now.strftime("%H:%M") >= time else ""
        d["n"] = 0


def start_day(d: dict, now: dt.datetime) -> None:
    """Учесть отправку: счётчик дня и пропуски."""
    today = now.date().isoformat()
    if d.get("day") != today:
        d["day"], d["n"] = today, 0
    if d.get("n", 0) == 0:
        d["miss"] = d.get("miss", 0) + 1
    d["n"] = d.get("n", 0) + 1


# ── карточка ──

def shuffled(question: dict) -> list[int]:
    order = list(range(len(question["options"])))
    random.shuffle(order)
    return order


def card_html(question: dict, order: list[int], texts: dict, probe: bool) -> str:
    """HTML карточки. texts: h — заголовок, m — «Ещё вопрос», f — ошибка связи."""
    data = {"t": question["topic"], "q": question["q"],
            "o": [question["options"][i] for i in order], "v": int(probe), **texts}
    # «</» внутри <script> закрыл бы его раньше времени
    return TEMPLATE.replace("/*Q*/", _dump(data).replace("</", "<\\/"))


def fits(html: str) -> bool:
    raw = html.encode()
    return len(raw) <= 32768 and len(zlib.compress(raw, 9)) <= HTML_LIMIT


def _why(text: str) -> str:
    for head in ("Неверно", "Верно"):
        if text.startswith(head):
            text = text[len(head):].lstrip(" :.,—-")
    return text[:1].upper() + text[1:]


def result(question: dict, order: list[int], choice: int, note: str, more: bool) -> dict:
    """Итог для карточки: a — верный, c — выбранный, e — разбор, n — что дальше."""
    right, picked = order.index(question["answer"]), order[choice]
    expl = question.get("expl") or ""
    out = {"a": right, "c": choice, "e": expl, "n": note, "m": int(more)}
    why = question.get("why") or []
    if choice != right and picked < len(why):
        full = f"{_why(why[picked]).rstrip('.')}. {expl}".strip()
        size = len(question["q"]) + len(question["options"][picked]) \
            + len(question["options"][question["answer"]]) + len(full)
        if size <= TEXT_LIMIT and len(_dump({**out, "e": full}).encode()) <= STATE_LIMIT:
            out["e"] = full
    while len(_dump(out).encode()) > STATE_LIMIT:
        out["e"] = out["e"][:-20].rstrip() + "…"
    return out


def pack(res: dict) -> str:
    return _dump(res)


def find_card(d: dict, **by) -> dict | None:
    return next((c for c in d.get("cards", [])
                 if all(c.get(k) == v for k, v in by.items())), None)


def today_ids(d: dict, day: str) -> set[str]:
    return {c["qid"] for c in d.get("cards", []) if c.get("day") == day}


# ── прогресс через API ──

def next_streak(prev: dict, today: str) -> dict:
    """Серия дней: копия nextStreak из webapp/progress.js."""
    streak, last, frozen = prev.get("streak") or 0, prev.get("lastDay"), bool(prev.get("frozenUsed"))
    if last != today:
        gap = (dt.date.fromisoformat(today) - dt.date.fromisoformat(last)).days if last else 1
        if gap == 1:
            streak, frozen = streak + 1, False
        elif gap == 2 and not frozen:
            streak, frozen = streak + 1, True
        else:
            streak, frozen = 1, False
    return {"streak": streak, "best": max(prev.get("best") or 0, streak),
            "lastDay": today, "frozenUsed": frozen}


def after_answer(state: dict, qid: str, correct: bool, ts: int, day: str) -> dict | None:
    """Что отправить в /api/state после ответа. None — на вопрос уже ответили позже."""
    prev = (state.get("srs") or {}).get(qid)
    if isinstance(prev, dict) and (prev.get("ts") or 0) >= ts:
        return None
    prog = state.get("progress") or {}
    count = (prog.get("days") or {}).get(day, 0)
    out = {k: prog[k] for k in ("goal", "streak", "best", "lastDay", "frozenUsed") if k in prog}
    if not count and (prog.get("lastDay") or "") <= day:
        out.update(next_streak(prog, day))
    out["days"] = {day: count + 1}
    return {"srs": {qid: fsrs.next_state(prev, correct, ts)}, "progress": out}


class Api:
    """Тот же /api/state, что у Mini App. Бот подписывает запрос своим токеном."""

    def __init__(self, base: str, token: str):
        self.url, self.token = base.rstrip("/") + "/api/state", token

    async def _call(self, method: str, user_id: int, **kw) -> dict:
        headers = {"X-Init-Data": _auth.build_init_data(self.token, {"id": user_id})}
        async with aiohttp.ClientSession(timeout=aiohttp.ClientTimeout(total=4)) as s:
            async with s.request(method, self.url, headers=headers, **kw) as r:
                r.raise_for_status()
                return (await r.json())["state"]

    async def load(self, user_id: int) -> dict:
        return await self._call("GET", user_id)

    async def answer(self, user_id: int, qid: str, correct: bool, ts: int) -> dict | None:
        """Записать ответ; возвращает новую запись вопроса."""
        state = await self.load(user_id)
        day = dt.datetime.fromtimestamp(ts / 1000, TZ).date().isoformat()
        patch = after_answer(state, qid, correct, ts, day)
        if patch is None:
            return state["srs"][qid]
        await self._call("POST", user_id, json=patch)
        return patch["srs"][qid]
