"""
«Вопрос дня»: FSRS на Python, карточка, расписание и путь «прислали → ответили».

Telegram и API подменены: бот ловит вызовы, API сливает состояние настоящим
api/merge.py в памяти.

Запуск:  python test_daily.py
"""
import asyncio
import datetime as dt
import importlib.util
import json
import sys
import tempfile
from pathlib import Path
from types import SimpleNamespace as NS

from aiogram.exceptions import TelegramBadRequest, TelegramForbiddenError

import daily
import fsrs

BASE = Path(__file__).parent
fails = 0


def check(name, cond):
    global fails
    print(("  ✓ " if cond else "  ✗ ") + name)
    fails += 0 if cond else 1


def _module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


bot = _module("bot", BASE / "bot.py")
merge = _module("issa_merge", BASE / "api" / "merge.py")
UID = 42
CLOCK = [dt.datetime(2026, 12, 29, 9, 1, tzinfo=daily.TZ)]
daily.now_local = lambda: CLOCK[0]


class FakeApi:
    def __init__(self):
        self.state, self.down = {"srs": {}, "progress": {}, "pl_progress": {}}, False

    async def _call(self, method, user_id, json=None):
        if self.down:
            raise OSError("API лежит")
        if json:
            self.state = merge.merge_state(self.state, json)
        return self.state

    load = daily.Api.load
    answer = daily.Api.answer


class FakeBot:
    def __init__(self):
        self.calls, self.fail, self.mid = [], None, 100

    def __getattr__(self, name):
        async def call(*args, **kw):
            if self.fail and name == "send_widget":
                raise self.fail
            self.mid += 1
            self.calls.append((name, args, kw))
            return NS(message_id=self.mid, poll=NS(id=f"p{self.mid}"))
        return call

    def named(self, name):
        return [c for c in self.calls if c[0] == name]


class Env:
    """Чистый бот, API и каталог прогресса на каждый сценарий."""

    def __init__(self, **settings):
        self.dir = tempfile.TemporaryDirectory()
        bot.PROGRESS_DIR = Path(self.dir.name)
        bot._POLLS_FILE = Path(self.dir.name) / "polls.x"
        bot._EXAMS_FILE = Path(self.dir.name) / "exams.x"
        bot.ACTIVE_POLLS.clear(), bot.DAILY_USERS.clear(), bot._DAILY_LOCKS.clear()
        CLOCK[0] = dt.datetime(2026, 12, 29, 9, 1, tzinfo=daily.TZ)
        self.api, self.bot = FakeApi(), FakeBot()
        bot.daily_api = lambda: self.api
        if settings:
            bot.daily_save(UID, {"on": True, "time": "09:00", **settings})

    @property
    def d(self):
        return bot.daily_load(UID)

    def tick(self):
        asyncio.run(bot.daily_tick(self.bot))

    def query(self, data, mid=None, uid=UID):
        mid = mid or self.d["cards"][-1]["mid"]
        n = len(self.bot.named("answer_widget_query"))
        q = NS(id="q", from_user=NS(id=uid), message_id=mid, data=data, bot=self.bot)
        asyncio.run(bot.on_widget_query(q))
        got = self.bot.named("answer_widget_query")[n:]
        assert len(got) == 1, "на запрос карточки отвечаем ровно один раз"
        raw = got[0][2]["data"]
        return json.loads(raw) if raw else None

    def press(self, data, mid=1):
        self.edits = []

        async def edit_text(text, reply_markup=None):
            self.edits.append(text)

        async def answer(text, reply_markup=None):
            self.edits.append(text)

        async def nothing(*a, **k):
            return None
        cb = NS(from_user=NS(id=UID), data=data, bot=self.bot, answer=nothing, message=NS(
            message_id=mid, edit_text=edit_text, answer=answer, delete=nothing,
            edit_reply_markup=nothing))
        asyncio.run(bot.cb_daily(cb))

    def right(self, ok=True):
        card = self.d["cards"][-1]
        ans = bot.QUESTIONS_BY_ID[card["qid"]]["answer"]
        i = card["ord"].index(ans)
        return f"a{i if ok else (i + 1) % 4}"


def test_fsrs_vectors():
    data = json.loads((BASE / "webapp" / "_fsrs_vectors.json").read_text(encoding="utf-8"))
    check("FSRS: веса как в эталоне", list(fsrs.W) == data["w"])
    bad = []
    for case in data["cases"]:
        rec, now = None, 1_790_000_000_000
        for st in case["steps"]:
            now += round(st["t"] * fsrs.DAY)
            rec = fsrs.next_state(rec, st["g"] == 3, now)
            if abs(rec["s"] - st["s"]) > 1e-4 or abs(rec["d"] - st["d"]) > 1e-4:
                bad.append(case["name"])
    check(f"FSRS: {len(data['cases'])} эталонных последовательностей {bad}", not bad)
    now = 1_790_000_000_000
    rec = fsrs.next_state(None, True, now)
    check("FSRS: запись проходит merge без потерь", merge.merge_srs({}, {"q": rec})["q"] == rec)
    for prev in ({"box": 2, "due": 5, "ts": 1, "s": "x", "d": 50}, {"box": 5, "due": now},
                 {"due": 5}, None, "x", {**rec, "ts": now + 9e6}):
        r = fsrs.next_state(prev, False, now)
        check(f"FSRS: битая запись не роняет ({prev!r:.40})", 0.001 <= r["s"] <= 36500)


def test_pick():
    now, day = 1_790_000_000_000, fsrs.DAY
    rec = lambda s, due: {"box": 3, "due": due, "ts": now - 30 * day, "s": s, "d": 5}
    srs = {"a": rec(30, now - 1), "b": rec(2, now - 1), "c": rec(1, now + day)}
    check("выбор: самый забытый из созревших", fsrs.pick(srs, ["a", "b", "c", "x"], now) == "b")
    check("выбор: сегодняшние не повторяем", fsrs.pick(srs, ["a", "b", "c", "x"], now, {"b"}) == "a")
    check("выбор: ничего не созрело → новый", fsrs.pick(srs, ["c", "x"], now) == "x")
    check("выбор: весь банк пройден → самый забытый", fsrs.pick(srs, ["c"], now) == "c")
    check("выбор: пустой банк", fsrs.pick({}, [], now) is None)


def test_card_limits():
    texts = {"h": "Вопрос дня", "m": "Ещё вопрос", "f": "Ошибка"}
    order, over, big = [2, 0, 3, 1], [], []
    for q in bot.QUESTIONS:
        if not daily.fits(daily.card_html(q, order, texts, True)):
            over.append(q["id"])
        for i in range(4):
            r = daily.result(q, order, i, "На сегодня всё, следующий вопрос завтра в 9:00", True)
            if len(daily.pack(r).encode()) > 1024 or order[r["a"]] != q["answer"] or not r["e"]:
                big.append(q["id"])
    check(f"карточка: весь банк в лимите 4096 байт {over}", not over)
    check(f"карточка: итог любого ответа в 1024 байтах {big[:3]}", not big)
    q = {"topic": "</script><b>", "q": "x", "options": ["</script>", "b"], "answer": 0}
    check("карточка: «</script>» в вопросе не ломает код",
          daily.card_html(q, [0, 1], texts, False).count("</script>") == 1)
    long = {"q": "x", "options": ["а", "б"], "answer": 0, "expl": "ы" * 3000}
    check("карточка: слишком длинный разбор обрезается",
          len(daily.pack(daily.result(long, [0, 1], 0, "n", True)).encode()) <= 1024)


def test_schedule():
    at = lambda h, m=0, day=29: dt.datetime(2026, 12, day, h, m, tzinfo=daily.TZ)
    d = {"on": True, "time": "09:00", "day": "2026-12-28"}
    check("расписание: рано / пора / поздно", [daily.is_time(d, at(*x)) for x in
          ((8, 59), (9, 0), (11, 59), (12, 0))] == [False, True, True, False])
    check("расписание: выключено", not daily.is_time({**d, "on": False}, at(9)))
    d = {}
    daily.set_time(d, "09:00", at(10, 30))
    check("включили в 10:30 на 9:00 → сегодня не шлём, завтра шлём",
          not daily.is_time(d, at(10, 31)) and daily.is_time(d, at(9, 0, 30)))
    daily.set_time(d, "13:00", at(10, 40))
    check("перенесли на 13:00 → придёт сегодня", daily.is_time(d, at(13)))
    d.update(day="2026-12-29", n=1)
    daily.set_time(d, "18:00", at(14))
    check("сегодня уже был → второй раз не шлём", not daily.is_time(d, at(18)))


def test_answer_flow():
    e = Env(day="2026-12-28")
    e.tick(), e.tick()
    sent = e.bot.named("send_widget")
    check("вопрос приходит один раз в день", len(sent) == 1 and sent[0][2]["allow_queries"] is True)
    kb = sent[0][2]["reply_markup"].inline_keyboard
    check("первая карточка: есть кнопка «прислать опросом»", kb[-1][0].callback_data == "dq:poll")
    check("«v»: карточка видна, ответа ещё нет", e.query("v") is None and e.d["ok"] is True)
    check("кнопка «опросом» убрана", len(e.bot.named("edit_message_reply_markup")) == 1)
    qid = e.d["cards"][-1]["qid"]
    res = e.query(e.right())
    rec = e.api.state["srs"][qid]
    check("верный ответ: итог и запись FSRS", res["a"] == res["c"] and res["m"] == 1 and rec["reps"] == 1 and rec["s"] > 2)
    prog = e.api.state["progress"]
    check("ответ засчитан в серию и активность", prog["streak"] == 1 and list(prog["days"].values()) == [1])
    check("итог закреплён в карточке", json.loads(e.bot.named("edit_message_widget_data")[-1][2]["chat_data"]) == res)
    check("повторный ответ ничего не меняет", e.query(e.right(False)) == res and e.api.state["srs"][qid] == rec)
    first = e.d["cards"][-1]["mid"]
    e.query("m"), e.query("m", first)
    check("«ещё» дважды по одной карточке → один новый вопрос", len(e.bot.named("send_widget")) == 2)
    check("вторая карточка: без кнопки «опросом», без звука",
          e.bot.named("send_widget")[1][2]["disable_notification"] is True and e.d["ok"])
    res = e.query(e.right(False))
    check("ошибка: выбранный и верный разные, разбор есть", res["a"] != res["c"] and res["e"])
    e.query("m")
    res = e.query(e.right())
    check("третий вопрос — последний", res["m"] == 0 and "завтра в 9:00" in res["n"])
    e.query("m")
    check("четвёртый не приходит", len(e.bot.named("send_widget")) == 3)
    check("вопросы за день разные", len({c["qid"] for c in e.d["cards"]}) == 3)
    for data in ("a9", "a", "ax", "zzz", "a²"):
        e.query(data)
    check("мусор в запросе не роняет", True)
    check("чужая или забытая карточка → «устарела»", "x" in e.query("a0", 999999) and "x" in e.query("a0", first, 77))


def test_pause():
    e = Env(day="2026-12-28")
    for day in (29, 30, 31):
        CLOCK[0] = dt.datetime(2026, 12, day, 9, 1, tzinfo=daily.TZ)
        e.tick()
    check("три дня без ответа: три вопроса", len(e.bot.named("send_widget")) == 3)
    for day in (1, 2):
        CLOCK[0] = dt.datetime(2027, 1, day, 9, 1, tzinfo=daily.TZ)
        e.tick()
    check("дальше одно сообщение о паузе и тишина", len(e.bot.named("send_widget")) == 3
          and len(e.bot.named("send_message")) == 1 and not e.d["on"])
    e.press("dq:resume")
    CLOCK[0] = dt.datetime(2027, 1, 3, 9, 1, tzinfo=daily.TZ)
    e.tick()
    check("«присылать дальше» работает", len(e.bot.named("send_widget")) == 4)
    CLOCK[0] = dt.datetime(2027, 1, 3, 9, 5, tzinfo=daily.TZ)
    e.query(e.right())
    check("ответ сбрасывает счётчик пропусков", e.d["miss"] == 0)


def test_api_down():
    e = Env(day="2026-12-28")
    e.api.down = True
    e.tick()
    check("API лежит: вопрос не потерян", not e.bot.calls and e.d["day"] == "2026-12-28")
    e.api.down = False
    e.tick()
    e.api.down = True
    qid, res = e.d["cards"][-1]["qid"], e.query(e.right())
    check("API лежит: ответ показан и отложен", res["a"] == res["c"] and len(e.d["pending"]) == 1)
    e.api.down = False
    e.tick()
    check("API поднялся: ответ дописан", qid in e.api.state["srs"] and not e.d["pending"])
    newer = {"box": 3, "due": 9e12, "ts": 8e12, "s": 5, "d": 5, "reps": 4, "lapses": 0}
    check("отложенный ответ не затирает более поздний",
          daily.after_answer({"srs": {qid: newer}}, qid, False, 7 * 10 ** 12, "2026-12-29") is None)


def test_early_query():
    """Карточка появилась на экране и спросила бота раньше, чем он её записал."""
    e = Env(day="2026-12-28")
    got = []

    async def scenario():
        real, tasks = e.bot.__getattr__("send_widget"), []

        async def send_widget(**kw):
            msg = await real(**kw)
            q = NS(id="q", from_user=NS(id=UID), message_id=msg.message_id, data="v", bot=e.bot)
            tasks.append(asyncio.create_task(bot.on_widget_query(q)))
            await asyncio.sleep(0.05)       # запрос уже в боте, отправка ещё не вернулась
            got.append(len(e.bot.named("answer_widget_query")))
            return msg
        e.bot.send_widget = send_widget
        await bot.daily_tick(e.bot)
        await asyncio.gather(*tasks)
    asyncio.run(scenario())
    answers = e.bot.named("answer_widget_query")
    check("ранний запрос ждёт записи карточки, а не получает «устарела»",
          got == [0] and len(answers) == 1 and answers[0][2]["data"] is None)


def test_more_fails():
    e = Env(day="2026-12-28")
    e.tick()
    e.query(e.right())
    e.api.down = True
    e.query("m")
    shown = json.loads(e.bot.named("edit_message_widget_data")[-1][2]["chat_data"])
    check("«ещё» не ушёл: кнопка вернулась, человеку сказали",
          shown["m"] == 1 and len(e.bot.named("send_message")) == 1 and e.d["n"] == 1)
    e.api.down = False
    e.query("m")
    check("повторное нажатие присылает вопрос", len(e.bot.named("send_widget")) == 2)


def test_old_telegram():
    e = Env(day="2026-12-28")
    e.tick()
    mid, qid = e.d["cards"][-1]["mid"], e.d["cards"][-1]["qid"]
    e.press("dq:poll", mid), e.press("dq:poll", mid)
    polls = e.bot.named("send_poll")
    check("«не видно» → тот же вопрос одним опросом", len(polls) == 1 and e.d["poll"] and e.d["n"] == 1)
    check("опрос по кнопке приходит без звука", polls[0][2].get("disable_notification") is True)
    pid = e.d["cards"][-1]["pid"]
    ans = NS(poll_id=pid, user=NS(id=UID), bot=e.bot, option_ids=polls[0][2]["correct_option_ids"])
    asyncio.run(bot.on_poll_answer(ans))
    check("ответ на опрос идёт в общий прогресс", e.api.state["srs"][qid]["reps"] == 1)
    e.press("dq:more")
    check("«ещё вопрос» приходит опросом и без звука", len(e.bot.named("send_poll")) == 2
          and e.bot.named("send_poll")[1][2].get("disable_notification") is True)
    e = Env(day="2026-12-28")
    e.bot.fail = TelegramBadRequest(method=None, message="WIDGET_HTML_INVALID")
    e.tick()
    check("Telegram отверг карточку → опрос, по расписанию со звуком", len(e.bot.named("send_poll")) == 1
          and not e.bot.named("send_poll")[0][2].get("disable_notification"))
    e = Env(day="2026-12-28")
    e.bot.fail = TelegramForbiddenError(method=None, message="bot was blocked")
    e.tick()
    check("бот заблокирован → выключаем", not e.d["on"] and UID not in bot.DAILY_USERS)
    e = Env(day="2026-12-28")
    e.bot.fail = OSError("обрыв связи")
    e.tick(), e.tick()
    check("обрыв при отправке → не шлём повторно каждые полминуты", e.d["n"] == 1)


def test_settings():
    e = Env()
    e.press("dq:menu")
    check("меню: предлагает время, пока ничего не включено", "Во сколько" in e.edits[0] and not e.d)
    e.press("dq:at:1300")
    check("включение: время и список", e.d["time"] == "13:00" and UID in bot.DAILY_USERS)
    for bad in ("dq:at:9999", "dq:at:", "dq:", "dq:at:<b>"):
        e.press(bad)
    check("подделанное время не принимается", e.d["time"] == "13:00")
    e.press("dq:now"), e.press("dq:now")
    check("«прислать сейчас» только один раз", len(e.bot.named("send_widget")) == 1)
    e.press("dq:kind")
    check("переключение на опрос", e.d["poll"] is True)
    bot.record_answer(UID, bot.QUESTIONS[0]["id"], True)
    check("обычный прогресс не затирает настройки", e.d["time"] == "13:00")
    bot.daily_scan()
    check("после перезапуска список восстановлен", bot.DAILY_USERS == {UID})
    e.press("dq:off")
    bot.daily_scan()
    check("выключение", not e.d["on"] and not bot.DAILY_USERS)


def test_streak():
    s = {"streak": 4, "best": 9, "lastDay": "2026-12-28"}
    f = daily.next_streak
    check("серия: подряд / тот же день", f(s, "2026-12-29")["streak"] == 5 and f(s, "2026-12-28")["streak"] == 4)
    check("серия: один пропуск прощается один раз", f(s, "2026-12-30") == {"streak": 5, "best": 9, "lastDay": "2026-12-30", "frozenUsed": True}
          and f({**s, "frozenUsed": True}, "2026-12-30")["streak"] == 1)
    check("серия: разрыв и первый день", f(s, "2027-01-02")["streak"] == 1 and f({}, "2026-12-29")["streak"] == 1)


if __name__ == "__main__":
    for fn in [v for k, v in list(globals().items()) if k.startswith("test_")]:
        print(fn.__name__)
        fn()
    print(f"\nDAILY TESTS: {fails} провал(ов)" if fails else "\nDAILY TESTS OK")
    sys.exit(1 if fails else 0)
