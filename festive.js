/*! festive.js v1.1 | Connor's owned sites | self-hosted, no third-party calls.
 * Load it synchronously in <head>:  <script src="/festive.js"></script>
 * Optional attributes on that tag:
 *   data-banner="off"      no greeting line (accent ribbon only), for fixed headers
 *   data-motion="off"      never animate
 *   data-logo=".logo"      selector that gets a small seasonal badge
 *   data-holidays="a,b"    replace the approved list for this site
 * Preview:  ?festive=christmas   ?festive=off   ?festive_date=2026-12-25
 * On a day that is not a holiday (Pacific time) it does nothing but this one check.
 */
(function () {
  "use strict";
  var d = document, w = window, root = d.documentElement;
  var tag = d.currentScript || {};
  var opt = function (k) { return tag.getAttribute ? tag.getAttribute("data-" + k) : null; };

  /* Connor's sign-off list. Anything not here only shows with ?festive=KEY. */
  var APPROVED = (opt("holidays") ||
    "newyear,easter,mothers,memorial,fathers,independence,labor,patriot,halloween,veterans,thanksgiving,christmaseve,christmas,newyearseve").split(",");

  /* ---------- dates ---------- */
  function nth(y, m, dow, n) { // nth weekday of month (n=-1 last), m 0-based
    if (n < 0) { var last = new Date(Date.UTC(y, m + 1, 0)); return last.getUTCDate() - ((last.getUTCDay() - dow + 7) % 7); }
    var first = new Date(Date.UTC(y, m, 1)).getUTCDay();
    return 1 + ((dow - first + 7) % 7) + (n - 1) * 7;
  }
  function easter(y) { // anonymous Gregorian computus -> [month0, day]
    var a = y % 19, b = Math.floor(y / 100), c = y % 100, dd = Math.floor(b / 4), e = b % 4,
      f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3), h = (19 * a + b - dd - g + 15) % 30,
      i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451),
      mo = Math.floor((h + l - 7 * m + 114) / 31), da = ((h + l - 7 * m + 114) % 31) + 1;
    return [mo - 1, da];
  }
  function pad(n) { return (n < 10 ? "0" : "") + n; }
  function key(m, day) { return pad(m + 1) + "-" + pad(day); }

  /* tone: "joy" may animate, "honor" never animates and stays quiet */
  var H = {
    newyear:      { tone: "joy",   fx: "confetti", icon: "star",  msg: "Happy New Year. Here is to your best year yet.",
                    bg: "#fdf9ee", fg: "#3b2f0b", s: ["#c9a227", "#1e3a8a", "#c9a227"], when: function () { return key(0, 1); } },
    mlk:          { tone: "honor", fx: "",         icon: "star",  msg: "Martin Luther King Jr. Day. We honor a life of courage and service.",
                    bg: "#f4f6fa", fg: "#1f2a44", s: ["#1f2a44", "#6b7280", "#1f2a44"], when: function (y) { return key(0, nth(y, 0, 1, 3)); } },
    valentines:   { tone: "joy",   fx: "",         icon: "heart", msg: "Happy Valentine's Day. Love the people who make your house a home.",
                    bg: "#fff5f6", fg: "#7f1d2d", s: ["#be123c", "#f9a8b4", "#be123c"], when: function () { return key(1, 14); } },
    presidents:   { tone: "honor", fx: "",         icon: "star",  msg: "Happy Presidents' Day.",
                    bg: "#f5f8ff", fg: "#1e3a8a", s: ["#b91c1c", "#ffffff", "#1e3a8a"], when: function (y) { return key(1, nth(y, 1, 1, 3)); } },
    stpatricks:   { tone: "joy",   fx: "",         icon: "leaf",  msg: "Happy St. Patrick's Day. May the luck find you today.",
                    bg: "#f2faf4", fg: "#14532d", s: ["#15803d", "#86efac", "#15803d"], when: function () { return key(2, 17); } },
    easter:       { tone: "joy",   fx: "",         icon: "cross", msg: "He is risen. Happy Easter to you and your family.",
                    bg: "#fbf8ff", fg: "#3b2a5e", s: ["#c9a227", "#e9d5ff", "#c9a227"], when: function (y) { var e = easter(y); return key(e[0], e[1]); } },
    mothers:      { tone: "joy",   fx: "",         icon: "heart", msg: "Happy Mother's Day to every mom who made a house a home.",
                    bg: "#fff6f8", fg: "#7f1d4d", s: ["#db2777", "#fbcfe8", "#db2777"], when: function (y) { return key(4, nth(y, 4, 0, 2)); } },
    memorial:     { tone: "honor", fx: "",         icon: "star",  msg: "Memorial Day. We remember the Americans who gave everything for this country.",
                    bg: "#f4f6fa", fg: "#1f2a44", s: ["#1f2a44", "#8b1e2b", "#1f2a44"], when: function (y) { return key(4, nth(y, 4, 1, -1)); } },
    fathers:      { tone: "joy",   fx: "",         icon: "star",  msg: "Happy Father's Day to the dads who show up every single day.",
                    bg: "#f3f7fb", fg: "#1e3a5f", s: ["#1e3a5f", "#93c5fd", "#1e3a5f"], when: function (y) { return key(5, nth(y, 5, 0, 3)); } },
    juneteenth:   { tone: "honor", fx: "",         icon: "star",  msg: "Juneteenth. We celebrate freedom, for all of us.",
                    bg: "#fdf8ef", fg: "#3b2f0b", s: ["#b91c1c", "#15803d", "#c9a227"], when: function () { return key(5, 19); } },
    independence: { tone: "joy",   fx: "confetti", icon: "star",  msg: "Happy Independence Day. Land of the free, because of the brave.",
                    bg: "#f5f8ff", fg: "#1e3a8a", s: ["#b91c1c", "#ffffff", "#1e3a8a"], when: function () { return key(6, 4); } },
    labor:        { tone: "joy",   fx: "",         icon: "star",  msg: "Happy Labor Day. Thank you to everyone who builds this country.",
                    bg: "#f5f8ff", fg: "#1e3a8a", s: ["#1e3a8a", "#b91c1c", "#1e3a8a"], when: function (y) { return key(8, nth(y, 8, 1, 1)); } },
    patriot:      { tone: "honor", fx: "",         icon: "star",  msg: "September 11. We remember. We will never forget.",
                    bg: "#f4f6fa", fg: "#1f2a44", s: ["#1f2a44", "#6b7280", "#1f2a44"], when: function () { return key(8, 11); } },
    halloween:    { tone: "joy",   fx: "",         icon: "moon",  msg: "Happy Halloween. Have fun out there tonight and stay safe.",
                    bg: "#fff7ed", fg: "#7c2d12", s: ["#ea580c", "#1f2937", "#ea580c"], when: function () { return key(9, 31); } },
    veterans:     { tone: "honor", fx: "",         icon: "star",  msg: "Veterans Day. To every man and woman who served: thank you.",
                    bg: "#f4f6fa", fg: "#1f2a44", s: ["#1f2a44", "#8b1e2b", "#1f2a44"], when: function () { return key(10, 11); } },
    thanksgiving: { tone: "joy",   fx: "leaves",   icon: "leaf",  msg: "Happy Thanksgiving. Grateful for you, today and every day.",
                    bg: "#fdf6ec", fg: "#6b3410", s: ["#b45309", "#d97706", "#92400e"], when: function (y) { return key(10, nth(y, 10, 4, 4)); } },
    pearlharbor:  { tone: "honor", fx: "",         icon: "star",  msg: "Pearl Harbor Remembrance Day. We honor those who were lost.",
                    bg: "#f4f6fa", fg: "#1f2a44", s: ["#1f2a44", "#6b7280", "#1f2a44"], when: function () { return key(11, 7); } },
    christmaseve: { tone: "joy",   fx: "snow",     icon: "flake", msg: "Merry Christmas Eve. Slow down and soak it in tonight.",
                    bg: "#f3f8f4", fg: "#14532d", s: ["#b91c1c", "#15803d", "#b8860b"], when: function () { return key(11, 24); } },
    christmas:    { tone: "joy",   fx: "snow",     icon: "flake", msg: "Merry Christmas. Peace, joy and a full table to you and yours.",
                    bg: "#f3f8f4", fg: "#14532d", s: ["#b91c1c", "#15803d", "#b8860b"], when: function () { return key(11, 25); } },
    newyearseve:  { tone: "joy",   fx: "confetti", icon: "star",  msg: "Happy New Year's Eve. Finish strong and celebrate safe.",
                    bg: "#fdf9ee", fg: "#3b2f0b", s: ["#c9a227", "#1e3a8a", "#c9a227"], when: function () { return key(11, 31); } }
  };

  function pacificToday() {
    var p = {};
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(new Date()).forEach(function (x) { p[x.type] = x.value; });
      return p.year + "-" + p.month + "-" + p.day;
    } catch (e) { return ""; }
  }
  function holidayFor(ymd, list) {
    var y = +ymd.slice(0, 4), md = ymd.slice(5);
    for (var i = 0; i < list.length; i++) { var h = H[list[i]]; if (h && h.when(y) === md) return list[i]; }
    return "";
  }

  /* ---------- pick today ---------- */
  var q = {}, store = null;
  try { (location.search.slice(1) || "").split("&").forEach(function (kv) { var a = kv.split("="); q[a[0]] = decodeURIComponent(a[1] || ""); }); } catch (e) {}
  try { store = w.sessionStorage; } catch (e) {}
  var forced = q.festive || (store && store.getItem("festive")) || "";
  if (q.festive && store) { try { store.setItem("festive", q.festive); } catch (e) {} }
  var ymd = /^\d{4}-\d{2}-\d{2}$/.test(q.festive_date || "") ? q.festive_date : pacificToday();
  var id = forced === "off" ? "" : (H[forced] ? forced : (ymd ? holidayFor(ymd, APPROVED) : ""));

  w.Festive = { version: "1.1", today: ymd, active: id, approved: APPROVED, holidays: H, holidayFor: holidayFor,
    all: function (y) { var o = {}; for (var k in H) o[k] = y + "-" + H[k].when(y); return o; } };
  if (!id) return;

  /* ---------- paint (before first paint: no layout shift) ---------- */
  var h = H[id], banner = opt("banner") !== "off";
  var ICON = {
    flake: '<path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7M9 4l3 2 3-2M9 20l3-2 3 2" stroke="C" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
    star:  '<path d="M12 3l2.6 5.6 6.1.7-4.5 4.1 1.2 6L12 16.4 6.6 19.4l1.2-6-4.5-4.1 6.1-.7z" fill="C"/>',
    leaf:  '<path d="M5 19C5 10 11 4 20 4c0 9-6 15-15 15zm0 0l7-7" stroke="C" stroke-width="1.6" fill="none" stroke-linecap="round"/>',
    heart: '<path d="M12 20s-7-4.4-7-10a4 4 0 017-2.6A4 4 0 0119 10c0 5.6-7 10-7 10z" fill="C"/>',
    moon:  '<path d="M15 3a9 9 0 100 18 7 7 0 010-18z" fill="C"/>',
    cross: '<path d="M10.5 3h3v6h6v3h-6v9h-3v-9h-6V9h6z" fill="C"/>'
  };
  var svg = function (c) {
    return 'url("data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' + ICON[h.icon].replace(/C/g, c) + "</svg>") + '")';
  };
  var str = function (s) { return '"' + s.replace(/["\\]/g, "\\$&") + '"'; };
  var stripe = "linear-gradient(90deg," + h.s[0] + " 0 33%," + h.s[1] + " 33% 66%," + h.s[2] + " 66%)";
  var css =
    "html[data-festive]{--fx-accent:" + h.s[0] + ";--fx-bg:" + h.bg + ";--fx-fg:" + h.fg + "}" +
    (banner
      ? "html[data-festive] body::before{content:" + str(h.msg) + ";display:block;box-sizing:border-box;min-height:40px;margin:0;" +
        "padding:10px 16px 10px 44px;background:" + svg(h.s[0]) + " no-repeat 16px 50%/18px 18px," + h.bg + ";color:" + h.fg + ";" +
        "font:600 14px/20px system-ui,-apple-system,'Segoe UI',Roboto,sans-serif;letter-spacing:.01em;text-align:center;" +
        "border-bottom:3px solid " + h.s[0] + ";border-image:" + stripe + " 1;position:relative;z-index:1}" +
        "@media(max-width:600px){html[data-festive] body::before{font-size:13px;padding-left:40px;background-position:12px 50%,0 0}}"
      : "html[data-festive] body{border-top:3px solid " + h.s[0] + ";border-image:" + stripe + " 1}") +
    ".fx-badge{position:relative}.fx-badge::after{content:'';position:absolute;top:-6px;right:-10px;width:16px;height:16px;" +
    "background:" + svg(h.s[0]) + " center/contain no-repeat;pointer-events:none}" +
    "#fx-canvas{position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:2147483000;transition:opacity 1s}" +
    "@media print{html[data-festive] body::before,#fx-canvas{display:none!important}}";
  root.setAttribute("data-festive", id);
  root.setAttribute("data-festive-tone", h.tone);
  var st = d.createElement("style"); st.id = "fx-style"; st.textContent = css;
  (d.head || root).appendChild(st);

  function ready(fn) { d.readyState === "loading" ? d.addEventListener("DOMContentLoaded", fn) : fn(); }
  ready(function () {
    var sel = opt("logo"); if (sel) { try { var el = d.querySelector(sel); el && el.classList.add("fx-badge"); } catch (e) {} }
    motion();
  });

  /* ---------- one short, polite animation per visit ---------- */
  function motion() {
    if (h.tone !== "joy" || !h.fx || opt("motion") === "off") return;
    if (w.matchMedia && w.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    if (navigator.connection && navigator.connection.saveData) return;
    var seen = "fx-seen-" + id + "-" + ymd;
    if (!forced && store) { if (store.getItem(seen)) return; try { store.setItem(seen, "1"); } catch (e) {} }
    var c = d.createElement("canvas"); c.id = "fx-canvas"; c.setAttribute("aria-hidden", "true");
    var x = c.getContext && c.getContext("2d"); if (!x) return;
    d.body.appendChild(c);
    var dpr = Math.min(w.devicePixelRatio || 1, 2), W, Hh;
    function size() { W = c.width = innerWidth * dpr; Hh = c.height = innerHeight * dpr; }
    size(); addEventListener("resize", size);
    var N = innerWidth < 600 ? 28 : 55, P = [], cols = h.fx === "snow" ? ["#ffffff", "#cfe0f0", "#a9c1d9"] : h.s;
    for (var i = 0; i < N; i++) P.push({
      x: Math.random() * W, y: (Math.random() * .5 - .35) * Hh, r: (h.fx === "snow" ? 2 + Math.random() * 3 : 4 + Math.random() * 4) * dpr,
      vy: (h.fx === "snow" ? .6 + Math.random() * .8 : 1.2 + Math.random() * 1.6) * dpr, vx: (Math.random() - .5) * dpr,
      a: Math.random() * 6.28, va: (Math.random() - .5) * .1, c: cols[i % cols.length]
    });
    var t0 = 0, DUR = 6500;
    function frame(t) {
      t0 = t0 || t; var el = t - t0;
      x.clearRect(0, 0, W, Hh);
      for (var i = 0; i < P.length; i++) {
        var p = P[i]; p.y += p.vy; p.x += p.vx + Math.sin(p.a) * .4 * dpr; p.a += p.va;
        x.save(); x.translate(p.x, p.y); x.rotate(p.a); x.fillStyle = p.c;
        x.globalAlpha = h.fx === "snow" ? .85 : .9;
        if (h.fx === "snow") { x.beginPath(); x.arc(0, 0, p.r, 0, 6.28); x.fill(); x.strokeStyle = "rgba(0,0,0,.08)"; x.stroke(); }
        else if (h.fx === "leaves") { x.beginPath(); x.ellipse(0, 0, p.r * 1.3, p.r * .6, 0, 0, 6.28); x.fill(); }
        else x.fillRect(-p.r / 2, -p.r / 4, p.r, p.r / 2);
        x.restore();
      }
      if (el > DUR - 1000) c.style.opacity = "0";
      if (el < DUR) requestAnimationFrame(frame); else { c.remove(); removeEventListener("resize", size); }
    }
    requestAnimationFrame(frame);
  }
})();
