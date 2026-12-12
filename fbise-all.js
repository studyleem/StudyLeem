/* All classes for one material type: /fbise/notes and /fbise/books  (opened by "Click More" on the homepage) */
(function () {
  'use strict';
  const type = (location.pathname.split('/').filter(Boolean)[1] || 'notes').toLowerCase();
  let T = type;                                  // set from SLT / the data once the page is ready (SLT loads with firebase-client.js)
  const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const MORE = ic('arrow-right');
  const LABEL = new Proxy({}, { get: (_, c) => BOARD.classLabel(c) });

  function setMeta() {
    const $ = id => document.getElementById(id);
    const title = `${BOARD.short} ${T} Class ${BOARD.range || '5 to 12'} \u2013 Free PDF | StudyLeem`;
    const desc = `Free ${BOARD.short} ${T.toLowerCase()} for Class ${BOARD.range || '5 to 12'} ${BOARD.name} Pakistan. Browse every subject by class.`;
    const keys = `${BOARD.short} ${T.toLowerCase()}, ${BOARD.name} ${T.toLowerCase()} PDF, class 5 6 7 8 9 10 11 12 ${T.toLowerCase()}`;
    try {
      if ($('pageTitle')) $('pageTitle').textContent = title;
      if ($('pageDesc')) $('pageDesc').content = desc;
      if ($('pageKeywords')) $('pageKeywords').content = keys;
      if ($('pageCanonical')) $('pageCanonical').href = `https://studyleem.vercel.app${BOARD.base}/${type}`;
      if (window.SEO) SEO.apply({
        title, description: desc, keywords: keys, canonical: `${BOARD.base}/${type}`,
        breadcrumbs: [{ name: 'Home', url: '/' }, { name: '' + BOARD.short + '', url: '${BOARD.base}' }, { name: `${BOARD.short} ${T}`, url: `${BOARD.base}/${type}` }],
        jsonld: [{ '@type': 'CollectionPage', name: `${BOARD.short} ${T} for Class ${BOARD.range || '5 to 12'}`, url: `https://studyleem.vercel.app${BOARD.base}/${type}`, isPartOf: { '@type': 'WebSite', name: 'StudyLeem', url: 'https://studyleem.vercel.app' }, inLanguage: 'en' }]
      });
    } catch (e) { console.warn('meta update skipped', e); }          // a meta problem must never stop the cards from loading
    if ($('pageH1')) $('pageH1').textContent = `${BOARD.short} ${T} \u2013 Class ${BOARD.range || '5 to 12'}`;
    if ($('pageSubtitle')) $('pageSubtitle').textContent = `Every subject we have uploaded, class by class. Open "Click More" to see the full list for a class.`;
    if ($('breadClass')) $('breadClass').textContent = T;
    if ($('typeSwitcher')) drawSwitcher(typeList);
  }
  let typeList = [];
  function drawSwitcher(list) {
    document.getElementById('typeSwitcher').innerHTML = list.map(t =>
      `<a href="${BOARD.base}/${t.slug}" class="type-switch-btn ${t.slug === type ? 'active' : ''}">${ic(SLT.icon(t.slug))} ${esc(t.label)}</a>`).join('');
  }

  async function load() {
    const box = document.getElementById('classRows');
    try {
      const everything = await DB.getAll();
      typeList = SLT.typesFrom(everything, { always: true });
      if (!typeList.some(t => t.slug === type)) typeList.push({ slug: type, label: T, count: 0 });
      const found = typeList.find(t => t.slug === type); if (found) T = found.label;
      setMeta();
      const all = everything.filter(m => m.type === type);
      let html = '';
      (BOARD.classes || [5, 6, 7, 8, 9, 10, 11, 12]).map(String).forEach(cls => {
        const map = {};
        all.filter(m => String(m.class) === cls).forEach(m => {              // newest first
          const slug = m.subjectSlug || toSlug(m.subject || '');
          if (!map[slug]) map[slug] = { name: m.subject, slug, cover: '' };
          if (!map[slug].cover && m.coverImage) map[slug].cover = m.coverImage;
        });
        const subjects = Object.values(map).sort((a, b) => a.name.localeCompare(b.name));
        const shown = subjects.slice(0, 6);
        if (!shown.length && +cls <= 8) return;          // classes 5-8: show a section only once something is uploaded
        html += `<section class="section" style="padding-block:1.4rem"><div class="container">
          <div class="sp-head"><h2>${esc(LABEL[cls])} ${T}</h2><a href="${BOARD.base}/${type}/${cls}" class="sp-more">Click More ${MORE}</a></div>
          ${shown.length
            ? `<div class="sp-row">${shown.map(s => spCard(SLT.hubHref(cls, s.slug), cls, s.name, SLT.tag(type, T), s.cover)).join('')}</div>`
            : `<p class="sp-empty">No ${T.toLowerCase()} uploaded for Class ${cls} yet. Check back soon.</p>`}
        </div></section>`;
      });
      box.innerHTML = html;
    } catch (e) {
      console.error(e);
      box.innerHTML = '<div class="container"><p class="loading">Could not load materials. Please refresh.</p></div>';
    }
  }

  document.addEventListener('DOMContentLoaded', () => { T = SLT.label(type); typeList = SLT.typesFrom([], { always: true }); setMeta(); load(); });
})();
