/* LeemAI Plus – loaded after leemai.js on /leemai only.
   1. Board selector: LeemAI answers for EVERY board in Pakistan (not only Federal / Punjab).
   2. My Papers: a "notebook" – the student adds his own sample / test papers, notes or photos; LeemAI answers, solves
      and makes quizzes from them. Files stay in THIS browser (IndexedDB). They are sent to the AI only together with a request
      and are never stored on the StudyLeem server.
   3. Exam Prep: mock tests + preparation tips for MDCAT, ECAT, NUST NET, NAT, GAT, ISSB ... (list in /exams.json) or any test
      the student names.
   4. My Progress: stats, weak topics and a JSON file the student can export / import. No accounts: everything is on the device. */
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var esc = function (s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); };
  var LS = {
    get: function (k, d) { try { var v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch (_) { return d; } },
    set: function (k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch (_) { return false; } }
  };
  var uid = function () { return Date.now().toString(36) + Math.random().toString(36).slice(2, 9); };
  var LETTERS = ['A', 'B', 'C', 'D'];
  var BKEYS = ['federal', 'punjab', 'sindh', 'kp', 'balochistan', 'ajk', 'gb', 'other'];

  /* ───────────────────────── board selector + request wrapper ───────────────────────── */
  var boardSel = $('ctxBoard');
  var aiBoard = LS.get('sl_ai_board', '') || (window.BOARD && BKEYS.indexOf(BOARD.key) > -1 ? BOARD.key : 'federal');
  if (BKEYS.indexOf(aiBoard) < 0) aiBoard = 'federal';
  if (boardSel) { boardSel.value = aiBoard; boardSel.addEventListener('change', function () { aiBoard = this.value; LS.set('sl_ai_board', aiBoard); }); }

  var useSrc = !!LS.get('sl_use_src', false);
  var cache = { text: [], images: [] };             // active papers, refreshed whenever the list changes

  function sourcePayload() {
    var out = {};
    if (cache.text.length) out.sources = cache.text.slice(0, 8).map(function (s) { return { name: s.name, text: s.text }; });
    if (cache.images.length) out.sourceImages = cache.images.slice(0, 3).map(function (s) { return s.img; });
    return out;
  }
  function hasPapers() { return cache.text.length > 0 || cache.images.length > 0; }

  if (window.fetch && !window.__slPlusFetch) {
    window.__slPlusFetch = true;
    var of = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        var u = typeof input === 'string' ? input : (input && input.url) || '';
        if (/\/api\/(ask|quiz|check|pdf-ai|exam|source)(\?|$)/.test(u) && init && typeof init.body === 'string' && init.body.charAt(0) === '{') {
          var o = JSON.parse(init.body);
          o.board = aiBoard;                                           // LeemAI follows the board chosen on this page
          if (useSrc && /\/api\/(ask|quiz)(\?|$)/.test(u) && o.action !== 'review' && !o.sources) Object.assign(o, sourcePayload());
          init = Object.assign({}, init, { body: JSON.stringify(o) });
        }
      } catch (_) {}
      return of(input, init);
    };
  }

  function api(path, payload) {
    var lim = window.LeemLimit;
    if (lim) {
      var st = lim.status();
      if (st.locked) return Promise.reject(new Error('Free limit reached (' + st.max + '/' + st.max + ' used). Resets in ' + lim.fmt(st.wait) + '.'));
      lim.consume();
      if (window.__slLimitNote) window.__slLimitNote.refresh();
    }
    return fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) }).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (d) {
        if (!d) throw new Error((r.status === 504 || r.status === 502 ? 'LeemAI took too long to answer. Please try again (for big papers or many questions, use fewer).' : 'Unexpected server response (HTTP ' + r.status + '). Please try again.'));
        if (!r.ok) throw new Error(d.detail || 'Something went wrong. Please try again.');
        return d;
      });
    }, function () { throw new Error('Could not connect to LeemAI. Please check your internet connection.'); })
    .catch(function (err) {
      if (lim) { lim.refund(); if (window.__slLimitNote) window.__slLimitNote.refresh(); }
      throw err;
    });
  }
  function ctx() { return { cls: ($('ctxClass') || {}).value || '10', subject: ($('ctxSubject') || {}).value || 'all' }; }

  /* ───────────────────────── tiny markdown-ish formatter (escape first, then format) ───────────────────────── */
  function fmt(text) {
    var lines = String(text || '').replace(/\r/g, '').split('\n'), out = '', para = [], list = '';
    var inline = function (s) { return esc(s).replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>').replace(/`([^`]+)`/g, '<code>$1</code>'); };
    var fp = function () { if (para.length) { out += '<p>' + para.map(inline).join('<br>') + '</p>'; para = []; } };
    var fl = function () { if (list) { out += '</' + list + '>'; list = ''; } };
    lines.forEach(function (ln) {
      var m;
      if ((m = ln.match(/^\s*[-*•]\s+(.*)$/))) { fp(); if (list !== 'ul') { fl(); out += '<ul>'; list = 'ul'; } out += '<li>' + inline(m[1]) + '</li>'; }
      else if ((m = ln.match(/^\s*\d+[.)]\s+(.*)$/))) { fp(); if (list !== 'ol') { fl(); out += '<ol>'; list = 'ol'; } out += '<li>' + inline(m[1]) + '</li>'; }
      else if (!ln.trim()) { fp(); fl(); }
      else { fl(); para.push(ln.replace(/^#+\s*/, '')); }
    });
    fp(); fl(); return out;
  }

  /* ───────────────────────── PROGRESS (localStorage only) ───────────────────────── */
  var PKEY = 'sl_progress_v1', MAXE = 1500;
  function loadP() { var p = LS.get(PKEY, null); if (!p || !Array.isArray(p.entries)) p = { v: 1, entries: [] }; return p; }
  function saveP(p) { if (p.entries.length > MAXE) p.entries = p.entries.slice(-MAXE); LS.set(PKEY, p); }
  function topicsOf(results, key) {
    var t = {};
    results.forEach(function (r) { var k = String(r[key] || r.topic || 'General').slice(0, 60); (t[k] = t[k] || [0, 0]); t[k][1]++; if (r.correct) t[k][0]++; });
    return t;
  }
  function addEntry(e) { var p = loadP(); e.id = uid(); e.t = Date.now(); e.board = aiBoard; p.entries.push(e); saveP(p); if ($('panelProgress') && $('panelProgress').classList.contains('active')) renderProgress(); }

  window.SLProgress = {
    logQuiz: function (o) {
      var res = o.results || [], right = res.filter(function (r) { return r.correct; }).length;
      addEntry({ kind: o.kind || 'quiz', cls: String(o.cls || ''), subject: String(o.subject || '').slice(0, 60), chapter: String(o.chapter || '').slice(0, 80), score: right, total: res.length, secs: o.secs | 0, topics: topicsOf(res, 'topic') });
    },
    logMock: function (o) {
      addEntry({ kind: 'mock', exam: String(o.exam || '').slice(0, 60), subject: String(o.exam || '').slice(0, 60), score: o.right, total: o.total, secs: o.secs | 0, topics: o.topics || {} });
    },
    logPaper: function (o) {
      var got = Number(o.got), total = Number(o.total);
      if (!isFinite(got) || !isFinite(total) || total <= 0) return;
      addEntry({ kind: 'paper', cls: String(o.cls || ''), subject: String(o.subject || '').slice(0, 60), score: got, total: total, secs: 0, topics: {} });
    }
  };

  function dayKey(t) { var d = new Date(t); return d.getFullYear() + '-' + (d.getMonth() + 1) + '-' + d.getDate(); }
  function stats() {
    var p = loadP(), E = p.entries, S = { n: E.length, q: 0, right: 0, bySub: {}, topics: {}, days: {}, series: [] };
    E.forEach(function (e) {
      var isQ = e.kind !== 'paper';
      if (isQ) { S.q += e.total; S.right += e.score; S.series.push(Math.round(e.score / Math.max(1, e.total) * 100)); }
      var sk = (e.subject || e.exam || 'General');
      var b = S.bySub[sk] = S.bySub[sk] || { right: 0, total: 0, n: 0, paper: e.kind === 'paper' };
      b.right += e.score; b.total += e.total; b.n++;
      Object.keys(e.topics || {}).forEach(function (k) {
        var t = S.topics[k + '|' + sk] = S.topics[k + '|' + sk] || { topic: k, subject: sk, r: 0, n: 0 };
        t.r += e.topics[k][0]; t.n += e.topics[k][1];
      });
      S.days[dayKey(e.t)] = 1;
    });
    var streak = 0, d = new Date();
    if (!S.days[dayKey(d)]) d.setDate(d.getDate() - 1);               // a streak is still alive if you practised yesterday
    while (S.days[dayKey(d)]) { streak++; d.setDate(d.getDate() - 1); }
    S.streak = streak;
    S.weak = Object.keys(S.topics).map(function (k) { return S.topics[k]; }).filter(function (t) { return t.n >= 3 && t.r / t.n < 0.6; })
      .sort(function (a, b) { return a.r / a.n - b.r / b.n; }).slice(0, 8);
    S.recent = E.slice(-10).reverse();
    return S;
  }

  function cleanEntry(e) {                                             // validate + sanitise anything that comes from an imported file
    if (!e || typeof e !== 'object') return null;
    var kinds = ['quiz', 'mock', 'paper'];
    var num = function (v, max) { v = Number(v); return isFinite(v) && v >= 0 ? Math.min(v, max) : 0; };
    var str = function (v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').slice(0, n); };
    var out = { id: str(e.id, 40), t: num(e.t, 4102444800000), kind: kinds.indexOf(e.kind) > -1 ? e.kind : 'quiz', board: BKEYS.indexOf(e.board) > -1 ? e.board : 'other',
      cls: str(e.cls, 3), subject: str(e.subject, 60), chapter: str(e.chapter, 80), exam: str(e.exam, 60), score: num(e.score, 100000), total: num(e.total, 100000), secs: num(e.secs, 86400 * 3), topics: {} };
    if (!out.id || !out.t || !out.total || out.score > out.total) return null;
    if (e.topics && typeof e.topics === 'object') Object.keys(e.topics).slice(0, 60).forEach(function (k) {
      var a = e.topics[k]; if (Array.isArray(a) && a.length === 2) { var n = num(a[1], 1000), r = Math.min(num(a[0], 1000), n); out.topics[str(k, 60)] = [r, n]; }
    });
    return out;
  }
  function importProgress(text) {
    var d; try { d = JSON.parse(text); } catch (_) { throw new Error('This is not a valid progress file (it is not JSON).'); }
    if (!d || typeof d !== 'object' || d.app !== 'StudyLeem LeemAI progress' || d.version !== 1 || !Array.isArray(d.entries)) throw new Error('This file is not a StudyLeem progress file.');
    var p = loadP(), have = {}; p.entries.forEach(function (e) { have[e.id] = 1; });
    var added = 0, skipped = 0;
    d.entries.slice(0, 3000).forEach(function (raw) { var e = cleanEntry(raw); if (!e) { skipped++; return; } if (have[e.id]) return; have[e.id] = 1; p.entries.push(e); added++; });
    p.entries.sort(function (a, b) { return a.t - b.t; });
    saveP(p);
    var papers = 0;
    if (Array.isArray(d.papers)) d.papers.slice(0, 8).forEach(function (x) {
      if (x && typeof x.text === 'string' && x.text.length > 20) { papers++; dbPut({ id: uid(), name: String(x.name || 'Imported paper').slice(0, 80), kind: 'text', text: x.text.slice(0, 60000), size: x.text.length, active: true, addedAt: Date.now() }); }
    });
    if (papers) refreshPapers();
    return { added: added, skipped: skipped, papers: papers };
  }
  function download(name, text) {
    var a = document.createElement('a'), url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
    a.href = url; a.download = name; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 500);
  }

  function pct(r, t) { return t ? Math.round(r / t * 100) : 0; }
  function barColor(p) { return p >= 70 ? '#16a34a' : p >= 40 ? '#f59e0b' : '#dc2626'; }
  var KIND = { quiz: 'Quiz', mock: 'Mock test', paper: 'Paper check' };

  function renderProgress() {
    var S = stats(), root = $('progressRoot');
    var acc = pct(S.right, S.q);
    var h = '<div class="lm-card"><h2>My progress</h2><p class="lm-sub">Every quiz, mock test and paper check you finish here is counted. <b>Nothing is sent to an account</b> – it lives only in this browser on this device.</p>';
    if (!S.n) h += '<div class="pl-empty">No activity yet. Take an AI quiz or a mock test and your progress will appear here.</div>';
    else {
      h += '<div class="pl-stats"><div><strong>' + S.n + '</strong><span>attempts</span></div><div><strong>' + S.q + '</strong><span>questions answered</span></div><div><strong style="color:' + barColor(acc) + '">' + acc + '%</strong><span>accuracy</span></div><div><strong>' + S.streak + '🔥</strong><span>day streak</span></div></div>';
      var last = S.series.slice(-14);
      if (last.length > 1) h += '<h3 class="pl-h">Your last ' + last.length + ' results</h3><div class="pl-spark" role="img" aria-label="Recent results">' + last.map(function (v) { return '<i style="height:' + Math.max(6, v) + '%;background:' + barColor(v) + '" title="' + v + '%"></i>'; }).join('') + '</div>';
      var subs = Object.keys(S.bySub).sort(function (a, b) { return S.bySub[b].n - S.bySub[a].n; }).slice(0, 10);
      h += '<h3 class="pl-h">By subject / test</h3>' + subs.map(function (k) {
        var b = S.bySub[k], p = pct(b.right, b.total);
        return '<div class="pl-row"><span class="pl-name">' + esc(k) + '</span><span class="pl-track"><i style="width:' + p + '%;background:' + barColor(p) + '"></i></span><span class="pl-val">' + p + '% · ' + b.n + '×</span></div>';
      }).join('');
      if (S.weak.length) h += '<h3 class="pl-h">Topics to practise (below 60%)</h3>' + S.weak.map(function (t, i) {
        return '<div class="pl-weak"><span><b>' + esc(t.topic) + '</b> <small>' + esc(t.subject) + ' · ' + t.r + '/' + t.n + ' right</small></span><button class="lm-btn" data-practise="' + i + '">Practise</button></div>';
      }).join('');
      h += '<h3 class="pl-h">Recent activity</h3>' + S.recent.map(function (e) {
        var p = pct(e.score, e.total);
        return '<div class="hist-row"><span>' + esc(KIND[e.kind] || 'Quiz') + ' · <b>' + esc(e.subject || e.exam || '') + '</b>' + (e.cls ? ' · Class ' + esc(e.cls) : '') + '</span><span><b style="color:' + barColor(p) + '">' + e.score + '/' + e.total + '</b> · ' + new Date(e.t).toLocaleDateString() + '</span></div>';
      }).join('');
    }
    h += '</div>';
    h += '<div class="lm-card"><h3>Move or back up your progress (no account needed)</h3><p class="lm-note">Download your progress as a <b>.json</b> file. On another browser or device, open LeemAI → My Progress and upload that file to continue. The file contains only your results, not your name or e-mail. Keep it somewhere safe – anyone with the file can see your scores.</p>' +
      '<label class="pl-chk"><input type="checkbox" id="plIncPapers"> Also include the text of my papers (not photos)</label>' +
      '<div class="lm-row"><button class="lm-btn primary" id="plExport">⬇ Download progress (.json)</button><label class="lm-btn" for="plImport" style="cursor:pointer">⬆ Upload progress file</label><input type="file" id="plImport" accept="application/json,.json" hidden><button class="lm-btn" id="plReset">Reset this device</button></div><div id="plMsg" class="lm-note" style="margin-top:.7rem" aria-live="polite"></div></div>';
    root.innerHTML = h;
    var msg = function (t, bad) { var m = $('plMsg'); m.textContent = t; m.style.color = bad ? '#b91c1c' : '#166534'; };
    $('plExport').onclick = function () {
      var d = { app: 'StudyLeem LeemAI progress', version: 1, exportedAt: new Date().toISOString(), entries: loadP().entries };
      var done = function () { download('studyleem-progress-' + new Date().toISOString().slice(0, 10) + '.json', JSON.stringify(d)); msg('Downloaded. Keep the file safe.'); };
      if ($('plIncPapers').checked) dbAll().then(function (list) { d.papers = list.filter(function (x) { return x.kind === 'text'; }).slice(0, 8).map(function (x) { return { name: x.name, text: x.text }; }); done(); });
      else done();
    };
    $('plImport').onchange = function () {
      var f = this.files[0]; this.value = ''; if (!f) return;
      if (f.size > 8 * 1024 * 1024) return msg('That file is too large to be a progress file.', true);
      f.text().then(function (t) {
        try { var r = importProgress(t); msg('Imported ' + r.added + ' result' + (r.added === 1 ? '' : 's') + (r.papers ? ', ' + r.papers + ' paper(s)' : '') + (r.skipped ? ' (' + r.skipped + ' invalid skipped)' : '') + '.'); setTimeout(renderProgress, 900); }
        catch (e) { msg(e.message, true); }
      });
    };
    $('plReset').onclick = function () { if (confirm('Delete all progress stored on this device? Download it first if you want to keep it.')) { LS.set(PKEY, { v: 1, entries: [] }); renderProgress(); } };
    root.querySelectorAll('[data-practise]').forEach(function (b) {
      b.onclick = function () {
        var t = S.weak[+b.dataset.practise], sel = $('ctxSubject');
        if (sel && Array.prototype.some.call(sel.options, function (o) { return o.value === t.subject; })) { sel.value = t.subject; sel.dispatchEvent(new Event('change')); }
        showTab('quiz'); var q = $('qChapter'); if (q) q.value = t.topic;
      };
    });
  }

  /* ───────────────────────── MY PAPERS (IndexedDB) ───────────────────────── */
  var mem = [], idb = null;
  function openDB() {
    if (idb) return idb;
    idb = new Promise(function (res) {
      try {
        var r = indexedDB.open('studyleem_papers', 1);
        r.onupgradeneeded = function () { r.result.createObjectStore('items', { keyPath: 'id' }); };
        r.onsuccess = function () { res(r.result); };
        r.onerror = function () { res(null); };
      } catch (_) { res(null); }
    });
    return idb;
  }
  function tx(mode, fn) {
    return openDB().then(function (db) {
      if (!db) return null;
      return new Promise(function (res) { var t = db.transaction('items', mode), s = t.objectStore('items'), out = fn(s); t.oncomplete = function () { res(out && out.result !== undefined ? out.result : true); }; t.onerror = function () { res(null); }; });
    });
  }
  function dbAll() { return tx('readonly', function (s) { return s.getAll(); }).then(function (r) { return Array.isArray(r) ? r : mem.slice(); }); }
  function dbPut(item) { return openDB().then(function (db) { if (!db) { mem.push(item); return; } return tx('readwrite', function (s) { s.put(item); }); }).then(function () { return refreshPapers(); }); }
  function dbDel(id) { mem = mem.filter(function (x) { return x.id !== id; }); return tx('readwrite', function (s) { s.delete(id); }).then(refreshPapers); }
  function dbClear() { mem = []; return tx('readwrite', function (s) { s.clear(); }).then(refreshPapers); }

  var papers = [];
  function refreshPapers() {
    return dbAll().then(function (list) {
      papers = list.sort(function (a, b) { return b.addedAt - a.addedAt; });
      var act = papers.filter(function (p) { return p.active !== false; });
      cache.text = act.filter(function (p) { return p.kind === 'text'; }).slice(0, 8);
      cache.images = act.filter(function (p) { return p.kind === 'image'; }).slice(0, 3);
      renderPapers();
    });
  }

  function loadImage(file) {
    return new Promise(function (res, rej) {
      var url = URL.createObjectURL(file), im = new Image();
      im.onload = function () { URL.revokeObjectURL(url); res(im); };
      im.onerror = function () { URL.revokeObjectURL(url); rej(new Error('This image type is not supported. Please use JPG or PNG.')); };
      im.src = url;
    });
  }
  function toJpeg(src, w, h, maxDim, q) {
    var k = Math.min(1, maxDim / Math.max(w, h)), c = document.createElement('canvas');
    c.width = Math.round(w * k); c.height = Math.round(h * k);
    var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(src, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', q);
  }
  var pdfReady = null;
  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (pdfReady) return pdfReady;
    pdfReady = new Promise(function (res, rej) {
      var s = document.createElement('script'); s.src = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js';
      s.onload = function () { try { pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js'; res(pdfjsLib); } catch (e) { rej(e); } };
      s.onerror = function () { pdfReady = null; rej(new Error('Could not load the PDF reader. Check your internet connection or paste the text instead.')); };
      document.head.appendChild(s);
    });
    return pdfReady;
  }
  function addPdf(file) {
    return loadPdfJs().then(function (lib) { return file.arrayBuffer().then(function (buf) { return lib.getDocument({ data: buf }).promise; }); }).then(function (pdf) {
      var n = Math.min(pdf.numPages, 30), txt = '', chain = Promise.resolve();
      for (var i = 1; i <= n; i++) (function (i) {
        chain = chain.then(function () { return pdf.getPage(i).then(function (pg) { return pg.getTextContent(); }).then(function (c) { txt += '\n' + c.items.map(function (x) { return x.str; }).join(' '); }); });
      })(i);
      return chain.then(function () {
        txt = txt.replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();
        if (txt.length >= 300) return dbPut({ id: uid(), name: file.name, kind: 'text', text: txt.slice(0, 60000), size: txt.length, active: true, addedAt: Date.now() }).then(function () { return 'Added "' + file.name + '" (' + n + ' page' + (n > 1 ? 's' : '') + (pdf.numPages > n ? ' of ' + pdf.numPages : '') + ').'; });
        // scanned PDF (no text layer): keep the first pages as pictures instead
        var pages = Math.min(pdf.numPages, 3), ch2 = Promise.resolve();
        for (var p = 1; p <= pages; p++) (function (p) {
          ch2 = ch2.then(function () { return pdf.getPage(p).then(function (pg) {
            var vp = pg.getViewport({ scale: 1.6 }), c = document.createElement('canvas'); c.width = vp.width; c.height = vp.height;
            return pg.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.then(function () {
              return dbPut({ id: uid(), name: file.name + ' (page ' + p + ')', kind: 'image', img: toJpeg(c, c.width, c.height, 1500, 0.75), size: 0, active: p <= 3, addedAt: Date.now() + p });
            });
          }); });
        })(p);
        return ch2.then(function () { return '"' + file.name + '" looks scanned, so the first ' + pages + ' page(s) were added as pictures. For all pages, add photos or paste the text.'; });
      });
    });
  }
  function addFiles(files) {
    var msg = $('ppMsg'), list = Array.prototype.slice.call(files), out = [];
    msg.className = 'lm-note'; msg.textContent = 'Reading…';
    var chain = Promise.resolve();
    list.forEach(function (f) {
      chain = chain.then(function () {
        if (f.size > 15 * 1024 * 1024) { out.push('"' + f.name + '" is larger than 15 MB – skipped.'); return; }
        var n = f.name.toLowerCase();
        if (/^image\//.test(f.type) || /\.(jpe?g|png|webp)$/.test(n)) return loadImage(f).then(function (im) { return dbPut({ id: uid(), name: f.name, kind: 'image', img: toJpeg(im, im.naturalWidth, im.naturalHeight, 1500, 0.75), size: 0, active: true, addedAt: Date.now() }); }).then(function () { out.push('Added photo "' + f.name + '".'); });
        if (f.type === 'application/pdf' || /\.pdf$/.test(n)) return addPdf(f).then(function (m) { out.push(m); });
        if (/^text\//.test(f.type) || /\.(txt|md|csv)$/.test(n)) return f.text().then(function (t) { t = t.trim(); if (!t) { out.push('"' + f.name + '" is empty.'); return; } return dbPut({ id: uid(), name: f.name, kind: 'text', text: t.slice(0, 60000), size: t.length, active: true, addedAt: Date.now() }).then(function () { out.push('Added "' + f.name + '".'); }); });
        out.push('"' + f.name + '": this file type is not supported. Use PDF, a photo (JPG/PNG), a .txt file, or paste the text.');
      }).catch(function (e) { out.push('"' + f.name + '": ' + (e && e.message || 'could not be read.')); });
    });
    return chain.then(function () { msg.textContent = out.join(' '); });
  }

  var lastPaperOut = '';
  function renderPapers() {
    var root = $('papersRoot'); if (!root) return;
    var imgs = papers.filter(function (p) { return p.kind === 'image'; }), txts = papers.filter(function (p) { return p.kind === 'text'; });
    var activeImgs = cache.images.length, activeTxt = cache.text.reduce(function (n, p) { return n + p.text.length; }, 0);
    var keep = $('ppOut') ? $('ppOut').innerHTML : '';
    var h = '<div class="lm-card"><h2>My Papers <small class="pl-badge">notebook</small></h2>' +
      '<p class="lm-sub">Add your own <b>sample paper, test paper, notes or textbook pages</b>. LeemAI can then <b>solve the paper</b>, <b>make revision notes</b>, <b>answer your questions</b> and <b>build quizzes</b> from exactly that material – for any board.</p>' +
      '<div class="pl-priv">🔒 <b>No account. Your files stay in this browser</b> (they are not uploaded to StudyLeem). When you ask LeemAI something with "Use my papers" switched on, the selected text/photos are sent to Google\'s Gemini AI together with that one request, and StudyLeem does not store them. Don\'t add anything private (ID cards, phone numbers, addresses).</div>' +
      '<div class="pl-drop" id="ppDrop"><input type="file" id="ppFile" multiple accept="application/pdf,image/*,.txt,.md,.csv" hidden><b>Drop files here</b> or <button class="lm-btn" id="ppPick" type="button">Choose files</button><div class="lm-note">PDF, photos (JPG/PNG), .txt. Up to 15 MB each.</div></div>' +
      '<details class="lm-more"><summary>Or paste text (a question paper, notes…)</summary><div class="lm-field" style="margin-top:.6rem"><label for="ppName">Name</label><input id="ppName" maxlength="80" placeholder="e.g. Physics test 2 – Chapter 4"></div><div class="lm-field" style="margin-top:.6rem"><label for="ppText">Text</label><textarea id="ppText" rows="6" maxlength="60000" placeholder="Paste the paper or notes here"></textarea></div><button class="lm-btn" id="ppAddText" type="button" style="margin-top:.6rem">Add text</button></details>' +
      '<div id="ppMsg" class="lm-note" style="margin-top:.7rem" aria-live="polite"></div></div>';
    h += '<div class="lm-card"><h3>Your papers (' + papers.length + ')</h3>';
    if (!papers.length) h += '<div class="pl-empty">Nothing added yet.</div>';
    else h += papers.map(function (p) {
      return '<div class="pl-item"><label><input type="checkbox" data-act="' + esc(p.id) + '"' + (p.active !== false ? ' checked' : '') + '> ' +
        (p.kind === 'image' ? '<img class="pl-thumb" alt="" src="' + esc(p.img) + '">' : '<span class="pl-ico">📄</span>') +
        '<span class="pl-nm">' + esc(p.name) + '<small>' + (p.kind === 'image' ? 'photo' : Math.round(p.size / 100) / 10 + 'k characters') + '</small></span></label><button class="lm-btn" data-del="' + esc(p.id) + '" aria-label="Remove ' + esc(p.name) + '">✕</button></div>';
    }).join('') + '<p class="lm-note">Ticked items are used: ' + cache.text.length + ' text (' + Math.round(activeTxt / 1000) + 'k characters), ' + activeImgs + ' photo' + (activeImgs === 1 ? '' : 's') + '. At most 8 texts and 3 photos are sent at once (45k characters).</p><button class="lm-btn" id="ppClear" type="button">Remove all</button>';
    h += '</div>';
    h += '<div class="lm-card"><h3>What do you want LeemAI to do?</h3>' +
      '<label class="pl-chk pl-big"><input type="checkbox" id="ppUse"' + (useSrc ? ' checked' : '') + '> <b>Use my papers in Ask LeemAI and AI Quiz</b></label>' +
      '<div class="lm-row"><button class="lm-btn primary" id="ppAnswers">Solve my paper (answer key)</button><button class="lm-btn" id="ppSummary">Revision notes</button><button class="lm-btn" id="ppQuiz">Quiz from my papers</button><button class="lm-btn" id="ppMock">Mock test in this style</button></div>' +
      '<div class="lm-field" style="margin-top:.8rem;max-width:240px"><label for="ppLang">Answer in</label><select id="ppLang"><option value="en">English</option><option value="ur">اردو (Urdu)</option><option value="roman">Roman Urdu</option></select></div>' +
      '<div id="ppOut" class="pl-out" aria-live="polite">' + keep + '</div></div>';
    root.innerHTML = h;
    wirePapers();
  }
  function setOut(html) { var o = $('ppOut'); if (o) o.innerHTML = html; }
  function runSource(action) {
    if (!hasPapers()) { setOut('<div class="lm-err">Tick at least one paper above (or add one) first.</div>'); return; }
    setOut('<div class="lm-loading" style="padding:1.5rem"><div class="lm-spin"></div>LeemAI is working on your paper…<div class="lm-note">This can take up to a minute for long papers.</div></div>');
    var c = ctx(), p = Object.assign({ action: action, class: c.cls, subject: c.subject, lang: ($('ppLang') || {}).value || 'en' }, sourcePayload());
    api('/api/source', p).then(function (d) {
      lastPaperOut = d.answer || '';
      setOut('<div class="pl-ans">' + fmt(d.answer) + (d.truncated ? '<p class="lm-note">The answer was cut because it was long. Ask again for the remaining questions in Ask LeemAI.</p>' : '') + '</div><div class="lm-row"><button class="lm-btn" id="ppCopy">Copy</button></div><p class="lm-note">AI can make mistakes – check important answers with your teacher or textbook.</p>');
      $('ppCopy').onclick = function () { try { navigator.clipboard.writeText(lastPaperOut); this.textContent = 'Copied ✓'; } catch (_) {} };
    }).catch(function (e) { setOut('<div class="lm-err">' + esc(e.message) + '</div>'); });
  }
  function wirePapers() {
    var drop = $('ppDrop');
    $('ppPick').onclick = function () { $('ppFile').click(); };
    $('ppFile').onchange = function () { addFiles(this.files); this.value = ''; };
    ['dragenter', 'dragover'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.add('on'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { drop.addEventListener(ev, function (e) { e.preventDefault(); drop.classList.remove('on'); }); });
    drop.addEventListener('drop', function (e) { if (e.dataTransfer && e.dataTransfer.files.length) addFiles(e.dataTransfer.files); });
    $('ppAddText').onclick = function () {
      var t = $('ppText').value.trim(), n = $('ppName').value.trim() || 'Pasted text';
      if (t.length < 20) { $('ppMsg').textContent = 'Please paste a little more text.'; return; }
      dbPut({ id: uid(), name: n.slice(0, 80), kind: 'text', text: t.slice(0, 60000), size: Math.min(t.length, 60000), active: true, addedAt: Date.now() });
    };
    $('papersRoot').querySelectorAll('[data-act]').forEach(function (c) { c.onchange = function () { var it = papers.filter(function (p) { return p.id === c.dataset.act; })[0]; if (it) { it.active = c.checked; dbPut(it); } }; });
    $('papersRoot').querySelectorAll('[data-del]').forEach(function (b) { b.onclick = function () { dbDel(b.dataset.del); }; });
    if ($('ppClear')) $('ppClear').onclick = function () { if (confirm('Remove all your papers from this browser?')) dbClear(); };
    $('ppUse').onchange = function () { useSrc = this.checked; LS.set('sl_use_src', useSrc); };
    $('ppAnswers').onclick = function () { runSource('answers'); };
    $('ppSummary').onclick = function () { runSource('summary'); };
    $('ppQuiz').onclick = function () {
      if (!hasPapers()) { setOut('<div class="lm-err">Tick at least one paper above first.</div>'); return; }
      useSrc = true; LS.set('sl_use_src', true); $('ppUse').checked = true; showTab('quiz');
      var b = $('qStart'); if (b) setTimeout(function () { b.click(); }, 60);
    };
    $('ppMock').onclick = function () {
      if (!hasPapers()) { setOut('<div class="lm-err">Tick at least one paper above first.</div>'); return; }
      showTab('exam'); setExamCustom();
    };
  }

  /* ───────────────────────── EXAM PREP ───────────────────────── */
  var EX = null, exSel = { key: 'mdcat' }, run = null, timer = null;
  function getExams() {
    if (EX) return Promise.resolve(EX);
    return fetch('/exams.json').then(function (r) { if (!r.ok) throw new Error('x'); return r.json(); }).then(function (d) { EX = d; return d; });
  }
  function setExamCustom() { exSel.key = 'custom'; renderExam(); }
  function curExam() { return EX.exams.filter(function (e) { return e.key === exSel.key; })[0] || null; }

  function renderExam() {
    var root = $('examRoot');
    if (!EX) { getExams().then(renderExam, function () { root.innerHTML = '<div class="lm-card"><div class="lm-err">Could not load the test list. Please refresh the page.</div></div>'; }); return; }
    clearInterval(timer);
    var e = curExam(), custom = exSel.key === 'custom';
    var h = '<div class="lm-card"><h2>Exam Prep &amp; Mock Tests</h2><p class="lm-sub">Timed AI mock tests, honest preparation tips and a score breakdown for <b>MDCAT, ECAT, NUST NET, FAST, NAT, GAT, NTHP, SAT, CSS, PPSC/FPSC, ISSB</b>, Cadet College – or <b>any test you name</b>. Add your own sample paper in <a href="#papers" data-go="papers">My Papers</a> and the mock follows its style.</p>' +
      '<div class="pl-priv">⚠️ Practice only. Test patterns, syllabi and dates change every year – always check the official notification. AI questions are <b>not real past papers</b>, and "likely focus areas" are an AI estimate, never leaked or guaranteed questions.</div>' +
      '<div class="lm-grid"><div class="lm-field"><label for="exSel">Test</label><select id="exSel">' + EX.exams.map(function (x) { return '<option value="' + x.key + '"' + (x.key === exSel.key ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '<option value="custom"' + (custom ? ' selected' : '') + '>My own test (type its name)…</option></select></div>';
    if (custom) h += '<div class="lm-field"><label for="exName">Test name</label><input id="exName" maxlength="80" placeholder="e.g. NTS Cadet, Army Aptitude, Scholarship test" value="' + esc(exSel.name || '') + '"></div></div><div class="lm-field" style="margin-bottom:1rem"><label for="exSyl">Syllabus / topics (optional)</label><textarea id="exSyl" rows="3" maxlength="3000" placeholder="Paste the syllabus or list of topics">' + esc(exSel.syl || '') + '</textarea></div><div class="lm-grid">';
    else h += '<div class="lm-field"><label for="exSec">Section</label><select id="exSec"><option value="all">All sections (full mock)</option>' + e.sections.map(function (s) { return '<option>' + esc(s.name) + '</option>'; }).join('') + '</select></div>';
    h += '<div class="lm-field"><label for="exCount">Questions</label><select id="exCount">' + [10, 20, 30, 40, 50].map(function (n) { return '<option' + (n === 20 ? ' selected' : '') + '>' + n + '</option>'; }).join('') + '</select></div>' +
      '<div class="lm-field"><label for="exLevel">Difficulty</label><select id="exLevel"><option value="mixed">Mixed</option><option value="easy">Easy</option><option value="medium">Medium</option><option value="hard">Hard (merit level)</option></select></div>' +
      '<div class="lm-field"><label for="exNeg">Negative marking</label><select id="exNeg"><option value="0">None</option><option value="0.25">¼ mark per wrong</option><option value="0.333">⅓ mark per wrong</option></select></div>' +
      '<div class="lm-field"><label for="exLang">Language</label><select id="exLang"><option value="en">English</option><option value="ur">اردو (Urdu)</option><option value="roman">Roman Urdu</option></select></div></div>';
    if (!custom && e) h += '<p class="lm-note"><b>' + esc(e.full) + '</b> · for ' + esc(e.for) + ' · conducted by ' + esc(e.body) + '.' + (e.note ? ' ' + esc(e.note) : '') + (e.verify ? ' <b>Please confirm this test\'s official details – the sections below are only a general guess.</b>' : '') + '</p>';
    h += '<label class="pl-chk"><input type="checkbox" id="exUse"' + (hasPapers() ? '' : ' disabled') + (hasPapers() && (useSrc || custom) ? ' checked' : '') + '> Base the questions on my papers' + (hasPapers() ? '' : ' (add one in My Papers first)') + '</label>' +
      '<div class="lm-err" id="exErr" hidden></div><div class="lm-row"><button class="lm-btn primary" id="exStart">▶ Start mock test</button><button class="lm-btn" id="exTips">💡 Preparation tips &amp; likely focus areas</button></div></div><div id="exTipsOut"></div>';
    root.innerHTML = h;
    $('exSel').onchange = function () { exSel.key = this.value; renderExam(); };
    var go = root.querySelector('[data-go]'); if (go) go.onclick = function (ev) { ev.preventDefault(); showTab('papers'); };
    var form = function () {
      var o = { exam: exSel.key === 'custom' ? '' : exSel.key, count: +$('exCount').value, difficulty: $('exLevel').value, lang: $('exLang').value, section: $('exSec') ? $('exSec').value : 'all' };
      if (custom) { o.customName = ($('exName').value || '').trim(); o.customSyllabus = ($('exSyl').value || '').trim(); exSel.name = o.customName; exSel.syl = o.customSyllabus; }
      if ($('exUse') && $('exUse').checked) Object.assign(o, sourcePayload());
      o.neg = +$('exNeg').value; return o;
    };
    var err = function (m) { var x = $('exErr'); x.textContent = m || ''; x.hidden = !m; };
    $('exStart').onclick = function () { var o = form(); if (custom && !o.customName) return err('Please type the name of your test.'); err(''); startMock(o); };
    $('exTips').onclick = function () {
      var o = form(); if (custom && !o.customName) return err('Please type the name of your test.'); err('');
      $('exTipsOut').innerHTML = '<div class="lm-loading"><div class="lm-spin"></div>LeemAI is preparing your tips…</div>';
      var p = { action: 'tips', exam: o.exam, customName: o.customName, customSyllabus: o.customSyllabus, lang: o.lang }; if (o.sources) p.sources = o.sources; if (o.sourceImages) p.sourceImages = o.sourceImages;
      api('/api/exam', p).then(drawTips).catch(function (e) { $('exTipsOut').innerHTML = '<div class="lm-err">' + esc(e.message) + '</div>'; });
    };
  }
  function drawTips(d) {
    var li = function (a) { return a.length ? '<ul>' + a.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : ''; };
    var h = '<div class="lm-card ai-fb"><h3>💡 ' + esc(d.exam) + ' – preparation guide</h3><div class="pl-priv">' + esc(d.disclaimer) + '</div>';
    if (d.overview) h += '<p style="font-size:.92rem;line-height:1.65">' + esc(d.overview) + '</p>';
    if (d.high_yield.length) h += '<h4 class="pl-h">Likely focus areas (AI estimate)</h4>' + d.high_yield.map(function (x) { return '<div class="tipbox"><b>' + esc(x.area) + '</b>' + (x.why ? ' – ' + esc(x.why) : '') + (x.practise ? '<br><small>Practise: ' + esc(x.practise) + '</small>' : '') + '</div>'; }).join('');
    if (d.plan.length) h += '<h4 class="pl-h">Study plan</h4><ul>' + d.plan.map(function (x) { return '<li><b>' + esc(x.period) + ':</b> ' + esc(x.focus) + '</li>'; }).join('') + '</ul>';
    if (d.common_mistakes.length) h += '<h4 class="pl-h">Common mistakes</h4>' + li(d.common_mistakes);
    if (d.time_strategy.length) h += '<h4 class="pl-h">Time strategy</h4>' + li(d.time_strategy);
    if (d.exam_day.length) h += '<h4 class="pl-h">Exam day</h4>' + li(d.exam_day);
    h += '<p class="lm-note"><b>Check officially:</b> ' + esc(d.verify) + '</p></div>';
    $('exTipsOut').innerHTML = h;
    $('exTipsOut').scrollIntoView && $('exTipsOut').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  function startMock(o) {
    var root = $('examRoot'), e = curExam(), n = o.count, chunks = [], left = n;
    while (left > 0) { var c = Math.min(10, left); chunks.push(c); left -= c; }
    root.innerHTML = '<div class="lm-card"><div class="lm-loading"><div class="lm-spin"></div><div>Building your ' + esc(e ? e.name : o.customName) + ' mock test (' + n + ' questions)…</div><div class="lm-note" style="margin-top:.4rem">About ' + (chunks.length > 1 ? '20–40' : '10–20') + ' seconds.</div></div></div>';
    var base = Object.assign({}, o); delete base.count; delete base.neg;
    Promise.all(chunks.map(function (c) { return api('/api/exam', Object.assign({ action: 'mock' }, base, { count: c })).then(function (d) { return d; }, function (err) { return { error: err }; }); })).then(function (rs) {
      var qs = [], seen = {}, title = '', firstErr = null;
      rs.forEach(function (r) { if (r.error) { firstErr = firstErr || r.error; return; } title = title || r.title; r.questions.forEach(function (q) { var k = q.q.slice(0, 60); if (!seen[k]) { seen[k] = 1; qs.push(q); } }); });
      if (qs.length < 3) throw firstErr || new Error('LeemAI could not build the mock test. Please try again.');
      var secPerQ = (e && e.secPerQ) || 60;
      run = { exam: e ? e.name : o.customName, title: title, qs: qs, ans: new Array(qs.length).fill(-1), flag: {}, i: 0, neg: o.neg || 0, secs: Math.ceil(qs.length * secPerQ), start: Date.now(), lang: o.lang, partial: firstErr ? true : false };
      drawRun();
    }).catch(function (err) { renderExam(); var x = $('exErr'); if (x) { x.textContent = err.message; x.hidden = false; } });
  }
  function fmtT(s) { s = Math.max(0, s); return Math.floor(s / 60) + ':' + ('0' + (s % 60)).slice(-2); }
  function tickMock() {
    if (!run) return clearInterval(timer);
    var left = run.secs - Math.floor((Date.now() - run.start) / 1000), el = $('mkTime');
    if (el) { el.textContent = fmtT(left); el.style.color = left < 300 ? '#dc2626' : ''; }
    if (left <= 0) { clearInterval(timer); finishMock(true); }
  }
  function drawRun() {
    var r = run, q = r.qs[r.i], root = $('examRoot');
    var secs = []; r.qs.forEach(function (x) { if (secs.indexOf(x.section) < 0) secs.push(x.section); });
    var h = '<div class="lm-card"><div class="qz-head"><span>' + esc(r.exam) + ' · Q ' + (r.i + 1) + ' / ' + r.qs.length + '</span><span class="qz-topic">' + esc(q.section) + '</span><span>⏳ <b id="mkTime">' + fmtT(r.secs - Math.floor((Date.now() - r.start) / 1000)) + '</b></span></div>' +
      '<div class="qz-bar"><i style="width:' + Math.round((r.i + 1) / r.qs.length * 100) + '%"></i></div><p class="qz-q">' + esc(q.q) + '</p><div class="qz-opts">' +
      q.options.map(function (o, i) { return '<button class="qz-opt' + (r.ans[r.i] === i ? ' sel' : '') + '" data-o="' + i + '"><b>' + LETTERS[i] + '</b><span>' + esc(o) + '</span></button>'; }).join('') + '</div>' +
      '<div class="qz-nav"><button class="lm-btn" id="mkPrev"' + (r.i ? '' : ' disabled') + '>← Previous</button><button class="lm-btn" id="mkFlag">' + (r.flag[r.i] ? '★ Flagged' : '☆ Flag') + '</button><button class="lm-btn" id="mkClear">Clear</button><button class="lm-btn primary" id="mkNext"' + (r.i < r.qs.length - 1 ? '' : ' disabled') + '>Next →</button></div>' +
      '<div class="qz-dots">' + r.qs.map(function (_, i) { return '<button data-g="' + i + '" class="' + (r.ans[i] >= 0 ? 'done ' : '') + (i === r.i ? 'cur ' : '') + (r.flag[i] ? 'flag' : '') + '">' + (i + 1) + '</button>'; }).join('') + '</div>' +
      '<div class="lm-row"><button class="lm-btn primary" id="mkFinish">Finish test</button><button class="lm-btn" id="mkQuit">Quit</button></div><p class="lm-note" style="margin-top:.6rem">Answered ' + r.ans.filter(function (a) { return a >= 0; }).length + ' of ' + r.qs.length + (r.neg ? ' · negative marking ' + r.neg + ' per wrong answer' : '') + (r.partial ? ' · some questions could not be generated, so this test is shorter' : '') + '. Keys: 1–4 choose, ← → move.</p></div>';
    root.innerHTML = h;
    root.querySelectorAll('[data-o]').forEach(function (b) { b.onclick = function () { r.ans[r.i] = +b.dataset.o; drawRun(); }; });
    root.querySelectorAll('[data-g]').forEach(function (b) { b.onclick = function () { r.i = +b.dataset.g; drawRun(); }; });
    $('mkPrev').onclick = function () { if (r.i > 0) { r.i--; drawRun(); } };
    $('mkNext').onclick = function () { if (r.i < r.qs.length - 1) { r.i++; drawRun(); } };
    $('mkFlag').onclick = function () { r.flag[r.i] = !r.flag[r.i]; drawRun(); };
    $('mkClear').onclick = function () { r.ans[r.i] = -1; drawRun(); };
    $('mkFinish').onclick = function () { var l = r.ans.filter(function (a) { return a < 0; }).length; if (l && !confirm(l + ' question' + (l > 1 ? 's are' : ' is') + ' unanswered. Finish the test?')) return; finishMock(false); };
    $('mkQuit').onclick = function () { if (confirm('Quit this mock test? Your answers will be lost.')) { clearInterval(timer); run = null; renderExam(); } };
    clearInterval(timer); timer = setInterval(tickMock, 1000);
  }
  document.addEventListener('keydown', function (e) {
    if (!run || !$('panelExam').classList.contains('active') || !$('mkNext') || /INPUT|TEXTAREA|SELECT/.test(document.activeElement.tagName)) return;
    var i = '1234'.indexOf(e.key); if (i < 0) i = 'abcd'.indexOf(e.key.toLowerCase());
    if (i >= 0 && i < 4) { run.ans[run.i] = i; drawRun(); }
    else if (e.key === 'ArrowRight' && run.i < run.qs.length - 1) { run.i++; drawRun(); } else if (e.key === 'ArrowLeft' && run.i > 0) { run.i--; drawRun(); }
  });

  function finishMock(auto) {
    clearInterval(timer);
    var r = run; if (!r) return; run = null;
    var used = Math.min(r.secs, Math.floor((Date.now() - r.start) / 1000));
    var right = 0, wrong = 0, skipped = 0, secMap = {};
    var results = r.qs.map(function (q, i) {
      var a = r.ans[i], ok = a === q.answer;
      if (a < 0) skipped++; else if (ok) right++; else wrong++;
      var s = secMap[q.section] = secMap[q.section] || { r: 0, w: 0, s: 0, n: 0 }; s.n++; if (a < 0) s.s++; else if (ok) s.r++; else s.w++;
      return { topic: q.topic, section: q.section, q: q.q, correct: ok, skipped: a < 0, chosen: a >= 0 ? q.options[a] : '', right: q.options[q.answer] };
    });
    var marks = Math.round((right - wrong * r.neg) * 100) / 100, p = pct(right, r.qs.length);
    window.SLProgress.logMock({ exam: r.exam, right: right, total: r.qs.length, secs: used, topics: topicsOf(results, 'section') });
    var color = barColor(p);
    var h = '<div class="lm-card"><div class="sc-top"><div class="sc-ring" style="--p:' + p + ';--c:' + color + '"><div><strong>' + p + '%</strong><span>' + right + ' / ' + r.qs.length + '</span></div></div><div class="sc-meta"><h2>' + esc(r.exam) + ' mock result' + (auto ? ' <small>(time up)</small>' : '') + '</h2>' +
      '<div class="sc-pills"><span class="sc-pill g">✓ ' + right + ' correct</span><span class="sc-pill r">✗ ' + wrong + ' wrong</span><span class="sc-pill o">' + skipped + ' skipped</span><span class="sc-pill">⏱ ' + fmtT(used) + '</span>' + (r.neg ? '<span class="sc-pill">Marks after negative marking: ' + marks + '</span>' : '') + '</div></div></div>' +
      '<h3 class="pl-h">By section</h3>' + Object.keys(secMap).map(function (k) { var s = secMap[k], sp = pct(s.r, s.n); return '<div class="pl-row"><span class="pl-name">' + esc(k) + '</span><span class="pl-track"><i style="width:' + sp + '%;background:' + barColor(sp) + '"></i></span><span class="pl-val">' + s.r + '/' + s.n + '</span></div>'; }).join('') + '</div>' +
      '<div class="lm-card ai-fb" id="mkFb"><div class="lm-loading" style="padding:1.2rem"><div class="lm-spin"></div>LeemAI is reviewing your test…</div></div>' +
      '<div class="lm-card"><h3>Review your answers</h3><div class="rv-filter"><button class="lm-btn primary" data-f="all">All</button><button class="lm-btn" data-f="wrong">Only mistakes</button></div><div id="mkReview"></div></div>' +
      '<div class="lm-row"><button class="lm-btn primary" id="mkAgain">New mock test</button><button class="lm-btn" id="mkProg">See my progress</button></div>';
    $('examRoot').innerHTML = h;
    var drawRv = function (f) {
      $('mkReview').innerHTML = r.qs.map(function (q, i) {
        var res = results[i]; if (f === 'wrong' && res.correct) return '';
        return '<div class="rv-item ' + (res.correct ? 'ok' : res.skipped ? 'skip' : 'bad') + '"><div class="rv-q">' + (i + 1) + '. ' + esc(q.q) + ' <small>[' + esc(q.section) + ']</small></div>' +
          q.options.map(function (o, k) { var c = k === q.answer ? 'right' : (k === r.ans[i] ? 'wrong' : ''); return '<div class="rv-opt ' + c + '">' + LETTERS[k] + '. ' + esc(o) + (k === q.answer ? ' ✓' : k === r.ans[i] ? ' ✗ (your answer)' : '') + '</div>'; }).join('') +
          (res.skipped ? '<div class="lm-note">You skipped this question.</div>' : '') + (q.explanation ? '<div class="rv-exp"><b>Why:</b> ' + esc(q.explanation) + '</div>' : '') + '</div>';
      }).join('') || '<p class="lm-note">Perfect score – no mistakes to review! 🎉</p>';
    };
    drawRv('all');
    $('examRoot').querySelectorAll('[data-f]').forEach(function (b) { b.onclick = function () { $('examRoot').querySelectorAll('[data-f]').forEach(function (x) { x.classList.remove('primary'); }); b.classList.add('primary'); drawRv(b.dataset.f); }; });
    $('mkAgain').onclick = renderExam; $('mkProg').onclick = function () { showTab('progress'); };
    $('panelExam').scrollTop = 0;
    api('/api/quiz', { action: 'review', subject: r.exam + ' mock test', lang: r.lang, seconds: used, results: results.map(function (x) { return { topic: x.section + ' – ' + x.topic, q: x.q, correct: x.correct, skipped: x.skipped, chosen: x.chosen, right: x.right }; }) }).then(function (d) {
      var f = '<h3>✨ LeemAI review &amp; suggestions</h3>';
      if (d.summary) f += '<p style="font-size:.92rem;line-height:1.65">' + esc(d.summary) + '</p>';
      if (d.weak_topics && d.weak_topics.length) f += '<h4 class="pl-h">Focus on these topics</h4>' + d.weak_topics.map(function (w) { return '<div class="tipbox"><b>' + esc(w.topic) + ':</b> ' + esc(w.tip) + '</div>'; }).join('');
      if (d.study_plan && d.study_plan.length) f += '<h4 class="pl-h">Your study plan</h4><ul>' + d.study_plan.map(function (s) { return '<li>' + esc(s) + '</li>'; }).join('') + '</ul>';
      if (d.encouragement) f += '<div class="enc">' + esc(d.encouragement) + '</div>';
      if ($('mkFb')) $('mkFb').innerHTML = f;
    }).catch(function (e) { if ($('mkFb')) $('mkFb').innerHTML = '<div class="lm-note">AI review unavailable: ' + esc(e.message) + '</div>'; });
  }

  /* ───────────────────────── tabs ───────────────────────── */
  var PANELS = { papers: 'panelPapers', exam: 'panelExam', progress: 'panelProgress' };
  var built = {};
  function showTab(name, noHash) {
    if (!PANELS[name]) { var t = document.querySelector('.lm-tab[data-tab="' + name + '"]'); if (t) t.click(); return; }
    document.querySelectorAll('.lm-panel').forEach(function (p) { p.classList.toggle('active', p.id === PANELS[name]); });
    document.querySelectorAll('.lm-tab').forEach(function (b) { var on = b.dataset.tab === name; b.classList.toggle('active', on); b.setAttribute('aria-selected', on); });
    if (!noHash) { try { history.replaceState(null, '', '#' + name); } catch (_) {} }
    if (name === 'papers') { if (!built.papers) { built.papers = 1; refreshPapers(); } else renderPapers(); }
    if (name === 'exam') { if (!run) renderExam(); }
    if (name === 'progress') renderProgress();
  }
  window.SLPlus = { useSources: function () { return useSrc && hasPapers(); }, board: function () { return aiBoard; }, showTab: showTab };
  document.querySelectorAll('.lm-tab').forEach(function (b) {
    b.addEventListener('click', function () {
      var n = b.dataset.tab;
      if (PANELS[n]) showTab(n);
      else Object.keys(PANELS).forEach(function (k) { $(PANELS[k]).classList.remove('active'); });   // leemai.js has already switched to its own panel
    });
  });
  window.addEventListener('hashchange', function () { var n = location.hash.slice(1); if (PANELS[n]) showTab(n, true); else Object.keys(PANELS).forEach(function (k) { $(PANELS[k]).classList.remove('active'); }); });
  refreshPapers().then(function () { var n = location.hash.slice(1); if (PANELS[n]) showTab(n, true); });
})();
