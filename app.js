/* Sigalion Labs: the sliding deck, titles that resolve out of notes, tubes that sort themselves,
   and the drifting notes behind it all. Plain JavaScript, no libraries, no network requests. */
(function () {
  "use strict";

  var body = document.body;
  var track = document.querySelector(".track");
  var panels = Array.prototype.slice.call(document.querySelectorAll(".panel"));
  if (!track || !panels.length) return;

  var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var COLORS = ["#ff6fa8", "#b48cff", "#6fd0ff", "#ffd36f", "#5fe0a0"];
  var SHAPES = "♪♫♩♬●◆▲■";
  var NOTES = "♪♫♩♬";
  var SLIDE_MS = reduced ? 1 : 950;

  body.classList.add("js");

  function pick(set) { return set.charAt(Math.floor(Math.random() * set.length)); }
  function all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  /* ---------- titles that resolve out of notes ---------- */

  function scramble(el) {
    var final = el.getAttribute("data-final");
    if (final === null) {
      final = el.textContent;
      el.setAttribute("data-final", final);
      el.setAttribute("aria-label", final);
    }
    if (reduced) { el.textContent = final; return; }
    if (el._scramble) cancelAnimationFrame(el._scramble);
    var start = performance.now();
    var duration = 650 + final.length * 40;
    function frame(now) {
      var progress = Math.min(1, (now - start) / duration);
      var settled = Math.floor(progress * final.length);
      var out = "";
      for (var i = 0; i < final.length; i++) {
        var ch = final.charAt(i);
        out += (i < settled || ch === " ") ? ch : pick(SHAPES);
      }
      el.textContent = out;
      if (progress < 1) el._scramble = requestAnimationFrame(frame);
      else el.textContent = final;
    }
    el._scramble = requestAnimationFrame(frame);
  }

  /* ---------- the deck ---------- */

  var index = 0;
  var locked = false;
  var navLinks = all(".index a");
  var prev = document.querySelector("[data-prev]");
  var next = document.querySelector("[data-next]");
  var counter = document.getElementById("now");
  var wipe = document.querySelector(".wipe");

  function pad(n) { return n < 10 ? "0" + n : String(n); }

  function render(instant) {
    if (instant) track.style.transition = "none";
    track.style.transform = "translateX(" + (-index * 100) + "vw)";
    if (instant) { void track.offsetWidth; track.style.transition = ""; }
    panels.forEach(function (panel, i) {
      var on = i === index;
      panel.classList.toggle("on", on);
      panel.setAttribute("aria-hidden", on ? "false" : "true");
      if (on) panel.removeAttribute("inert"); else panel.setAttribute("inert", "");
    });
    navLinks.forEach(function (a, i) {
      a.classList.toggle("on", i === index);
      if (i === index) a.setAttribute("aria-current", "true"); else a.removeAttribute("aria-current");
    });
    if (counter) counter.textContent = pad(index + 1);
    if (prev) prev.disabled = index === 0;
    if (next) next.disabled = index === panels.length - 1;
    var current = panels[index];
    setTimeout(function () {
      if (panels[index] !== current) return;
      all("[data-scramble]", current).forEach(scramble);
      play(current.id);
    }, instant ? 150 : 380);
  }

  function go(target) {
    if (locked || target < 0 || target >= panels.length || target === index) return;
    locked = true;
    index = target;
    if (wipe && !reduced) { wipe.classList.remove("go"); void wipe.offsetWidth; wipe.classList.add("go"); }
    render(false);
    if (history.replaceState) history.replaceState(null, "", "#" + panels[index].id);
    setTimeout(function () { locked = false; }, SLIDE_MS + 80);
  }

  all('a[href^="#"]').forEach(function (a) {
    a.addEventListener("click", function (e) {
      var target = document.getElementById(a.getAttribute("href").slice(1));
      var i = panels.indexOf(target);
      if (i >= 0) { e.preventDefault(); go(i); }
    });
  });
  if (prev) prev.addEventListener("click", function () { go(index - 1); });
  if (next) next.addEventListener("click", function () { go(index + 1); });

  document.addEventListener("keydown", function (e) {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    if (e.key === "ArrowRight" || e.key === "PageDown") { e.preventDefault(); go(index + 1); }
    else if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); go(index - 1); }
    else if (e.key === "Home") go(0);
    else if (e.key === "End") go(panels.length - 1);
  });

  /* The wheel scrolls a tall panel first, then moves to the next one. */
  var wheelSum = 0, wheelTimer;
  window.addEventListener("wheel", function (e) {
    var p = panels[index];
    if (p.scrollHeight > p.clientHeight + 4) {
      var atBottom = p.scrollTop + p.clientHeight >= p.scrollHeight - 2;
      var atTop = p.scrollTop <= 0;
      if ((e.deltaY > 0 && !atBottom) || (e.deltaY < 0 && !atTop)) return;
    }
    wheelSum += e.deltaY + e.deltaX;
    clearTimeout(wheelTimer);
    wheelTimer = setTimeout(function () { wheelSum = 0; }, 160);
    if (wheelSum > 60) { wheelSum = 0; go(index + 1); }
    else if (wheelSum < -60) { wheelSum = 0; go(index - 1); }
  }, { passive: true });

  var touchX = 0, touchY = 0;
  window.addEventListener("touchstart", function (e) {
    touchX = e.touches[0].clientX; touchY = e.touches[0].clientY;
  }, { passive: true });
  window.addEventListener("touchend", function (e) {
    var dx = e.changedTouches[0].clientX - touchX;
    var dy = e.changedTouches[0].clientY - touchY;
    if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) go(index + (dx < 0 ? 1 : -1));
  }, { passive: true });

  function fromHash() {
    var i = panels.indexOf(document.getElementById(location.hash.slice(1)));
    return i >= 0 ? i : 0;
  }
  window.addEventListener("hashchange", function () { go(fromHash()); });
  window.addEventListener("resize", function () { render(true); });

  /* ---------- tubes that sort themselves ---------- */

  var timers = [];
  function later(fn, ms) { timers.push(setTimeout(fn, ms)); }

  /* layers: [tube, color, slot] with slot 0 at the bottom */
  function makeTubes(host, count, layers) {
    host.innerHTML = "";
    var tubes = [];
    for (var i = 0; i < count; i++) {
      var t = document.createElement("div");
      t.className = "tube";
      host.appendChild(t);
      tubes.push(t);
    }
    layers.forEach(function (l) {
      var s = document.createElement("span");
      s.style.background = COLORS[l[1]];
      s.style.bottom = (l[2] * 25) + "%";
      tubes[l[0]].appendChild(s);
    });
    return tubes;
  }

  function pour(tubes, from, to, slot) {
    var s = tubes[from].lastChild;
    if (!s) return;
    tubes[to].appendChild(s);
    s.style.bottom = (slot * 25) + "%";
  }

  function play(id) {
    timers.forEach(clearTimeout);
    timers = [];
    var step = reduced ? 0 : 1;

    if (id === "plays") {
      var mini = document.getElementById("pour-demo");
      var t = makeTubes(mini, 3, [[0, 0, 0], [0, 2, 1], [1, 2, 0], [1, 0, 1]]);
      later(function () { pour(t, 0, 2, 0); }, 900 * step);
      later(function () { pour(t, 1, 0, 1); }, 1900 * step);
      all("#parts-demo .part").forEach(function (p, i) {
        p.classList.remove("lit"); p.style.background = "";
        later(function () { p.classList.add("lit"); p.style.background = p.getAttribute("data-color"); }, (1300 + i * 900) * step);
      });
    }

    if (id === "fair") {
      var big = makeTubes(document.getElementById("sort-demo"), 4,
        [[0, 0, 0], [0, 1, 1], [0, 0, 2], [1, 1, 0], [1, 0, 1], [1, 1, 2], [2, 2, 0], [2, 2, 1]]);
      /* seven pours that end with every tube one color */
      [[0, 3, 0], [1, 0, 2], [1, 3, 1], [0, 1, 1], [0, 1, 2], [3, 0, 1], [3, 0, 2]].forEach(function (m, i) {
        later(function () { pour(big, m[0], m[1], m[2]); }, (800 + i * 850) * step);
      });
    }
  }

  /* ---------- drifting notes behind everything ---------- */

  var canvas = document.getElementById("notes");
  if (canvas && canvas.getContext && !reduced) {
    var ctx = canvas.getContext("2d");
    var dots = [], dpr = 1, pointer = { x: -9999, y: -9999 }, running = true;

    var size = function () {
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.floor(window.innerWidth * dpr);
      canvas.height = Math.floor(window.innerHeight * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      dots = [];
      var n = Math.round(window.innerWidth * window.innerHeight / 9000);
      for (var i = 0; i < n; i++) {
        dots.push({
          x: Math.random() * window.innerWidth, y: Math.random() * window.innerHeight,
          v: 0.15 + Math.random() * 0.45, ch: pick(NOTES), c: COLORS[i % COLORS.length],
          s: 12 + Math.random() * 14, ph: Math.random() * 6.28
        });
      }
    };

    var tick = function (now) {
      if (!running) return;
      var w = window.innerWidth, h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);
      /* a soft pulse at 96 beats a minute */
      var beat = Math.pow(Math.max(0, Math.sin(now / 1000 * Math.PI * 1.6)), 12);
      for (var i = 0; i < dots.length; i++) {
        var d = dots[i];
        d.y -= d.v;
        d.x += Math.sin(now / 1400 + d.ph) * 0.25;
        if (d.y < -30) { d.y = h + 20; d.x = Math.random() * w; }
        var dx = d.x - pointer.x, dy = d.y - pointer.y;
        var near = Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 220);
        ctx.globalAlpha = Math.min(0.85, 0.12 + near * 0.7 + beat * 0.12);
        ctx.fillStyle = d.c;
        ctx.font = (d.s * (1 + near * 0.5)) + "px serif";
        ctx.fillText(d.ch, d.x, d.y);
      }
      requestAnimationFrame(tick);
    };

    window.addEventListener("pointermove", function (e) { pointer.x = e.clientX; pointer.y = e.clientY; }, { passive: true });
    window.addEventListener("resize", size);
    document.addEventListener("visibilitychange", function () {
      running = !document.hidden;
      if (running) requestAnimationFrame(tick);
    });
    size();
    requestAnimationFrame(tick);
  }

  index = fromHash();
  render(true);
})();
