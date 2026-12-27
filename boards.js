/* StudyLeem – boards (Federal Board / Punjab Board / future boards)
   Loaded as a normal <script> in the <head> of EVERY page, before the other scripts.

   What it does
   1. Defines the boards (name, URL prefix, colour, class stage names) and works out the CURRENT board:
        /fbise/...  -> Federal Board        /punjab/...  -> Punjab Board
        any other page (home, blog, LeemAI...) -> the board the visitor chose last (saved on the device), default Federal.
   2. Adds the Board switcher to the header (desktop + mobile) and to the mobile menu.
   3. Points the header / menu / footer links at the current board and fills data-b="..." placeholders.
   4. Shows the Facebook / Instagram / YouTube ... icons in the footer (links come from the admin panel -> Firestore siteSettings/social)
      and adds them to the page's structured data (schema.org sameAs) so Google can connect the profiles to the website.

   To add a future board (e.g. Oxford): add one entry to BOARDS below, one rewrite block in vercel.json and a Drive script copy – nothing else.
*/
(function () {
  'use strict';

  var BOARDS = {
    federal: {
      key: 'federal', slug: 'fbise', base: '/fbise', short: 'FBISE', name: 'Federal Board',
      alt: 'Federal Board (FBISE)', long: 'Federal Board of Intermediate and Secondary Education (FBISE), Islamabad',
      city: 'Islamabad', color: '#2563eb', dark: '#1d4ed8', soft: '#dbeafe',
      classes: [5, 6, 7, 8, 9, 10, 11, 12], range: '5 to 12',      // study material (notes, books, PDFs) exists for these classes
      stages: { '5': 'Primary', '6': 'Middle', '7': 'Middle', '8': 'Middle', '9': 'SSC Part 1', '10': 'SSC Part 2', '11': 'HSSC Part 1', '12': 'HSSC Part 2' }
    },
    punjab: {
      key: 'punjab', slug: 'punjab', base: '/punjab', short: 'Punjab Board', name: 'Punjab Board',
      alt: 'Punjab Board (BISE Punjab)', long: 'Punjab Boards of Intermediate and Secondary Education (BISE Punjab), Lahore',
      city: 'Lahore', color: '#059669', dark: '#047857', soft: '#d1fae5',
      classes: [9, 10, 11, 12], range: '9 to 12',                    // Punjab Board study material: Class 9-12 only
      stages: { '9': 'Matric Part 1', '10': 'Matric Part 2', '11': 'Intermediate Part 1', '12': 'Intermediate Part 2' }
    }
  };
  var ORDER = ['federal', 'punjab'];
  var STORE = 'sl_board';

  function bySlug(s) { for (var k in BOARDS) if (BOARDS[k].slug === s) return BOARDS[k]; return null; }
  function saved() { try { var v = localStorage.getItem(STORE); return BOARDS[v] ? v : ''; } catch (_) { return ''; } }
  function save(k) { try { localStorage.setItem(STORE, k); } catch (_) {} }

  var seg = location.pathname.split('/')[1] || '';
  var onBoardPage = !!bySlug(seg);
  var current = onBoardPage ? bySlug(seg) : BOARDS[saved() || 'federal'];
  if (onBoardPage) save(current.key);                       // remember the last board the visitor browsed

  current.classLabel = function (c) { var s = current.stages[String(c)]; return 'Class ' + c + (s && +c > 8 ? ' – ' + s : ''); };
  current.stageOf = function (c) { return current.stages[String(c)] || ''; };

  window.BOARDS = BOARDS;
  window.BOARD_ORDER = ORDER;
  window.BOARD = current;
  window.boardByKey = function (k) { return BOARDS[k] || BOARDS.federal; };
  window.boardBase = function (k) { return (BOARDS[k] || BOARDS.federal).base; };
  window.isBoardPage = onBoardPage;
  document.documentElement.setAttribute('data-board', current.key);

  /* ───────────── switching ───────────── */
  function targetPath(key) {
    var t = BOARDS[key], parts = location.pathname.split('/').filter(Boolean);
    if (!onBoardPage) return null;
    var p = '/' + t.slug;
    if (parts[1] && /^\d{1,2}$/.test(parts[1])) p += '/' + parts[1];                         // /fbise/9[/physics...] -> /punjab/9
    else if (parts[1]) p += '/' + parts[1] + (parts[2] && /^\d{1,2}$/.test(parts[2]) ? '/' + parts[2] : '');   // /fbise/notes[/9] -> /punjab/notes[/9]
    return p;
  }
  function switchBoard(key) {
    if (!BOARDS[key] || key === current.key) return;
    save(key);
    var p = targetPath(key);
    if (p) location.href = p; else location.reload();
  }
  window.switchBoard = switchBoard;

  /* LeemAI calls: tell the server which board the student follows (so answers use that board's books and exam style) */
  if (window.fetch && !window.__slBoardFetch) {
    window.__slBoardFetch = true;
    var of = window.fetch.bind(window);
    window.fetch = function (input, init) {
      try {
        var u = typeof input === 'string' ? input : (input && input.url) || '';
        if (/\/api\/(ask|quiz|check|pdf-ai)(\?|$)/.test(u) && init && typeof init.body === 'string' && init.body.charAt(0) === '{') {
          var o = JSON.parse(init.body); if (!o.board) { o.board = current.key; init = Object.assign({}, init, { body: JSON.stringify(o) }); }
        }
      } catch (_) {}
      return of(input, init);
    };
  }

  /* ───────────── helpers ───────────── */
  function ready(fn) { if (document.readyState !== 'loading') fn(); else document.addEventListener('DOMContentLoaded', fn); }
  function esc(s) { return String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;'); }

  function switcherHTML(cls) {
    return '<div class="' + cls + '" role="group" aria-label="Choose your board">' + ORDER.map(function (k) {
      var b = BOARDS[k];
      return '<button type="button" class="bs-opt' + (k === current.key ? ' active' : '') + '" data-board="' + k + '" style="--bc:' + b.color + '" aria-pressed="' + (k === current.key) + '">' +
        '<span class="bs-dot"></span><span class="bs-l">' + (cls === 'board-switch' ? b.name.replace(' Board', '') : b.name) + '</span></button>';
    }).join('') + '</div>';
  }

  function repoint(root) {                                  // header / menu / footer links -> current board
    if (!root) return;
    var as = root.querySelectorAll('a[href^="/fbise"]');
    for (var i = 0; i < as.length; i++) {
      if (as[i].hasAttribute('data-bp')) continue;   // hero board cards keep their own board
      var h = as[i].getAttribute('href');
      if (/^\/fbise(?=[\/#?]|$)/.test(h)) {
        if (current.key !== 'federal') as[i].setAttribute('href', h.replace(/^\/fbise/, current.base));
      }
      // visible label
      var walker = document.createTreeWalker(as[i], NodeFilter.SHOW_TEXT, null), n;
      while ((n = walker.nextNode())) if (/FBISE/.test(n.nodeValue) && current.key !== 'federal') n.nodeValue = n.nodeValue.replace(/FBISE/g, current.short);
    }
  }

  function buildChrome() {
    var hc = document.querySelector('.header-content');
    if (hc && !hc.querySelector('.board-switch')) {
      var btn = hc.querySelector('.mobile-menu-btn');
      var wrap = document.createElement('div'); wrap.innerHTML = switcherHTML('board-switch');
      hc.insertBefore(wrap.firstChild, btn || null);
    }
    var mm = document.getElementById('mobileMenu');
    if (mm && !mm.querySelector('.board-switch-m')) {
      var w2 = document.createElement('div'); w2.innerHTML = '<div class="bs-m-wrap"><div class="bs-m-title">Select your board</div>' + switcherHTML('board-switch-m') + '</div>';
      mm.insertBefore(w2.firstChild, mm.firstChild);
    }
    repoint(document.body);                                  // every static link on the page follows the current board
    if (current.key === 'punjab') {                          // Punjab Board material is Class 9-12 only: drop the Class 5-8 cards / links
      var low = document.querySelectorAll('a[href^="/punjab/5"],a[href^="/punjab/6"],a[href^="/punjab/7"],a[href^="/punjab/8"]');
      for (var lw = 0; lw < low.length; lw++) {
        var hh = low[lw].getAttribute('href');
        if (!/^\/punjab\/[5-8](?:[\/?#]|$)/.test(hh)) continue;
        var holder = low[lw].closest('.class-card,.ql-card,.ft-col,li') || low[lw];
        if (holder.parentNode) holder.parentNode.removeChild(holder);
      }
    }
    // phones: the board switch lives in its own slim row under the header (the header only holds logo + menu button)
    var hdr = document.querySelector('header.header');
    if (hdr && !document.querySelector('.board-strip') && !document.getElementById('boardPick')) {
      var strip0 = document.createElement('div'); strip0.className = 'board-strip';
      strip0.innerHTML = switcherHTML('board-switch-m');
      hdr.parentNode.insertBefore(strip0, hdr.nextSibling);
    }
    var setHdr = function () { if (hdr) document.documentElement.style.setProperty('--hdr-h', hdr.offsetHeight + 'px'); };
    setHdr(); window.addEventListener('resize', setHdr); window.addEventListener('load', setHdr);
    var ft = document.querySelector('footer');
    // footer: subject lists are written for the Federal Board; other boards show their own live pages instead
    if (ft && current.key !== 'federal') {
      var uls = ft.querySelectorAll('.ft-classes ul'); for (var i = 0; i < uls.length; i++) uls[i].parentNode.removeChild(uls[i]);
      var ab = ft.querySelector('.ft-about p');
      if (ab) ab.innerHTML = ab.innerHTML.replace(/Federal Board/g, current.name).replace(/FBISE/g, current.short);
    }
    // other boards: the static pages are written for the Federal Board – rewrite the wording and drop its subject lists
    //   (the server already does this; this keeps the page right even if the server step was skipped)
    if (current.key !== 'federal' && onBoardPage) {
      var main = document.querySelector('.main-content');
      var lists = document.querySelectorAll('.ql-card .ql-links'); for (var q = 0; q < lists.length; q++) lists[q].parentNode.removeChild(lists[q]);
      var cps = document.querySelectorAll('.class-card p');
      for (var cp = 0; cp < cps.length; cp++) if (cps[cp].textContent.indexOf(',') > -1) cps[cp].textContent = current.name + ' Notes & Books';
      {
        var tw = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT, { acceptNode: function (n) { var p = n.parentNode; return p && /^(SCRIPT|STYLE|TEXTAREA|FOOTER)$/.test(p.nodeName) || (p && p.closest && p.closest('footer')) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT; } }), tn, tnodes = [];
        while ((tn = tw.nextNode())) tnodes.push(tn);
        tnodes.forEach(function (t) {
          var v = t.nodeValue;
          if (!/FBISE|Federal Board|SSC Part|HSSC Part/.test(v)) return;
          v = v.replace(/Federal Board \(FBISE\)/g, current.alt).replace(/FBISE Federal Board/g, current.name).replace(/Federal Board/g, current.name).replace(/FBISE/g, current.short)
               .replace(/HSSC Part[ -]?(II|2)/g, 'Intermediate Part $1').replace(/HSSC Part[ -]?(I|1)/g, 'Intermediate Part $1')
               .replace(/SSC Part[ -]?(II|2)/g, 'Matric Part $1').replace(/SSC Part[ -]?(I|1)/g, 'Matric Part $1');
          t.nodeValue = v;
        });
      }
    }
    // footer: "both boards" strip + social container
    if (ft && !ft.querySelector('.ft-boards')) {
      var strip = document.createElement('div'); strip.className = 'ft-boards';
      strip.innerHTML = '<span>Study material for:</span>' + ORDER.map(function (k) { var b = BOARDS[k]; return '<a href="' + b.base + '" style="--bc:' + b.color + '">' + esc(b.alt) + '</a>'; }).join('');
      var top = ft.querySelector('.ft-top');
      if (top && top.parentNode) top.parentNode.insertBefore(strip, top.nextSibling); else (ft.querySelector('.container') || ft).appendChild(strip);
    }
    if (ft && !ft.querySelector('.ft-social')) {
      var soc = document.createElement('div'); soc.className = 'ft-social'; soc.id = 'ftSocial'; soc.setAttribute('aria-label', 'StudyLeem on social media'); soc.hidden = true;
      var about = ft.querySelector('.ft-about') || ft.querySelector('.container') || ft;
      about.appendChild(soc);
    }
    // placeholders:  <span data-b="short">  <a data-b-href="/notes">
    var ph = document.querySelectorAll('[data-b]');
    for (var j = 0; j < ph.length; j++) { var v = current[ph[j].getAttribute('data-b')]; if (v != null) ph[j].textContent = v; }
    var ph2 = document.querySelectorAll('[data-b-href]');
    for (var k = 0; k < ph2.length; k++) ph2[k].setAttribute('href', current.base + ph2[k].getAttribute('data-b-href'));
    // class links that must follow the board
    var ph3 = document.querySelectorAll('[data-board-link]');
    for (var m = 0; m < ph3.length; m++) ph3[m].setAttribute('href', current.base + ph3[m].getAttribute('data-board-link'));
    var opts = document.querySelectorAll('.bs-opt[data-board]');           // static switch buttons (home page bar)
    for (var o = 0; o < opts.length; o++) { var on = opts[o].getAttribute('data-board') === current.key; opts[o].classList.toggle('active', on); opts[o].setAttribute('aria-pressed', on); }
    // board picker cards on the home page highlight the current board
    var cards = document.querySelectorAll('.bp-card[data-bp]');
    for (var c = 0; c < cards.length; c++) cards[c].classList.toggle('active', cards[c].getAttribute('data-bp') === current.key);
  }

  document.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('.bs-opt[data-board]') : null;   // only the board switch buttons (NOT <html data-board>, which would match every click)
    if (!t || !t.getAttribute('data-board')) return;
    var k = t.getAttribute('data-board');
    if (!BOARDS[k]) return;
    e.preventDefault();
    switchBoard(k);
  });

  /* ───────────── social links (managed in the admin panel) ───────────── */
  var SOCIAL = [
    { id: 'facebook', label: 'Facebook', svg: '<path d="M14 8h3V4h-3c-2.5 0-4 1.6-4 4v2H7v4h3v8h4v-8h3l1-4h-4V8.5c0-.3.2-.5.5-.5z"/>' },
    { id: 'instagram', label: 'Instagram', svg: '<rect x="3.5" y="3.5" width="17" height="17" rx="5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3.8" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="17" cy="7" r="1.2"/>' },
    { id: 'youtube', label: 'YouTube', svg: '<path d="M21.6 7.2a2.5 2.5 0 0 0-1.8-1.8C18.2 5 12 5 12 5s-6.2 0-7.8.4A2.5 2.5 0 0 0 2.4 7.2C2 8.8 2 12 2 12s0 3.2.4 4.8a2.5 2.5 0 0 0 1.8 1.8C5.8 19 12 19 12 19s6.2 0 7.8-.4a2.5 2.5 0 0 0 1.8-1.8c.4-1.6.4-4.8.4-4.8s0-3.2-.4-4.8z"/><path d="M10 9.2v5.6l5-2.8z" class="sl-cut"/>' },
    { id: 'tiktok', label: 'TikTok', svg: '<path d="M15 3v11a4 4 0 1 1-4-4" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><path d="M15 3c.3 2.4 1.9 4 4.5 4.3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' },
    { id: 'x', label: 'X (Twitter)', svg: '<path d="M5 4l14 16M19 4L5 20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>' },
    { id: 'whatsapp', label: 'WhatsApp channel', svg: '<path d="M12 3a9 9 0 0 0-7.7 13.6L3 21l4.5-1.2A9 9 0 1 0 12 3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M9 8.5c0 3.5 3 6.5 6.5 6.5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>' }
  ];
  window.SL_SOCIAL = SOCIAL;
  var HOST_OK = ['studyleem.vercel.app', 'localhost', '127.0.0.1'];
  var FS = 'https://firestore.googleapis.com/v1/projects/studyleem0786/databases/(default)/documents/siteSettings/social?key=AIzaSyD3v1qSVW-DIuqLhJFRESjl903VjH55umA';
  var CKEY = 'sl_social_v2', CTTL = 10 * 60 * 1000;

  function cleanUrl(u) { u = String(u || '').trim(); return /^https:\/\/[^\s]+$/i.test(u) ? u : ''; }
  function hostOf(u) { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } }
  var DOMAINS = { facebook: ['facebook.com', 'fb.com'], instagram: ['instagram.com'], youtube: ['youtube.com', 'youtu.be'], tiktok: ['tiktok.com'], x: ['x.com', 'twitter.com'], whatsapp: ['whatsapp.com', 'wa.me'] };
  function renderSocial(links) {
    var list = (Array.isArray(links) ? links : []).filter(function (l) { return l.title && cleanUrl(l.url); });
    var box = document.getElementById('ftSocial');
    if (box) {
      box.innerHTML = '<span class="ft-social-t">Follow StudyLeem</span>' + list.map(function (l) {
        var host = hostOf(l.url);
        var s = SOCIAL.filter(function (x) { return DOMAINS[x.id].some(function (d) { return host === d || host.slice(-d.length - 1) === '.' + d; }); })[0];
        var icon = s ? '<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true">' + s.svg + '</svg>'
          : '<img src="https://www.google.com/s2/favicons?sz=64&domain=' + encodeURIComponent(host) + '" width="20" height="20" alt="" style="border-radius:4px">';
        return '<a class="sl-soc' + (s ? ' sl-soc-' + s.id : '') + '" href="' + esc(cleanUrl(l.url)) + '" target="_blank" rel="me noopener" aria-label="StudyLeem on ' + esc(l.title) + '" title="' + esc(l.title) + '">' + icon + '</a>';
      }).join('');
      box.hidden = !list.length;
    }
    // structured data: tells Google these profiles belong to the StudyLeem organisation
    var old = document.getElementById('sl-social-ld'); if (old) old.parentNode.removeChild(old);
    if (list.length) {
      var ld = { '@context': 'https://schema.org', '@type': 'Organization', '@id': 'https://studyleem.vercel.app/#org', name: 'StudyLeem', url: 'https://studyleem.vercel.app/', logo: 'https://studyleem.vercel.app/logo.png', sameAs: list.map(function (l) { return cleanUrl(l.url); }) };
      var sc = document.createElement('script'); sc.type = 'application/ld+json'; sc.id = 'sl-social-ld'; sc.text = JSON.stringify(ld).replace(/</g, '\\u003c');
      document.head.appendChild(sc);
    }
    window.SL_SOCIAL_LINKS = links;
  }
  function loadSocial() {
    if (HOST_OK.indexOf(location.hostname) < 0) return;
    var hit = null; try { hit = JSON.parse(localStorage.getItem(CKEY)); } catch (_) {}
    if (hit && hit.v) renderSocial(hit.v);
    if (hit && Date.now() - hit.t < CTTL) return;
    fetch(FS).then(function (r) { return r.ok ? r.json() : (r.status === 404 ? { fields: {} } : Promise.reject(r.status)); }).then(function (j) {
      var f = (j && j.fields) || {}, str = function (x) { return (x && x.stringValue) || ''; };
      var v = f.links ? ((f.links.arrayValue || {}).values || []).map(function (x) { return { title: str(x.mapValue.fields.title), url: str(x.mapValue.fields.url) }; })
        : SOCIAL.map(function (s) { return { title: s.label, url: str(f[s.id]) }; }).filter(function (l) { return l.url; });
      try { localStorage.setItem(CKEY, JSON.stringify({ t: Date.now(), v: v })); } catch (_) {}
      renderSocial(v);
    }).catch(function () {});
  }

  ready(function () { buildChrome(); loadSocial(); });
})();
