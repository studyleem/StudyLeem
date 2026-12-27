/* StudyLeem AI — client-side rate limit + live countdown for free Gemini API protection.
   Protects the shared free Gemini quota while giving every student a clear, fair allowance
   and a live countdown showing when their limit resets. */
(function () {
  'use strict';
  var KEY = 'sl_leem_limit_v1';
  var MAX = 10;                  // max AI requests per window per browser
  var WINDOW_MS = 15 * 60 * 1000; // 15-minute rolling window

  function load() {
    var now = Date.now();
    try {
      var arr = JSON.parse(localStorage.getItem(KEY) || '[]');
      if (!Array.isArray(arr)) return [];
      return arr.filter(function (t) { return typeof t === 'number' && now - t < WINDOW_MS; });
    } catch (_) { return []; }
  }
  function save(arr) {
    try { localStorage.setItem(KEY, JSON.stringify(arr)); } catch (_) {}
  }
  function fmt(ms) {
    var s = Math.max(0, Math.ceil((ms || 0) / 1000));
    var m = Math.floor(s / 60);
    var r = s % 60;
    return m + ':' + (r < 10 ? '0' : '') + r;
  }
  function status() {
    var arr = load();
    save(arr);
    var used = arr.length;
    var left = Math.max(0, MAX - used);
    var locked = left === 0;
    var wait = arr.length ? Math.max(0, WINDOW_MS - (Date.now() - arr[0])) : 0;
    return { left: left, used: used, locked: locked, wait: wait, max: MAX };
  }
  function consume() {
    var arr = load();
    if (arr.length >= MAX) return false;
    arr.push(Date.now());
    save(arr);
    return true;
  }
  function refund() {
    var arr = load();
    if (arr.length) { arr.pop(); save(arr); }
  }
  function note(el, onChange) {
    var timer = null;
    function render() {
      var st = status();
      if (el) {
        el.style.display = 'block';
        if (st.locked) {
          el.classList.add('sl-locked');
          el.textContent = 'Free limit reached (' + st.max + '/' + st.max + ' used) — resets in ' + fmt(st.wait);
        } else {
          el.classList.remove('sl-locked');
          el.textContent = 'Free limit: ' + st.left + '/' + st.max + ' AI requests left' + (st.used > 0 ? ' (next slot in ' + fmt(st.wait) + ')' : '');
        }
      }
      if (onChange) onChange(st);
      if (st.used > 0 && !timer) {
        timer = setInterval(render, 1000);
      } else if (st.used === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    }
    render();
    return {
      refresh: render,
      stop: function () { if (timer) { clearInterval(timer); timer = null; } }
    };
  }

  window.LeemLimit = { status: status, consume: consume, refund: refund, note: note, fmt: fmt, MAX: MAX, WINDOW_MS: WINDOW_MS };
})();
