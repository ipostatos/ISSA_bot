// ===========================================================================
// HEATMAP — сетка активности «как на GitHub» для дашборда.
//
// Рисует последние N недель: каждый день — клетка, цвет по числу ответов.
// Данные берём из Progress.days() ({ "YYYY-MM-DD": count }). Цвета — через
// токены темы (var(--accent)), поэтому работает и в тёмной, и в светлой теме.
//
// Использование:
//   Heatmap.render(container);   // container — DOM-элемент, недели по его ширине
// ===========================================================================
(function (global) {
  "use strict";

  // Именно календарные дни, а не +24 часа: осенью в сутках 25 часов, и сложение
  // миллисекунд рисовало бы один день дважды, а следующие сдвигало на строку.
  function addDays(d, n) {
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
  }

  // Сколько недель показать: на телефоне 18, на планшете больше, чтобы сетка
  // занимала всю карточку, а клетки не раздувались. Больше года не храним.
  function weeksFor(width) {
    return Math.max(18, Math.min(52, Math.round((width + 3) / 25)));
  }

  function fmt(d) {
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return d.getFullYear() + "-" + m + "-" + day;
  }

  // уровень интенсивности 0..4 по числу ответов за день
  function level(n) {
    if (!n) return 0;
    if (n < 5) return 1;
    if (n < 10) return 2;
    if (n < 20) return 3;
    return 4;
  }

  var STYLE_ID = "heatmap-style";
  function ensureStyle() {
    if (global.document.getElementById(STYLE_ID)) return;
    var st = global.document.createElement("style");
    st.id = STYLE_ID;
    st.textContent =
      ".hm{display:flex; gap:3px; overflow-x:auto; -webkit-overflow-scrolling:touch; padding-bottom:2px}" +
      ".hm-col{display:flex; flex-direction:column; gap:3px; flex:1 0 13px}" +
      ".hm-c{aspect-ratio:1; border-radius:3px; background:var(--border)}" +
      // уровни — прозрачность акцента, чтобы попадать в любую тему
      ".hm-c.l1{background:color-mix(in srgb, var(--accent) 30%, var(--border))}" +
      ".hm-c.l2{background:color-mix(in srgb, var(--accent) 55%, var(--border))}" +
      ".hm-c.l3{background:color-mix(in srgb, var(--accent) 80%, var(--border))}" +
      ".hm-c.l4{background:var(--accent)}" +
      ".hm-c.hm-next{opacity:.35}" +            // дни до конца недели
      ".hm-legend{display:flex; align-items:center; gap:6px; justify-content:flex-end;" +
        "margin-top:8px; font-size:11px; color:var(--hint)}" +
      ".hm-legend .hm-c{width:11px; height:11px}";
    global.document.head.appendChild(st);
  }

  var Heatmap = {
    weeksFor: weeksFor,
    render: function (container, opts) {
      if (!container || !global.Progress) return;
      ensureStyle();
      opts = opts || {};
      var weeks = opts.weeks || weeksFor(container.clientWidth);
      container.setAttribute("data-weeks", weeks);
      var days = global.Progress.days();

      // колонка = неделя пн..вс, последняя — текущая
      var now = new Date();
      var end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
      var cur = addDays(end, -((end.getDay() + 6) % 7) - (weeks - 1) * 7);

      var html = '<div class="hm">';
      while (cur <= end) {
        html += '<div class="hm-col">';
        for (var r = 0; r < 7; r++) {
          if (cur <= end) {
            var key = fmt(cur);
            // счётчик приводим к числу: он попадает в атрибут title, а в
            // localStorage/ответе сервера может лежать что угодно
            var n = parseInt(days[key], 10);
            if (isNaN(n) || n < 0) n = 0;
            var lv = level(n);
            var t = n ? (key + ": " + n) : key;
            html += '<div class="hm-c' + (lv ? " l" + lv : "") + '" title="' + t + '"></div>';
          } else {
            html += '<div class="hm-c hm-next"></div>';
          }
          cur = addDays(cur, 1);
        }
        html += "</div>";
      }
      html += "</div>";
      // легенда — на языке интерфейса (раньше «меньше/больше» были зашиты по-русски)
      var tr = function (k, fb) { return (global.I18N && global.I18N.t) ? global.I18N.t(k) : fb; };
      html += '<div class="hm-legend">' + tr("hmLess", "меньше")
        + '<span class="hm-c"></span><span class="hm-c l1"></span>'
        + '<span class="hm-c l2"></span><span class="hm-c l3"></span>'
        + '<span class="hm-c l4"></span>' + tr("hmMore", "больше") + '</div>';

      container.innerHTML = html;
      // прокрутить к свежим дням (вправо)
      var grid = container.querySelector(".hm");
      if (grid) grid.scrollLeft = grid.scrollWidth;

      // Ширина меняется и без поворота: полный экран на iPad включается уже
      // после загрузки. Перерисовываем, только если помещается другое число недель.
      if (!opts.weeks && !container._hmWatch && global.ResizeObserver) {
        container._hmWatch = new global.ResizeObserver(function () {
          var w = container.clientWidth;
          if (w && String(weeksFor(w)) !== container.getAttribute("data-weeks")) {
            Heatmap.render(container, opts);
          }
        });
        container._hmWatch.observe(container);
      }
    },
  };

  global.Heatmap = Heatmap;
})(typeof window !== "undefined" ? window : globalThis);
