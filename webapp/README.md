# Mini Apps (Telegram WebApp)

Самодостаточные статические страницы. Бэкенд/сборка не нужны (никакого
npm/vite/dist) — нужен только **HTTPS-хостинг** (Telegram открывает WebApp
строго по https).

| Файл | Что это | На сервере отдаётся как |
|------|---------|--------------------------|
| `home.html` | 🏠 Стартовый экран: выбор «Тесты» / «Калькулятор» | `/` (index.html) |
| `quiz.html` | 🎓 Тесты: тренировка и экзамен (100 вопросов, таймер, разбор) | `/quiz.html` |
| `index.html` | 🧮 Калькулятор: вкладки «Поправки (TVMDC)» и «Скорость·время·ETA» | `/calc.html` |
| `konspekt.html` | 📖 Конспект: 10 тем со схемами и полнотекстовым поиском | `/konspekt.html` |
| `tasks.html` | 📝 Задачки: S-D-T/ETA и приливы с проверкой | `/tasks.html` |
| `glossary.html` | 📚 Словарь: 180+ терминов, живой поиск и категории | `/glossary.html` |
| `dock.html` | Тренажёр швартовок с видами 2D и 3D | `/dock.html` |

## Швартовки

На экране настроек выберите «2D · Сверху» или «3D · Марина». По умолчанию остаётся 2D. Выбор сохраняется в `issa_dock_cfg`. Можно переключать вид во время манёвра без сброса времени, повреждений и положения судна. Кнопка камеры в 3D переключает общий вид, вид с кормы и из кокпита. Проведите по воде, чтобы осмотреться.

Слева вверху в 3D доступны якорь и швартовы. На скорости до 0,6 узла можно отдать носовой якорь или закрепить два конца у причала. Нажмите повторно, чтобы освободить судно. Если концы закреплены или якорь отдан, эти кнопки остаются доступны и после перехода в 2D. Критерии зачёта одинаковы в обоих видах. Постановка на якорь и швартовы необязательны. Якорь и концы моделируются упрощённо как упругие связи.

Для локальной проверки запустите в каталоге `webapp/` команду `python3 -m http.server 3000 --bind 127.0.0.1` и откройте `http://127.0.0.1:3000/dock.html`. Загрузка модулей через file:// не поддерживается. Для 3D нужен WebGL 2. При недоступности графики или сбое загрузки игра продолжится в 2D.

- Общая физика и сценарии находятся в `dock.html`. Код в `dock3d/ui.js` связывает интерфейс с 3D-сценой, `dock3d/lines.js` рассчитывает силы.
- Модели судов, берег и вода строятся программно в `dock3d/model.js`, `harbor.js` и `sea.js`. Код и изображения сторонних симуляторов не используются.
- `vendor/three/` содержит Three.js 0.180.0 (MIT) и RoundedBoxGeometry с локальным путём импорта. Загрузка движка и моделей начинается при первом включении 3D. Устанавливать Node.js на сервере не требуется.
- Проверка механики из корня проекта — `node webapp/_dock_check.mjs`. Обновление статики включает папки `dock3d` и `vendor/three`.

## Развёрнуто (текущий сервер)

Хостинг — Caddy на том же VPS, HTTPS из коробки. Ниже `<домен-mini-app>` —
адрес Mini App (боевой адрес в репозитории не публикуется: он раскрывает
IP сервера):

- Стартовый экран: `https://<домен-mini-app>`
- Тесты: `https://<домен-mini-app>/quiz.html`
- Калькулятор: `https://<домен-mini-app>/calc.html`

**Публикация / обновление** (на сервере, заменяет заглушку):

```bash
sudo bash /opt/issa-bot/deploy/update_webapp.sh
```

**BotFather** → /mybots → бот → Bot Settings → Menu Button → Configure menu
button → URL: `https://<домен-mini-app>` (стартовый экран).

**Кнопки внутри бота** (опционально, чтобы запускать приложения из чата) — в
`.env`:

```bash
WEBAPP_HOME_URL=https://<домен-mini-app>
WEBAPP_URL=https://<домен-mini-app>/calc.html
WEBAPP_QUIZ_URL=https://<домен-mini-app>/quiz.html
```

Когда задан `WEBAPP_HOME_URL`, главное меню бота показывает кнопку
**«🚀 Открыть приложение»**, а контентные разделы (конспект, шпаргалки,
словарь, калькулятор, задачи) убираются из чат-меню как дубли приложения —
в чате остаётся то, что завязано на прогресс (тесты, экзамен, работа над
ошибками, статистика). Если переменная не задана — показывается полное
меню со всеми разделами в чате (ничего не теряется).

Вопросы для `quiz.html` лежат в `quiz_data.js` — он **генерируется** из
`questions.json`:

```bash
python webapp/build_quiz_data.py     # после любого изменения банка вопросов
```

`quiz.html` по завершении теста отправляет компактный итог обратно в бота
через `WebApp.sendData` (≈1.4 КБ на экзамен из 100 — в лимит 4 КБ влезает),
бот пишет результат в прогресс пользователя (статистика + работа над ошибками).
Поэтому кнопку запуска тестов даём через **reply-клавиатуру** (только она
умеет `sendData`); калькулятор — обычной inline/WebApp-кнопкой.

Вся арифметика калькулятора повторяет `calc.py` / `nav_tasks.py` (кросс-тест
`_solver_check.mjs` — ответы совпадают с Python-эталоном). Данные тестов
проверяются `_quiz_check.mjs`.

## Вариант A. Тот же VPS + nginx (рекомендуется)

1. Скопировать страницу в каталог веб-сервера:

   ```bash
   sudo mkdir -p /var/www/issa-webapp
   sudo cp /opt/issa-bot/webapp/index.html /var/www/issa-webapp/
   ```

2. Нужен домен или поддомен с TLS-сертификатом (Let's Encrypt). Пример nginx:

   ```nginx
   server {
       listen 443 ssl;
       server_name calc.example.com;
       root /var/www/issa-webapp;
       index index.html;

       ssl_certificate     /etc/letsencrypt/live/calc.example.com/fullchain.pem;
       ssl_certificate_key /etc/letsencrypt/live/calc.example.com/privkey.pem;
   }
   ```

   Сертификат: `sudo certbot --nginx -d calc.example.com`.

3. Указать боту URL и перезапустить — в `.env` рядом с ботом:

   ```bash
   # обе страницы лежат в одном каталоге /var/www/issa-webapp
   echo 'WEBAPP_URL=https://calc.example.com/index.html'     >> /opt/issa-bot/.env
   echo 'WEBAPP_QUIZ_URL=https://calc.example.com/quiz.html' >> /opt/issa-bot/.env
   systemctl restart issa-bot
   ```

После этого:
- в меню калькулятора — кнопка **«📱 Открыть приложение-калькулятор»**;
- на `/start` и `/tests` снизу — reply-кнопка **«🎓 Тесты (приложение)»**.

Не забудь скопировать обе страницы и данные тестов:

```bash
sudo cp /opt/issa-bot/webapp/index.html /opt/issa-bot/webapp/quiz.html \
        /opt/issa-bot/webapp/quiz_data.js /var/www/issa-webapp/
```

## Вариант B. Бесплатный статик-хостинг

Залить каталог `webapp/` на GitHub Pages / Netlify / Cloudflare Pages (любой
даёт HTTPS) и прописать полученные URL в `WEBAPP_URL` / `WEBAPP_QUIZ_URL`.
Для GitHub Pages адрес будет вида `https://<user>.github.io/ISSA_bot/quiz.html`.

## Если URL не заданы

Ничего не ломается: кнопок приложений просто нет. Калькулятор работает как
диалог в чате, тесты — через `/menu` («🎯 Случайный вопрос», «📝 Экзамен»).

## Проверки

```bash
node webapp/_solver_check.mjs    # калькулятор: "JS MATH OK"
node webapp/_quiz_check.mjs      # тесты: "QUIZ DATA OK"
node webapp/_buoys_check.mjs     # буи IALA: "BUOYS DATA OK" (ритмы огней = периоды из char)
node webapp/_shapes_check.mjs    # фигуры/флаги: "SHAPES DATA OK" (COLREG-инварианты)
node webapp/_mistakes_check.mjs  # журнал ошибок: "MISTAKES CHECK OK"
node webapp/_sw_check.mjs        # PWA/офлайн: "SW/PWA CHECK OK" (+ полнота деплой-списка)
python webapp/build_quiz_data.py # перегенерировать quiz_data.js из банка
```
