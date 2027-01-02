/* ═══════════════════════════════════════════════════
   StudyLeem Admin Panel JS
   Handles: login, upload, manage, summaries approval,
            stats, backup/import, social links, messages,
            name approvals, legacy approvals
   ═══════════════════════════════════════════════════ */

let currentEditId = null;
let allMaterials  = [];
let allMessages   = [];
let knownTypes    = [];
let materialsLoadedOnce = false;
let materialsInFlight = null;

// ── Utilities ─────────────────────────────────────
function escHtml(t) {
  return String(t == null ? '' : t)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeHttpUrl(u) {
  const s = String(u || '').trim();
  return /^https?:\/\//i.test(s) ? s : '';
}

function slugOf(s) {
  if (typeof window.toSlug === 'function') return window.toSlug(s);
  return String(s || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, '');
}

function wordCount(text) {
  const s = String(text || '').trim();
  return s ? s.split(/\s+/).filter(Boolean).length : 0;
}

function updateWordMeter(el, text) {
  if (!el) return;
  const n = wordCount(text);
  el.textContent = n + (n === 1 ? ' word' : ' words');
  el.classList.remove('ok', 'warn');
  if (n >= 100 && n <= 200) el.classList.add('ok');
  else if (n > 0) el.classList.add('warn');
}

function toast(msg, type = 'info') {
  const box = document.getElementById('toastContainer');
  if (!box) return;
  const el = document.createElement('div');
  el.className = 'toast ' + (type || 'info');
  el.textContent = msg;
  box.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transition = 'opacity .25s ease';
    setTimeout(() => el.remove(), 260);
  }, 3200);
}

async function copyText(text, okMsg = 'URL copied to clipboard') {
  try {
    await navigator.clipboard.writeText(text);
    toast(okMsg, 'success');
  } catch (_) {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try { document.execCommand('copy'); toast(okMsg, 'success'); }
    catch (__) { toast('Could not copy automatically', 'warn'); }
    ta.remove();
  }
}

function setSyncState(text, loading = false) {
  const pill = document.getElementById('syncPill');
  const txt = document.getElementById('syncText');
  if (txt) txt.textContent = text;
  if (pill) pill.classList.toggle('loading', !!loading);
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('active');
}

function switchPage(page) {
  const titles = {
    upload: 'Upload Material',
    manage: 'Manage Materials',
    summaries: 'Summaries Approval',
    stats: 'Statistics & Backup',
    messages: 'Contact Messages',
    approvals: 'Old Approvals',
    rename: 'Name Approvals',
    blog: 'Blog Posts',
    social: 'Social Links'
  };
  document.querySelectorAll('.admin-nav-link[data-page]').forEach(l => {
    l.classList.toggle('active', l.dataset.page === page);
  });
  document.querySelectorAll('.admin-page').forEach(p => p.classList.remove('active'));
  const target = document.getElementById(`${page}Page`);
  if (target) target.classList.add('active');
  document.getElementById('pageTitle').textContent = titles[page] || page;
  closeSidebar();

  if (page === 'manage')    { if (materialsLoadedOnce) renderTableFiltered(); else loadMaterials(); }
  if (page === 'summaries') { if (materialsLoadedOnce) renderSummaries(); else loadMaterials().then(renderSummaries); }
  if (page === 'stats')     { if (materialsLoadedOnce) renderStats(allMaterials); else loadMaterials(); }
  if (page === 'messages')  loadMessages();
  if (page === 'approvals') loadApprovals();
  if (page === 'rename')    loadRename();
  if (page === 'blog')      loadBlog();
  if (page === 'social')    loadSocial();
}

function openSidebar() {
  document.getElementById('adminSidebar').classList.add('active');
  const bd = document.getElementById('sidebarBackdrop');
  if (bd) bd.classList.add('active');
}
function closeSidebar() {
  document.getElementById('adminSidebar').classList.remove('active');
  const bd = document.getElementById('sidebarBackdrop');
  if (bd) bd.classList.remove('active');
}

// ── Boot ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  DB.setAdminMode(true);
  (await Auth.check()) ? showDashboard() : showLogin();
});

// ── Auth ──────────────────────────────────────────
function showLogin() {
  document.getElementById('loginPage').style.display     = 'flex';
  document.getElementById('dashboardPage').style.display = 'none';
  document.getElementById('loginForm').onsubmit = async e => {
    e.preventDefault();
    const errorEl = document.getElementById('loginError');
    const btn = document.getElementById('loginBtn');
    errorEl.textContent = '';
    btn.disabled = true;
    btn.textContent = 'Signing in…';
    try {
      await Auth.login(
        document.getElementById('email').value,
        document.getElementById('password').value
      );
      showDashboard();
    } catch (err) {
      errorEl.textContent = err.message;
    } finally {
      btn.disabled = false;
      btn.textContent = 'Sign in';
    }
  };
}

function showDashboard() {
  document.getElementById('loginPage').style.display     = 'none';
  document.getElementById('dashboardPage').style.display = 'flex';
  setupNavigation();
  setupForms();
  setupMobileSidebar();
  setupShortcuts();
  // Single materials fetch populates Manage, Stats, Type suggestions & Summaries badge!
  loadMaterials();
  refreshApprovalBadge();
}

// ── Navigation ────────────────────────────────────
function setupNavigation() {
  document.querySelectorAll('.admin-nav-link[data-page]').forEach(link => {
    link.onclick = e => {
      e.preventDefault();
      switchPage(link.dataset.page);
    };
  });

  const openSumBtn = document.getElementById('openSummariesBtn');
  if (openSumBtn) openSumBtn.onclick = () => switchPage('summaries');

  const statDraftCard = document.getElementById('statCardDrafts');
  if (statDraftCard) statDraftCard.onclick = () => switchPage('summaries');

  const refreshBtn = document.getElementById('globalRefreshBtn');
  if (refreshBtn) refreshBtn.onclick = async () => {
    refreshBtn.disabled = true;
    await loadMaterials(true);
    toast('Materials refreshed', 'success');
    refreshBtn.disabled = false;
  };

  document.getElementById('logoutBtn').onclick = async e => {
    e.preventDefault();
    if (confirm('Logout?')) { await Auth.logout(); location.reload(); }
  };
}

// ── Mobile sidebar ────────────────────────────────
function setupMobileSidebar() {
  document.getElementById('sidebarToggle').onclick = openSidebar;
  document.getElementById('sidebarClose').onclick  = closeSidebar;
  const bd = document.getElementById('sidebarBackdrop');
  if (bd) bd.onclick = closeSidebar;
  document.getElementById('adminSidebar').addEventListener('click', e => {
    if (e.target.closest('a')) closeSidebar();
  });
}

// ── Keyboard shortcuts ────────────────────────────
function setupShortcuts() {
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape') {
      ['editModal', 'blogModal', 'viewMessageModal'].forEach(closeModal);
      closeSidebar();
      return;
    }
    const tag = (e.target && e.target.tagName || '').toLowerCase();
    if (e.key === '/' && !['input', 'textarea', 'select'].includes(tag)) {
      const manageActive = document.getElementById('managePage').classList.contains('active');
      if (manageActive) {
        e.preventDefault();
        const s = document.getElementById('searchMaterials');
        if (s) s.focus();
      }
    }
  });
}

// ── Summary Badges & Banner ───────────────────────
function updateSummaryBadges() {
  const drafts = allMaterials.filter(m => !m.summary && m.summaryDraft).length;
  const badge = document.getElementById('summaryBadge');
  if (badge) {
    badge.textContent = drafts;
    badge.style.display = drafts ? 'inline-flex' : 'none';
  }
  const banner = document.getElementById('draftBanner');
  const txt = document.getElementById('draftBannerText');
  if (banner && txt) {
    if (drafts > 0) {
      txt.innerHTML = `<b>${drafts} AI ${drafts === 1 ? 'summary draft is' : 'summary drafts are'}</b> waiting for your review and approval.`;
      banner.classList.add('show');
    } else {
      banner.classList.remove('show');
    }
  }
}

// ── Single-read Materials Loader (fast!) ──────────
async function loadMaterials(force) {
  if (materialsInFlight && !force) return materialsInFlight;
  const tbody = document.getElementById('materialsTableBody');
  if (tbody && !materialsLoadedOnce) {
    tbody.innerHTML = '<tr><td colspan="5" class="loading">Loading materials…</td></tr>';
  }
  setSyncState('Syncing…', true);
  const t0 = performance.now();

  materialsInFlight = (async () => {
    try {
      allMaterials = await DB.getAll('all');
      materialsLoadedOnce = true;
      const secs = ((performance.now() - t0) / 1000).toFixed(1);
      setSyncState(`${allMaterials.length} items · ${secs}s`, false);

      refreshTypeListFromCache();
      renderTypeFilterOptions();
      renderTableFiltered();
      renderStats(allMaterials);
      updateSummaryBadges();
      if (document.getElementById('summariesPage').classList.contains('active')) {
        renderSummaries();
      }
    } catch (err) {
      setSyncState('Sync error', false);
      if (tbody) tbody.innerHTML = `<tr><td colspan="5" class="loading">Error: ${escHtml(err.message)}</td></tr>`;
      toast('Failed to load materials: ' + err.message, 'error');
    } finally {
      materialsInFlight = null;
    }
  })();

  return materialsInFlight;
}

function refreshTypeListFromCache() {
  knownTypes = SLT.typesFrom(allMaterials);
  const names = {};
  knownTypes.forEach(t => { names[t.label] = 1; });
  ['Notes', 'Books', 'Main Exercise', 'Review Exercise', 'MCQs Explanation', 'Past Papers'].forEach(n => { names[n] = names[n] || 1; });
  const dl = document.getElementById('typeSuggestions');
  if (dl) dl.innerHTML = Object.keys(names).map(n => `<option value="${escHtml(n)}"></option>`).join('');
}

function renderTypeFilterOptions() {
  const ft = document.getElementById('filterType');
  if (!ft) return;
  const cur = ft.value;
  ft.innerHTML = '<option value="">All Types</option>' +
    SLT.typesFrom(allMaterials, { always: true })
      .map(t => `<option value="${escHtml(t.slug)}">${escHtml(t.label)} (${t.count})</option>`)
      .join('');
  ft.value = cur;
}

// ── Forms ─────────────────────────────────────────
function setupForms() {
  const bsel = document.getElementById('board');
  bsel.value = (window.BOARD && BOARD.key) || 'federal';
  bsel.onchange = () => updateTypePreview();

  document.getElementById('materialTypeText').oninput = updateTypePreview;
  ['chapterNumber', 'exerciseNumber', 'title'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.oninput = updateTypePreview;
  });
  updateTypePreview();

  // Live summary word meters
  const upSum = document.getElementById('summary');
  if (upSum) upSum.oninput = () => updateWordMeter(document.getElementById('uploadSummaryCount'), upSum.value);
  const edSum = document.getElementById('editSummary');
  if (edSum) edSum.oninput = () => updateWordMeter(document.getElementById('editSummaryCount'), edSum.value);

  // Edit modal live previews
  document.getElementById('editCoverImage').oninput = function () {
    const u = safeHttpUrl(this.value);
    const img = document.getElementById('editCoverPreview');
    if (u && img) img.src = u;
  };
  document.getElementById('editPdfLink').oninput = function () {
    const u = safeHttpUrl(this.value);
    const btn = document.getElementById('editPdfOpenBtn');
    if (btn) { btn.href = u || '#'; btn.style.display = u ? '' : 'none'; }
  };
  document.getElementById('editTitle').oninput = function () {
    const el = document.getElementById('editPreviewTitle');
    if (el) el.textContent = this.value.trim() || '—';
  };
  const checkEditBoard = () => {
    const b = document.getElementById('editBoard').value;
    const c = Number(document.getElementById('editClass').value);
    const hint = document.getElementById('editBoardHint');
    if (hint) hint.style.display = (b === 'punjab' && c > 0 && c < 9) ? 'block' : 'none';
  };
  document.getElementById('editBoard').onchange = checkEditBoard;
  document.getElementById('editClass').onchange = checkEditBoard;

  // PDF link preview (safe protocol check)
  document.getElementById('pdfLink').oninput = function () {
    const v = this.value.trim();
    const el = document.getElementById('pdfPreviewLink');
    if (!v) { el.innerHTML = ''; return; }
    const safe = safeHttpUrl(v);
    if (!safe) {
      el.innerHTML = '<span style="color:#dc2626">Link must start with https:// or http://</span>';
      return;
    }
    const isDrive = safe.includes('drive.google.com') || /mega\.(nz|co\.nz)/i.test(safe);
    el.innerHTML = isDrive
      ? ic('check-circle') + ' ' + (safe.includes('mega.') ? 'Mega link detected — embeds with Mega viewer' : 'Google Drive link detected — embeds with Google viewer')
      : `Preview: <a href="${escHtml(safe)}" target="_blank" rel="noopener">Open URL ${ic('external')}</a>`;
  };

  // Copy generated URL button
  const copyGenBtn = document.getElementById('copyGeneratedUrl');
  if (copyGenBtn) {
    copyGenBtn.onclick = () => {
      const a = document.getElementById('generatedUrlLink');
      if (a && a.href) copyText(a.href);
    };
  }

  // Upload form
  document.getElementById('uploadForm').onsubmit = async e => {
    e.preventDefault();
    const statusEl = document.getElementById('uploadStatus');
    const btnText  = document.getElementById('uploadBtnText');
    const genUrl   = document.getElementById('generatedUrl');
    const genLink  = document.getElementById('generatedUrlLink');
    statusEl.textContent = ''; statusEl.className = 'status-message';
    genUrl.style.display = 'none';

    const typeText = document.getElementById('materialTypeText').value.trim();
    const rt = SLT.resolve(typeText);

    const data = {
      board:          document.getElementById('board').value,
      type:           typeText,
      title:          document.getElementById('title').value.trim(),
      class:          document.getElementById('class').value,
      subject:        document.getElementById('subject').value.trim(),
      coverImage:     document.getElementById('coverImage').value.trim(),
      pdfLink:        document.getElementById('pdfLink').value.trim(),
      description:    document.getElementById('description').value.trim(),
      summary:        document.getElementById('summary').value.trim(),
      session:        '2026-27',
      chapterNumber:  parseInt(document.getElementById('chapterNumber').value) || null,
      exerciseNumber: parseFloat(document.getElementById('exerciseNumber').value) || null,
      chapterTitle:   document.getElementById('chapterTitle').value.trim() || null
    };
    if (rt && rt.slug === 'notes') data.contentType = data.exerciseNumber ? 'exercise' : 'chapter';

    const errors = [];
    if (!rt)               errors.push('Material type (English letters, e.g. Notes, Book, Main Exercise)');
    if (!data.title)       errors.push('Title');
    if (!data.class)       errors.push('Class');
    if (!data.subject)     errors.push('Subject');
    if (!data.coverImage)  errors.push('Cover Image URL');
    if (!data.pdfLink)     errors.push('PDF Link');
    if (!data.description) errors.push('Description');

    if (errors.length) {
      statusEl.textContent = 'Required: ' + errors.join(', ');
      statusEl.className   = 'status-message error';
      return;
    }

    try {
      btnText.textContent = 'Uploading…';
      document.getElementById('uploadForm').querySelectorAll('input,select,textarea,button').forEach(el => el.disabled = true);

      const saved = await DB.createRecord(data);
      const url = saved ? SLT.itemHref(saved) : `${boardBase(data.board)}/${rt.slug}`;

      // Update local cache immediately (0 extra reads!)
      allMaterials.unshift(saved);
      refreshTypeListFromCache();
      renderTypeFilterOptions();
      renderStats(allMaterials);
      updateSummaryBadges();

      statusEl.textContent = 'Uploaded successfully!';
      statusEl.className   = 'status-message success';
      genLink.textContent  = location.origin + url;
      genLink.href         = url;
      genUrl.style.display = 'flex';
      toast('Material uploaded!', 'success');

      const keepBoard = document.getElementById('board').value;
      document.getElementById('uploadForm').reset();
      document.getElementById('board').value = keepBoard;
      document.getElementById('pdfPreviewLink').innerHTML = '';
      updateWordMeter(document.getElementById('uploadSummaryCount'), '');
      updateTypePreview();
      setTimeout(() => { statusEl.textContent = ''; statusEl.className = 'status-message'; }, 7000);
    } catch (err) {
      statusEl.textContent = 'Upload failed: ' + err.message;
      statusEl.className   = 'status-message error';
      toast('Upload failed: ' + err.message, 'error');
    } finally {
      btnText.textContent = 'Upload Material';
      document.getElementById('uploadForm').querySelectorAll('input,select,textarea,button').forEach(el => el.disabled = false);
    }
  };

  // Edit form
  document.getElementById('editForm').onsubmit = async e => {
    e.preventDefault();
    if (!currentEditId) return;
    const saveBtn = document.getElementById('editSaveBtn');
    const type = document.getElementById('editType').value;
    const updates = {
      board:          document.getElementById('editBoard').value,
      title:          document.getElementById('editTitle').value.trim(),
      class:          document.getElementById('editClass').value,
      subject:        document.getElementById('editSubject').value.trim(),
      coverImage:     document.getElementById('editCoverImage').value.trim(),
      pdfLink:        document.getElementById('editPdfLink').value.trim(),
      description:    document.getElementById('editDescription').value.trim(),
      summary:        document.getElementById('editSummary').value.trim(),
      chapterNumber:  parseInt(document.getElementById('editChapterNumber').value) || null,
      exerciseNumber: parseFloat(document.getElementById('editExerciseNumber').value) || null,
      chapterTitle:   document.getElementById('editChapterTitle').value.trim() || null
    };
    if (type === 'notes') {
      const isRev = document.getElementById('editReview').checked;
      const isEx  = isRev || !!updates.exerciseNumber;
      if (isRev) updates.exerciseNumber = null;
      updates.review = isRev;
      updates.contentType = isEx ? 'exercise' : 'chapter';
    }
    try {
      saveBtn.disabled = true;
      await DB.update(currentEditId, updates);
      // Update in-memory list immediately
      const idx = allMaterials.findIndex(x => x.id === currentEditId);
      if (idx !== -1) {
        Object.assign(allMaterials[idx], updates, {
          summary: updates.summary || null,
          summaryDraft: null,
          subjectSlug: slugOf(updates.subject)
        });
      }
      closeModal('editModal');
      renderTableFiltered();
      renderStats(allMaterials);
      updateSummaryBadges();
      if (document.getElementById('summariesPage').classList.contains('active')) renderSummaries();
      toast('Material updated!', 'success');
    } catch (err) {
      toast('Update failed: ' + err.message, 'error');
    } finally {
      saveBtn.disabled = false;
    }
  };

  // Edit modal extra actions
  document.getElementById('editDeleteBtn').onclick = () => {
    if (currentEditId) deleteMaterial(currentEditId, true);
  };
  document.getElementById('editCopyUrlBtn').onclick = () => {
    const a = document.getElementById('editLiveUrlBtn');
    if (a && a.href && a.href !== '#') copyText(a.href);
  };
  document.getElementById('editDiscardDraftBtn').onclick = async () => {
    if (!currentEditId) return;
    if (!confirm('Discard this AI summary draft?')) return;
    try {
      await DB.discardSummaryDraft(currentEditId);
      const item = allMaterials.find(x => x.id === currentEditId);
      if (item) item.summaryDraft = null;
      document.getElementById('editSummary').value = '';
      document.getElementById('editSummaryBadge').classList.remove('show');
      updateWordMeter(document.getElementById('editSummaryCount'), '');
      renderTableFiltered();
      renderStats(allMaterials);
      updateSummaryBadges();
      toast('AI draft discarded', 'info');
    } catch (err) {
      toast('Error: ' + err.message, 'error');
    }
  };

  document.getElementById('closeEditModal').onclick   = () => closeModal('editModal');
  document.getElementById('closeEditModal2').onclick  = () => closeModal('editModal');
  document.getElementById('closeViewMessage').onclick = () => closeModal('viewMessageModal');

  ['editModal', 'viewMessageModal', 'blogModal'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.onclick = e => { if (e.target.id === id) closeModal(id); };
  });

  // Backup & Import
  const importStatus = document.getElementById('importStatus');
  const say = t => { importStatus.textContent = t; };

  document.getElementById('exportBtn').onclick = async () => {
    const items = allMaterials.length ? allMaterials : await DB.getAll('all');
    const blob = new Blob([JSON.stringify({ items }, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `studyleem-materials-${new Date().toISOString().slice(0, 10)}.json` });
    a.click(); URL.revokeObjectURL(a.href);
    say(`Exported ${items.length} materials.`);
    toast(`Exported ${items.length} materials`, 'success');
  };

  document.getElementById('importFile').onchange = async function () {
    const file = this.files[0]; if (!file) return;
    say('Importing…');
    try {
      const data = JSON.parse(await file.text());
      const items = Array.isArray(data) ? data : data.items;
      if (!Array.isArray(items)) throw new Error('File must be an array or {"items": [...]}');
      const r = await DB.importItems(items);
      say(`Imported ${r.imported} materials${r.skipped ? `, skipped ${r.skipped} invalid` : ''}.`);
      toast(`Imported ${r.imported} materials`, 'success');
      await loadMaterials(true);
    } catch (e) { say('Error: ' + e.message); toast(e.message, 'error'); }
    this.value = '';
  };

  // Reads the OLD Firebase project over its public REST API
  document.getElementById('importBtn').onclick = async function () {
    const PROJECT = 'studyleem786', KEY = 'AIzaSyCsT4j__ioR0SS5nASTnj9QJH4QjUexBqA';
    const val = v => !v ? null : 'stringValue' in v ? v.stringValue : 'integerValue' in v ? Number(v.integerValue)
      : 'doubleValue' in v ? v.doubleValue : 'booleanValue' in v ? v.booleanValue : 'timestampValue' in v ? Date.parse(v.timestampValue) : null;
    this.disabled = true; say('Reading old Firebase…');
    try {
      const items = []; let token = '';
      do {
        const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/materials?pageSize=300&key=${KEY}${token ? '&pageToken=' + encodeURIComponent(token) : ''}`);
        if (!r.ok) throw new Error(`Old project returned ${r.status} (it may be deleted or private). Use "Import JSON" instead.`);
        const j = await r.json();
        for (const d of j.documents || []) {
          const o = { id: d.name.split('/').pop() };
          for (const [k, v] of Object.entries(d.fields || {})) o[k] = val(v);
          items.push(o);
        }
        token = j.nextPageToken || '';
      } while (token);
      const r = await DB.importItems(items);
      say(`Imported ${r.imported} materials${r.skipped ? `, skipped ${r.skipped} invalid` : ''}.`);
      toast(`Imported ${r.imported} materials`, 'success');
      await loadMaterials(true);
    } catch (e) { say('Error: ' + e.message); toast(e.message, 'error'); }
    this.disabled = false;
  };

  // Filters
  ['searchMaterials', 'filterClass', 'filterBoard', 'filterType', 'filterSummary'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el[id === 'searchMaterials' ? 'oninput' : 'onchange'] = renderTableFiltered;
  });
  document.getElementById('searchMessages').oninput       = filterMessages;
  document.getElementById('filterMessageStatus').onchange = filterMessages;

  // Summaries tab filters
  ['sumFilter', 'sumBoard', 'sumClass'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.onchange = renderSummaries;
  });
  const sumReload = document.getElementById('sumReload');
  if (sumReload) sumReload.onclick = () => loadMaterials(true);
  const sumApproveAll = document.getElementById('sumApproveAll');
  if (sumApproveAll) sumApproveAll.onclick = approveAllSummaries;
}

function updateTypePreview() {
  const el = document.getElementById('typePreview');
  const v = document.getElementById('materialTypeText').value.trim();
  const ch = document.getElementById('chapterNumber').value;
  const ex = document.getElementById('exerciseNumber').value;
  const pill = document.getElementById('exercisePreview');
  if (pill) pill.textContent = 'Item: ' + (ch ? 'Chapter ' + ch : '—') + (ex ? ' · Exercise ' + (ch ? ch + '.' : '') + ex : '');
  el.style.background = ''; el.style.color = '';
  if (!v) { el.textContent = 'Type: — (write what you are uploading)'; return; }
  const r = SLT.resolve(v);
  if (!r) { el.textContent = 'Use English letters (e.g. "Main Exercise")'; el.style.background = '#fef2f2'; el.style.color = '#b91c1c'; return; }
  const known = knownTypes.some(t => t.slug === r.slug);
  el.textContent = `“${r.label}” → ${boardBase(document.getElementById('board').value)}/${r.slug}` + (known ? '' : '  ✨ NEW type');
}

// ── Manage Materials Table ────────────────────────
function getFilteredMaterials() {
  const search = (document.getElementById('searchMaterials')?.value || '').toLowerCase();
  const cls    = document.getElementById('filterClass')?.value || '';
  const type   = document.getElementById('filterType')?.value || '';
  const board  = document.getElementById('filterBoard')?.value || '';
  const sum    = document.getElementById('filterSummary')?.value || '';
  let filtered = allMaterials;
  if (board)  filtered = filtered.filter(m => m.board === board);
  if (cls)    filtered = filtered.filter(m => m.class === cls);
  if (type)   filtered = filtered.filter(m => m.type  === type);
  if (sum === 'draft')   filtered = filtered.filter(m => !m.summary && m.summaryDraft);
  if (sum === 'live')    filtered = filtered.filter(m => !!m.summary);
  if (sum === 'missing') filtered = filtered.filter(m => !m.summary && !m.summaryDraft);
  if (search) filtered = filtered.filter(m =>
    [m.title, m.subject, m.chapterTitle].some(v => v && v.toLowerCase().includes(search))
  );
  return filtered;
}

function renderTableFiltered() {
  const list = getFilteredMaterials();
  const cnt = document.getElementById('materialsCount');
  if (cnt) cnt.textContent = `${list.length} of ${allMaterials.length}`;
  renderTable(list);
}

function summaryBadgeHtml(m) {
  if (m.summary) return '<span class="sum-badge live">✓ Live</span>';
  if (m.summaryDraft) return '<span class="sum-badge draft">✨ Draft</span>';
  return '<span class="sum-badge missing">— None</span>';
}

function renderTable(materials) {
  const tbody = document.getElementById('materialsTableBody');
  if (!tbody) return;
  if (!materials.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="loading">No materials match your filters.</td></tr>';
    return;
  }
  const placeholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='52'%3E%3Crect fill='%23f1f5f9' width='40' height='52'/%3E%3C/svg%3E";
  tbody.innerHTML = materials.map(m => {
    const url = SLT.itemHref(m);
    const fullUrl = url ? (location.origin + url) : '';
    const hasDraft = !m.summary && m.summaryDraft;
    const chEx = m.review ? `Review Ex ${m.chapterNumber}`
      : m.contentType === 'exercise'
      ? `Ex ${m.chapterNumber}.${m.exerciseNumber || '?'}`
      : (m.chapterNumber ? `Ch ${m.chapterNumber}` + (m.exerciseNumber != null && m.exerciseNumber !== '' ? ` · Ex ${m.exerciseNumber}` : '') : '');
    const cover = safeHttpUrl(m.coverImage) || placeholder;
    return `<tr class="${hasDraft ? 'row-draft' : ''}">
      <td class="td-full">
        <div class="mat-cell">
          <img src="${escHtml(cover)}" class="material-cover-thumb" loading="lazy" onerror="this.src='${placeholder}'">
          <div class="mat-title-cell">
            <strong>${escHtml(m.title)}</strong>
            ${m.chapterTitle ? `<span class="mat-sub">${escHtml(m.chapterTitle)}</span>` : ''}
            <div class="mat-meta-row">
              <span class="board-badge board-${escHtml(m.board)}">${m.board === 'punjab' ? 'Punjab' : 'Federal'}</span>
              <span>Class ${escHtml(m.class)}</span>
              <span>·</span>
              <span>${escHtml(m.subject)}</span>
              ${chEx ? `<span>·</span><span>${escHtml(chEx)}</span>` : ''}
            </div>
          </div>
        </div>
      </td>
      <td data-label="Type"><span class="type-chip">${ic(SLT.icon(m.type))} ${escHtml(SLT.label(m.type, m.typeLabel))}</span></td>
      <td data-label="Summary">${summaryBadgeHtml(m)}</td>
      <td data-label="Links">
        ${url ? `<div class="table-actions">
          <a href="${escHtml(url)}" target="_blank" rel="noopener" class="btn btn-ghost btn-icon" title="Open live page">${ic('external')}</a>
          <button type="button" class="btn btn-ghost btn-icon" data-copy-url="${escHtml(fullUrl)}" title="Copy URL">${ic('clipboard')}</button>
        </div>` : '—'}
      </td>
      <td data-label="Actions" class="td-full">
        <div class="table-actions">
          <button type="button" class="btn ${hasDraft ? 'btn-primary' : 'btn-secondary'} btn-sm" data-mat-edit="${escHtml(m.id)}">${hasDraft ? 'Review & Edit' : 'Edit'}</button>
          <button type="button" class="btn btn-danger btn-icon" data-mat-del="${escHtml(m.id)}" title="Delete">${ic('trash')}</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

window.editMaterial = function(id) {
  const m = allMaterials.find(x => x.id === id);
  if (!m) return;
  currentEditId = id;
  document.getElementById('editId').value          = id;
  document.getElementById('editType').value        = m.type;
  document.getElementById('editTypeShow').textContent = `${SLT.label(m.type, m.typeLabel)}`;
  document.getElementById('editModalSubtitle').textContent = `${m.board === 'punjab' ? 'Punjab' : 'Federal'} · Class ${m.class} · ${m.subject}`;
  document.getElementById('editBoard').value       = m.board || 'federal';
  document.getElementById('editTitle').value       = m.title || '';
  document.getElementById('editPreviewTitle').textContent = m.title || '—';
  document.getElementById('editClass').value       = m.class || '';
  document.getElementById('editSubject').value     = m.subject || '';
  document.getElementById('editCoverImage').value  = m.coverImage || '';
  document.getElementById('editPdfLink').value     = m.pdfLink || '';
  document.getElementById('editDescription').value = m.description || '';

  const draftWaiting = !m.summary && !!m.summaryDraft;
  const sumVal = m.summary || m.summaryDraft || '';
  document.getElementById('editSummary').value = sumVal;
  updateWordMeter(document.getElementById('editSummaryCount'), sumVal);
  document.getElementById('editSummaryBadge').classList.toggle('show', draftWaiting);

  const placeholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='52' height='68'%3E%3Crect fill='%23e2e8f0' width='52' height='68'/%3E%3C/svg%3E";
  document.getElementById('editCoverPreview').src = safeHttpUrl(m.coverImage) || placeholder;

  const liveUrl = SLT.itemHref(m);
  const liveBtn = document.getElementById('editLiveUrlBtn');
  liveBtn.href = liveUrl || '#';
  liveBtn.style.display = liveUrl ? '' : 'none';

  const pdfSafe = safeHttpUrl(m.pdfLink);
  const pdfBtn = document.getElementById('editPdfOpenBtn');
  pdfBtn.href = pdfSafe || '#';
  pdfBtn.style.display = pdfSafe ? '' : 'none';

  const hint = document.getElementById('editBoardHint');
  if (hint) hint.style.display = (m.board === 'punjab' && Number(m.class) < 9) ? 'block' : 'none';

  document.getElementById('editChapterNumber').value  = m.chapterNumber || '';
  document.getElementById('editExerciseNumber').value = m.exerciseNumber || '';
  document.getElementById('editReview').checked       = !!m.review;
  document.getElementById('editReviewRow').style.display = m.type === 'notes' ? 'flex' : 'none';
  document.getElementById('editChapterTitle').value   = m.chapterTitle || '';
  document.getElementById('editModal').classList.add('active');
};

window.deleteMaterial = async function(id, fromModal) {
  if (!confirm('Delete permanently? Cannot be undone.')) return;
  try {
    await DB.delete(id);
    allMaterials = allMaterials.filter(m => m.id !== id);
    if (fromModal) closeModal('editModal');
    renderTableFiltered();
    renderStats(allMaterials);
    updateSummaryBadges();
    if (document.getElementById('summariesPage').classList.contains('active')) renderSummaries();
    toast('Material deleted', 'success');
  } catch (err) {
    toast('Error: ' + err.message, 'error');
  }
};

// ── Summaries Approval Tab ────────────────────────
function shownSummaries() {
  const f = document.getElementById('sumFilter')?.value || 'draft';
  const b = document.getElementById('sumBoard')?.value || '';
  const c = document.getElementById('sumClass')?.value || '';
  return allMaterials.filter(m => {
    if (b && m.board !== b) return false;
    if (c && String(m.class) !== c) return false;
    if (f === 'draft')   return !m.summary && !!m.summaryDraft;
    if (f === 'live')    return !!m.summary;
    if (f === 'missing') return !m.summary && !m.summaryDraft;
    return true;
  });
}

function renderSummaries() {
  const box = document.getElementById('summariesList');
  if (!box) return;
  const f = document.getElementById('sumFilter')?.value || 'draft';
  const list = shownSummaries();
  const cnt = document.getElementById('sumCount');
  if (cnt) cnt.textContent = `${list.length} item${list.length === 1 ? '' : 's'}`;
  const approveAllBtn = document.getElementById('sumApproveAll');
  if (approveAllBtn) approveAllBtn.style.display = (f === 'draft' && list.length > 0) ? '' : 'none';

  if (!list.length) {
    const msg = f === 'draft'
      ? 'No AI summary drafts waiting for approval right now. You are all caught up!'
      : f === 'live' ? 'No materials have a live summary matching these filters.' : 'No materials are missing summaries matching these filters.';
    box.innerHTML = `<div class="panel-card" style="text-align:center;color:var(--ad-muted);padding:2.5rem 1rem">${escHtml(msg)}</div>`;
    return;
  }

  const placeholder = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='38' height='50'%3E%3Crect fill='%23f1f5f9' width='38' height='50'/%3E%3C/svg%3E";
  box.innerHTML = list.map(m => {
    const text = f === 'live' ? (m.summary || '') : (m.summaryDraft || '');
    const wc = wordCount(text);
    const wcClass = (wc >= 100 && wc <= 200) ? 'ok' : (wc > 0 ? 'warn' : '');
    const pdfHref = safeHttpUrl(m.pdfLink);
    const liveHref = SLT.itemHref(m);
    const cover = safeHttpUrl(m.coverImage) || placeholder;
    const isDraft = f === 'draft';
    const isLive = f === 'live';

    return `<div class="sum-card ${isDraft ? 'is-draft' : (isLive ? 'is-live' : '')}" data-sum-card="${escHtml(m.id)}">
      <div class="sum-card-head">
        <div class="sum-card-title">
          <img src="${escHtml(cover)}" alt="" loading="lazy" onerror="this.src='${placeholder}'">
          <div>
            <strong>${escHtml(m.title)}</strong>
            <div class="sum-card-meta">
              <span class="board-badge board-${escHtml(m.board)}">${m.board === 'punjab' ? 'Punjab' : 'Federal'}</span>
              <span>Class ${escHtml(m.class)}</span>
              <span>·</span>
              <span>${escHtml(m.subject)}</span>
              <span>·</span>
              <span>${escHtml(SLT.label(m.type, m.typeLabel))}</span>
            </div>
          </div>
        </div>
        <div class="sum-card-links">
          ${pdfHref ? `<a href="${escHtml(pdfHref)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">${ic('file')} PDF</a>` : ''}
          ${liveHref ? `<a href="${escHtml(liveHref)}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">${ic('external')} Page</a>` : ''}
          <button type="button" class="btn btn-ghost btn-sm" data-mat-edit="${escHtml(m.id)}">Full Edit</button>
        </div>
      </div>

      <textarea class="sum-textarea" data-sum-text="${escHtml(m.id)}" placeholder="Write a 100–200 word summary for students…">${escHtml(text)}</textarea>

      <div class="sum-card-foot">
        <span class="word-meter ${wcClass}" data-sum-wc="${escHtml(m.id)}">${wc} ${wc === 1 ? 'word' : 'words'}</span>
        <div class="sum-card-actions">
          ${isDraft ? `<button type="button" class="btn btn-danger btn-sm" data-sum-act="discard" data-id="${escHtml(m.id)}">Discard Draft</button>` : ''}
          <button type="button" class="btn btn-success btn-sm" data-sum-act="approve" data-id="${escHtml(m.id)}">${isDraft ? 'Approve & Publish' : 'Save Summary'}</button>
        </div>
      </div>
    </div>`;
  }).join('');
}

async function approveAllSummaries() {
  const list = shownSummaries().filter(m => !m.summary && m.summaryDraft);
  if (!list.length) return;
  if (!confirm(`Approve and publish ${list.length} summary draft(s) as currently shown?`)) return;
  const btn = document.getElementById('sumApproveAll');
  btn.disabled = true;
  let ok = 0, failed = '';
  const todo = list.map(m => {
    const ta = document.querySelector(`[data-sum-text="${window.CSS && CSS.escape ? CSS.escape(m.id) : m.id}"]`);
    return { m, text: ta ? ta.value.trim() : (m.summaryDraft || '').trim() };
  });
  const worker = async () => {
    while (todo.length) {
      const { m, text } = todo.shift();
      if (!text) continue;
      try {
        await DB.approveSummary(m.id, text);
        m.summary = text;
        m.summaryDraft = null;
        ok++;
      } catch (e) { failed = e.message; }
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  btn.disabled = false;
  renderSummaries();
  renderStats(allMaterials);
  updateSummaryBadges();
  toast(`${ok} summaries published${failed ? ' (error: ' + failed + ')' : ''}`, failed ? 'warn' : 'success');
}

// ── Stats ─────────────────────────────────────────
async function renderStats(preloaded) {
  try {
    const s = await DB.getStats('all', preloaded);
    document.getElementById('totalMaterialsStat').textContent = s.total;
    document.getElementById('totalBooksStat').textContent     = s.books;
    document.getElementById('totalNotesStat').textContent     = s.notes;
    document.getElementById('typeStatsExtra').innerHTML = (s.types || [])
      .filter(t => t.slug !== 'notes' && t.slug !== 'books')
      .map(t => `<div class="stat-card"><div class="stat-number">${t.count}</div><div class="stat-label">${escHtml(t.label)}</div></div>`)
      .join('');
    document.getElementById('sumDraftCount').textContent   = s.summariesDraft;
    document.getElementById('sumLiveCount').textContent    = s.summariesLive;
    document.getElementById('sumMissingCount').textContent = s.summariesMissing;
    document.getElementById('boardFederalCount').textContent = s.byBoard.federal || 0;
    document.getElementById('boardPunjabCount').textContent  = s.byBoard.punjab || 0;
    [5, 6, 7, 8, 9, 10, 11, 12].forEach(c => {
      const el = document.getElementById('class' + c + 'Count');
      if (el) el.textContent = s.byClass[String(c)] || 0;
    });
  } catch (err) { console.error('Stats error:', err); }
}

// ── Social links ──────────────────────────────────
function addSocialRow(link = {}) {
  const row = document.createElement('div');
  row.className = 'social-row';
  row.innerHTML = '<input type="text" maxlength="40" placeholder="Title, e.g. YouTube"><input type="url" placeholder="https://..."><button type="button" class="btn btn-danger btn-sm">Remove</button>';
  const [title, url] = row.querySelectorAll('input');
  title.value = link.title || ''; url.value = link.url || '';
  row.querySelector('button').onclick = () => row.remove();
  document.getElementById('socialRows').appendChild(row);
}
async function loadSocial() {
  const st = document.getElementById('socialStatus'), save = document.getElementById('socialSaveBtn');
  const rows = document.getElementById('socialRows');
  save.disabled = true;
  try {
    const list = await Settings.getSocial();
    rows.innerHTML = ''; list.forEach(addSocialRow);
    st.textContent = ''; st.className = 'status-message'; save.disabled = false;
  } catch (err) { st.textContent = 'Could not load: ' + err.message; st.className = 'status-message error'; }
  document.getElementById('socialAddBtn').onclick = () => addSocialRow();
  document.getElementById('socialForm').onsubmit = async e => {
    e.preventDefault(); save.disabled = true;
    const list = [...rows.children].map(r => { const [t, u] = r.querySelectorAll('input'); return { title: t.value, url: u.value }; });
    try {
      await Settings.saveSocial(list);
      st.textContent = 'Saved. The footer updates within about 10 minutes.';
      st.className = 'status-message success';
      toast('Social links saved', 'success');
    } catch (err) {
      st.textContent = err.message;
      st.className = 'status-message error';
    }
    save.disabled = false;
  };
}

// ── Messages ──────────────────────────────────────
function updateMsgBadge() {
  const n = allMessages.filter(m => !m.read).length;
  const b = document.getElementById('msgBadge');
  if (b) { b.textContent = n; b.style.display = n ? 'inline-flex' : 'none'; }
}
async function loadMessages() {
  const tbody = document.getElementById('messagesTableBody');
  try {
    tbody.innerHTML = '<tr><td colspan="7" class="loading">Loading…</td></tr>';
    allMessages = await Messages.list();
    updateMsgBadge();
    renderMessages(allMessages);
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="7" class="loading">Error: ${escHtml(err.message)}</td></tr>`;
  }
}

function renderMessages(messages) {
  const tbody = document.getElementById('messagesTableBody');
  if (!messages.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="loading">No messages yet.</td></tr>';
    return;
  }
  tbody.innerHTML = messages.map(m => {
    const date    = m.sentAt ? new Date(m.sentAt).toLocaleDateString('en-GB') : '—';
    const preview = (m.message || '').substring(0, 55) + ((m.message || '').length > 55 ? '…' : '');
    return `<tr style="${!m.read ? 'font-weight:600;background:#f0f7ff;' : ''}">
      <td data-label="Status">${!m.read ? '<span class="sum-badge draft">New</span>' : '<span class="sum-badge live">Read</span>'}</td>
      <td data-label="Name">${escHtml(m.name || '')}</td>
      <td data-label="Email"><a href="mailto:${escHtml(m.email || '')}" style="color:var(--ad-primary)">${escHtml(m.email || '')}</a></td>
      <td data-label="Type">${escHtml(m.subjectLabel || m.subject || 'General')}</td>
      <td data-label="Preview">${escHtml(preview)}</td>
      <td data-label="Date">${date}</td>
      <td class="td-full"><div class="table-actions">
        <button class="btn btn-secondary btn-sm" data-msg-view="${escHtml(m.id)}">View</button>
        <button class="btn btn-danger btn-icon" data-msg-del="${escHtml(m.id)}" title="Delete">${ic('trash')}</button>
      </div></td>
    </tr>`;
  }).join('');
}

function filterMessages() {
  const search = document.getElementById('searchMessages').value.toLowerCase();
  const status = document.getElementById('filterMessageStatus').value;
  let filtered = allMessages;
  if (status === 'unread') filtered = filtered.filter(m => !m.read);
  if (status === 'read')   filtered = filtered.filter(m =>  m.read);
  if (search) filtered = filtered.filter(m =>
    [m.name, m.email, m.message].some(v => v && v.toLowerCase().includes(search))
  );
  renderMessages(filtered);
}

window.viewMessage = async function(id) {
  const msg = allMessages.find(m => m.id === id);
  if (!msg) return;
  const date = msg.sentAt ? new Date(msg.sentAt).toLocaleString('en-GB') : '—';
  document.getElementById('viewMessageBody').innerHTML = `
    <table style="width:100%;border-collapse:collapse;margin-bottom:1rem;">
      <tr><td style="padding:.4rem 0;color:#64748b;width:90px"><strong>From</strong></td><td>${escHtml(msg.name || '')}</td></tr>
      <tr><td style="padding:.4rem 0;color:#64748b"><strong>Email</strong></td><td><a href="mailto:${escHtml(msg.email || '')}" style="color:#2563eb">${escHtml(msg.email || '')}</a></td></tr>
      <tr><td style="padding:.4rem 0;color:#64748b"><strong>Date</strong></td><td>${date}</td></tr>
    </table>
    <hr style="margin:1rem 0;border:0;border-top:1px solid var(--ad-border);">
    <p style="line-height:1.75;white-space:pre-wrap;color:var(--ad-text);margin-bottom:1.5rem">${escHtml(msg.message || '')}</p>
    <a href="mailto:${escHtml(msg.email || '')}?subject=Re: StudyLeem" class="btn btn-primary">${ic('undo')} Reply</a>`;
  document.getElementById('viewMessageModal').classList.add('active');
  if (!msg.read) {
    try {
      await Messages.markRead(id);
      const idx = allMessages.findIndex(m => m.id === id);
      if (idx !== -1) allMessages[idx].read = true;
      updateMsgBadge();
      filterMessages();
    } catch (e) { console.error(e); }
  }
};

window.deleteMessage = async function(id) {
  if (!confirm('Delete this message?')) return;
  try {
    await Messages.remove(id);
    allMessages = allMessages.filter(m => m.id !== id);
    updateMsgBadge();
    filterMessages();
    toast('Message deleted', 'success');
  } catch (err) { toast('Error: ' + err.message, 'error'); }
};

// ── Approvals (legacy) ────────────────────────────
let allPending = [];
async function refreshApprovalBadge() {
  try {
    const list = await Pending.list();
    const n = list.filter(x => x.status === 'pending').length, b = document.getElementById('approvalBadge');
    if (b) { b.textContent = n; b.style.display = n ? 'inline-flex' : 'none'; }
    const lg = document.getElementById('legacyApprovalsLink');
    if (lg) lg.style.display = list.length ? '' : 'none';
  } catch (_) {}
  refreshRenameBadge();
}
async function loadApprovals() {
  const body = document.getElementById('approvalsBody');
  body.innerHTML = '<tr><td colspan="8" class="loading">Loading…</td></tr>';
  try { allPending = await Pending.list(); }
  catch (e) { body.innerHTML = '<tr><td colspan="8" class="loading">' + escHtml(e.message) + '</td></tr>'; return; }
  renderApprovals();
  const n = allPending.filter(x => x.status === 'pending').length, b = document.getElementById('approvalBadge');
  if (b) { b.textContent = n; b.style.display = n ? 'inline-flex' : 'none'; }
}
function shownApprovals() { const f = document.getElementById('approvalFilter').value; return allPending.filter(x => x.status === f); }
function renderApprovals() {
  const body = document.getElementById('approvalsBody'), list = shownApprovals(), rejected = document.getElementById('approvalFilter').value === 'rejected';
  document.getElementById('approveAllBtn').style.display = rejected ? 'none' : '';
  if (!list.length) { body.innerHTML = '<tr><td colspan="8" class="loading">' + (rejected ? 'No rejected items.' : 'Nothing is waiting for approval.') + '</td></tr>'; return; }
  body.innerHTML = list.map(p => {
    const href = safeHttpUrl(p.pdfLink);
    const cov = safeHttpUrl(p.coverImage);
    return '<tr><td class="td-full"><div class="mat-cell">' + (cov ? '<img src="' + escHtml(cov) + '" alt="" class="material-cover-thumb" referrerpolicy="no-referrer">' : '') +
      '<div class="mat-title-cell"><strong>' + escHtml(p.title || '') + '</strong><span class="mat-sub">' + escHtml(p.subject || '') + (p.seoTitle ? ' · ' + escHtml(p.seoTitle) : '') + '</span></div></div></td>' +
      '<td data-label="Board">' + escHtml(p.board === 'punjab' ? 'Punjab' : 'Federal') + '</td>' +
      '<td data-label="Class">' + escHtml(p.class) + '</td>' +
      '<td data-label="Type">' + escHtml(p.typeLabel || p.type || '') + '</td>' +
      '<td data-label="What">' + (p.action === 'replace' ? '<span class="board-badge board-federal">Replace PDF</span>' : '<span class="board-badge board-punjab">New</span>') + '</td>' +
      '<td data-label="PDF">' + (href ? '<a href="' + escHtml(href) + '" target="_blank" rel="noopener noreferrer">Open</a>' : '—') + '</td>' +
      '<td data-label="Date">' + (p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '') + '</td>' +
      '<td class="td-full"><div class="table-actions">' +
      (rejected ? '<button class="btn btn-primary btn-sm" data-ap="restore" data-id="' + escHtml(p.id) + '">Restore</button> <button class="btn btn-danger btn-sm" data-ap="remove" data-id="' + escHtml(p.id) + '">Delete</button>'
                : '<button class="btn btn-primary btn-sm" data-ap="approve" data-id="' + escHtml(p.id) + '">Approve</button> <button class="btn btn-secondary btn-sm" data-ap="reject" data-id="' + escHtml(p.id) + '">Reject</button>') + '</div></td></tr>';
  }).join('');
}
async function approvalAction(act, id, quiet) {
  try {
    if (act === 'approve') await Pending.approve(id);
    else if (act === 'reject') await Pending.reject(id);
    else if (act === 'restore') await Pending.restore(id);
    else if (act === 'remove') { if (quiet !== true && !confirm('Delete this item permanently?')) return false; await Pending.remove(id); }
    return true;
  } catch (e) { toast('Error: ' + e.message, 'error'); return false; }
}

// ── Global Delegated Click / Change / Input ───────
document.addEventListener('click', async e => {
  const cp = e.target.closest && e.target.closest('[data-copy-url]');
  if (cp) { copyText(cp.dataset.copyUrl); return; }
  const me = e.target.closest && e.target.closest('[data-mat-edit]'); if (me) return editMaterial(me.dataset.matEdit);
  const md = e.target.closest && e.target.closest('[data-mat-del]');  if (md) return deleteMaterial(md.dataset.matDel);
  const mv = e.target.closest && e.target.closest('[data-msg-view]'); if (mv) return viewMessage(mv.dataset.msgView);
  const mr = e.target.closest && e.target.closest('[data-msg-del]');  if (mr) return deleteMessage(mr.dataset.msgDel);

  const sa = e.target.closest && e.target.closest('[data-sum-act]');
  if (sa) {
    const id = sa.dataset.id, act = sa.dataset.sumAct;
    const sel = window.CSS && CSS.escape ? CSS.escape(id) : id;
    const card = document.querySelector(`[data-sum-card="${sel}"]`);
    const ta = document.querySelector(`[data-sum-text="${sel}"]`);
    const item = allMaterials.find(x => x.id === id);
    sa.disabled = true;
    try {
      if (act === 'approve') {
        const text = ta ? ta.value.trim() : '';
        if (!text) { toast('Summary text cannot be empty', 'warn'); sa.disabled = false; return; }
        await DB.approveSummary(id, text);
        if (item) { item.summary = text; item.summaryDraft = null; }
        toast('Summary approved & published!', 'success');
        if (document.getElementById('sumFilter').value !== 'live' && card) card.remove();
      } else if (act === 'discard') {
        if (!confirm('Discard this AI draft?')) { sa.disabled = false; return; }
        await DB.discardSummaryDraft(id);
        if (item) item.summaryDraft = null;
        toast('AI draft discarded', 'info');
        if (card) card.remove();
      }
      updateSummaryBadges();
      renderStats(allMaterials);
      const remain = shownSummaries().length;
      const cnt = document.getElementById('sumCount');
      if (cnt) cnt.textContent = `${remain} item${remain === 1 ? '' : 's'}`;
      if (!remain) renderSummaries();
    } catch (err) {
      toast('Error: ' + err.message, 'error');
      sa.disabled = false;
    }
    return;
  }

  const b = e.target.closest && e.target.closest('[data-ap]');
  if (b) { b.disabled = true; if (await approvalAction(b.dataset.ap, b.dataset.id)) await loadApprovals(); else b.disabled = false; return; }
  if (e.target.id === 'approveAllBtn') {
    const list = shownApprovals(); if (!list.length) return;
    if (!confirm('Approve and publish ' + list.length + ' item(s) now?')) return;
    e.target.disabled = true; let ok = 0;
    for (const p of list) { if (await approvalAction('approve', p.id)) ok++; else break; }
    e.target.disabled = false; toast(ok + ' of ' + list.length + ' published.', 'success'); loadApprovals();
  }
  if (e.target.id === 'approvalsReload') loadApprovals();
});
document.addEventListener('change', e => { if (e.target.id === 'approvalFilter') renderApprovals(); });
document.addEventListener('input', e => {
  if (e.target.matches && e.target.matches('[data-sum-text]')) {
    const id = e.target.dataset.sumText;
    const wc = document.querySelector(`[data-sum-wc="${window.CSS && CSS.escape ? CSS.escape(id) : id}"]`);
    updateWordMeter(wc, e.target.value);
  }
});

// ── Name Approvals ────────────────────────────────
var NC_SMALL = { of: 1, and: 1, the: 1, 'in': 1, to: 1, a: 1, an: 1, 'for': 1, on: 1 };
function ncTc(text) {
  return String(text || '').split(/\s+/).filter(Boolean).map(function (w, i) {
    if (w.length <= 4 && w === w.toUpperCase() && /[A-Z]/.test(w)) return w;
    var low = w.toLowerCase();
    return (i > 0 && NC_SMALL[low]) ? low : low.charAt(0).toUpperCase() + low.slice(1);
  }).join(' ');
}
var NC_TYPES = {
  'notes': ['Notes', ['notes', 'note', 'chapter notes', 'chapter note', '\u0646\u0648\u0679\u0633', '\u0646\u0648\u0679']],
  'books': ['Books', ['books', 'book', 'textbooks', 'textbook', 'text books', 'text book', '\u06a9\u062a\u0627\u0628', '\u06a9\u062a\u0628']],
  'exercises': ['Exercises', ['main exercises', 'main exercise', 'solved exercises', 'solved exercise', 'exercise solutions', 'exercise solution', 'exercises', 'exercise', '\u0645\u0634\u0642', '\u0645\u0634\u0642\u06cc\u06ba']],
  'review-exercises': ['Review Exercises', ['review exercises', 'review exercise', 'review ex', 'review', '\u0646\u0638\u0631\u062b\u0627\u0646\u06cc \u0645\u0634\u0642', '\u062c\u0627\u0626\u0632\u06c1 \u0645\u0634\u0642']],
  'mcqs-explanation': ['MCQs Explanation', ['mcqs explanations', 'mcqs explanation', 'mcq explanations', 'mcq explanation', 'mcqs with explanation', 'mcqs solution', 'mcq solution', 'mcqs', 'mcq']],
  'past-papers': ['Past Papers', ['past papers', 'past paper', 'pastpapers', 'pastpaper', 'old papers', 'old paper']]
};
var NC_SUBJECTS = {
  'Physics': ['physics', '\u0637\u0628\u06cc\u0639\u06cc\u0627\u062a', '\u0641\u0632\u06a9\u0633'],
  'Chemistry': ['chemistry', '\u06a9\u06cc\u0645\u06cc\u0627'], 'Biology': ['biology', '\u062d\u06cc\u0627\u062a\u06cc\u0627\u062a'],
  'Mathematics': ['mathematics', 'maths', 'math', '\u0631\u06cc\u0627\u0636\u06cc'],
  'Computer Science': ['computer science', 'computer studies', 'computer', '\u06a9\u0645\u067e\u06cc\u0648\u0679\u0631 \u0633\u0627\u0626\u0646\u0633', '\u06a9\u0645\u067e\u06cc\u0648\u0679\u0631'],
  'English': ['english', '\u0627\u0646\u06af\u0631\u06cc\u0632\u06cc'], 'Urdu': ['urdu', '\u0627\u0631\u062f\u0648'],
  'Islamiat': ['islamiat', 'islamiyat', 'islamic studies', '\u0627\u0633\u0644\u0627\u0645\u06cc\u0627\u062a'],
  'Pakistan Studies': ['pakistan studies', 'pak studies', '\u0645\u0637\u0627\u0644\u0639\u06c1 \u067e\u0627\u06a9\u0633\u062a\u0627\u0646'],
  'Economics': ['economics', '\u0645\u0639\u0627\u0634\u06cc\u0627\u062a'], 'Statistics': ['statistics', '\u0634\u0645\u0627\u0631\u06cc\u0627\u062a'],
  'Tarjuma Tul Quran': ['tarjuma tul quran', 'tarjama tul quran', 'tarjuma ul quran', 'tarjama ul quran', 'tarjumatul quran', 'tarjamatul quran', 'tarjama quran', 'ترجمۃ القرآن', 'ترجمہ القرآن'],
  'History': ['history', 'تاریخ'], 'Geography': ['geography', 'جغرافیہ'], 'Science': ['general science', 'science', 'سائنس'],
  'Education': ['education', '\u062a\u0639\u0644\u06cc\u0645'], 'Civics': ['civics', '\u0634\u06c1\u0631\u06cc\u062a']
};
var NC_TYPE_LOOKUP = [], NC_SUBJ_LOOKUP = [];
Object.keys(NC_TYPES).forEach(function (sl) { NC_TYPES[sl][1].forEach(function (w) { NC_TYPE_LOOKUP.push({ slug: sl, label: NC_TYPES[sl][0], tk: w.split(' '), key: w }); }); });
Object.keys(NC_SUBJECTS).forEach(function (nm) { NC_SUBJECTS[nm].forEach(function (w) { NC_SUBJ_LOOKUP.push({ name: nm, tk: w.split(' ') }); }); });
NC_TYPE_LOOKUP.sort(function (a, b) { return b.tk.length - a.tk.length; });
NC_SUBJ_LOOKUP.sort(function (a, b) { return b.tk.length - a.tk.length; });
function ncNorm(x) { return String(x).replace(/[_\-]+/g, ' ').replace(/\s+/g, ' ').trim(); }
function ncSlug(x) { x = String(x || '').toLowerCase().replace(/\s+/g, '-'); return x.replace(/[^a-z0-9\-]/g, '').replace(/-+/g, '-').replace(/^-|-$/g, ''); }
function ncEq(a, b) { for (var i = 0; i < b.length; i++) { if (i >= a.length || String(a[i]).toLowerCase() !== b[i]) return false; } return true; }
function nameCheck(fileName) {
  let s = String(fileName || '').replace(/\.pdf$/i, '').trim().replace(/\s*\(\d{1,2}\)\s*$/, '');
  let tail = '', replace = '';
  if (/[\s_-]+replace$/i.test(s)) { replace = '-REPLACE'; s = s.replace(/[\s_-]+replace$/i, ''); }
  const br = s.match(/\s*[\[(][^\[\]()]+[\])]\s*$/);
  if (br) { tail = ' ' + br[0].trim(); s = s.slice(0, br.index); }
  const t = ncNorm(s).split(' ').filter(Boolean);
  if (!tail) {
    const hit = NC_TYPE_LOOKUP.find(x => t.length > x.tk.length && ncEq(t.slice(-x.tk.length), x.tk));
    if (hit) tail = '-' + t.splice(-hit.tk.length).join('-');
  }
  let end = 0;
  for (let i = 0; i < t.length && !end; i++) {
    const sub = NC_SUBJ_LOOKUP.find(x => t.length - i >= x.tk.length && ncEq(t.slice(i), x.tk));
    if (sub) end = i + sub.tk.length;
  }
  let medium = '';
  if (end) {
    const isMed = w => /^(urdu|english|اردو)$/i.test(w || '');
    let last = t.length - 1;
    if (/^medium$/i.test(t[last])) last--;
    const at = isMed(t[end]) ? end : (last > end && isMed(t[last]) && /\d$/.test(t[last - 1])) ? last : -1;
    if (at >= 0) {
      medium = /^english$/i.test(t[at]) ? 'English' : 'Urdu';
      t.splice(at, /^medium$/i.test(t[at + 1] || '') ? 2 : 1);
    }
  }
  const NAMED = { nazam: 'Nazam', nazm: 'Nazm', ghazal: 'Ghazal', gazal: 'Ghazal', poem: 'Poem', surah: 'Surah', surat: 'Surah', sura: 'Surah', 'نظم': 'Nazam', 'غزل': 'Ghazal', 'سورہ': 'Surah', 'سورۃ': 'Surah', 'سورت': 'Surah' };
  for (let i = end; i < t.length; i++) {
    const word = NAMED[t[i].toLowerCase()];
    if (word && (!end || i === end)) { t[i] = word; if (!tail) tail = '-Notes'; break; }
  }
  const c = nameCheckBase(t.join('-') + tail + replace);
  if (c.ok && medium === 'Urdu' && c.info.subject !== 'Urdu') c.info.subject += ' (Urdu)';
  return c;
}
function nameCheckBase(fileName) {
  var s = String(fileName || '').replace(/\.pdf$/i, '').trim();
  if (/[\s_-]+replace$/i.test(s)) s = s.replace(/[\s_-]+replace$/i, '');
  var typ = null, br = /[\[(]\s*([^\])]+?)\s*[\])]\s*$/.exec(s);
  if (br) {
    var n = ncNorm(br[1]).toLowerCase(), hit = null;
    for (var q = 0; q < NC_TYPE_LOOKUP.length; q++) { if (NC_TYPE_LOOKUP[q].key === n) { hit = NC_TYPE_LOOKUP[q]; break; } }
    var sg = ncSlug(n);
    if (hit) typ = { slug: hit.slug, label: hit.label };
    else if (n && sg.length >= 2 && sg.length <= 41) typ = { slug: sg, label: ncTc(n) };
    else return { ok: false, reason: 'the type in [brackets] must use English letters or numbers' };
    s = s.slice(0, br.index);
  }
  var tokens = ncNorm(s).split(' ').filter(Boolean);
  if (!typ) {
    for (var k = 0; k < NC_TYPE_LOOKUP.length; k++) {
      var t = NC_TYPE_LOOKUP[k];
      if (tokens.length > t.tk.length + 2 && ncEq(tokens.slice(tokens.length - t.tk.length), t.tk)) { typ = { slug: t.slug, label: t.label }; tokens = tokens.slice(0, tokens.length - t.tk.length); break; }
    }
  }
  if (tokens.length < 3) return { ok: false, reason: 'the name is too short' };
  var m = /^(?:class|\u06a9\u0644\u0627\u0633)\s*(1[0-2]|[5-9])\s+(.+)$/i.exec(tokens.join(' '));
  if (!m) return { ok: false, reason: 'the name must start with Class-5 ... Class-12' };
  var rest = m[2].split(' ').filter(Boolean), sh = null;
  for (var j = 0; j < NC_SUBJ_LOOKUP.length; j++) { var x = NC_SUBJ_LOOKUP[j]; if (rest.length >= x.tk.length && ncEq(rest, x.tk)) { sh = x; break; } }
  var subject, after;
  if (sh) { subject = sh.name; after = rest.slice(sh.tk.length); }
  else {
    var pat = /^(?:ch(?:apter)?|\u0628\u0627\u0628)[0-9]*$|^(?:ex(?:ercise)?|\u0645\u0634\u0642)[0-9]*$|^review$/i, mk = -1;
    for (var i2 = 1; i2 < rest.length; i2++) { if (pat.test(rest[i2])) { mk = i2; break; } }
    var sub = mk > 0 ? rest.slice(0, mk) : [rest[0]];
    subject = ncTc(sub.join(' ')); after = rest.slice(sub.length);
    if (!/[A-Za-z]/.test(subject)) return { ok: false, reason: 'the subject "' + subject + '" is not recognised (use an English subject name)' };
  }
  if (!ncSlug(subject)) return { ok: false, reason: 'the subject cannot become a web address' };
  var item = after.join(' ');
  var marker = /^(?:review|\u0646\u0638\u0631\u062b\u0627\u0646\u06cc|\u062c\u0627\u0626\u0632\u06c1)(?:\s+(?:ex(?:ercise)?|\u0645\u0634\u0642))?\s*[0-9]+(?:\s+.+)?$/i.test(item)
    || /^(?:ex(?:ercise)?|\u0645\u0634\u0642)\s*[0-9]+\.[0-9]+(?:\s+.+)?$/i.test(item)
    || /^(?:ch(?:apter)?|\u0628\u0627\u0628)\s*[0-9]+(?:\s+.+)?$/i.test(item);
  if (!typ && !marker) return { ok: false, reason: 'no material type and no Ch / Ex / Review marker' };
  return { ok: true, info: { cls: m[1], subject: subject, type: typ ? typ.label : 'Notes', item: item } };
}

let allRename = [];
function setRenameBadge() {
  const n = allRename.filter(x => x.status === 'suggested').length, b = document.getElementById('renameBadge');
  if (b) { b.textContent = n; b.style.display = n ? 'inline-flex' : 'none'; }
}
async function refreshRenameBadge() { try { allRename = await NameQueue.list(); setRenameBadge(); } catch (_) {} }
function rqTime(msg) { const el = document.getElementById('rqTime'); if (el) el.textContent = msg || ''; }
function rqCacheGet() { try { return JSON.parse(sessionStorage.getItem('rqList') || 'null'); } catch (_) { return null; } }
function rqCacheSet(list) { try { sessionStorage.setItem('rqList', JSON.stringify(list)); } catch (_) {} }

async function loadRename(force) {
  const box = document.getElementById('rqList'), t0 = performance.now(), cached = force ? null : rqCacheGet();
  if (cached && cached.length) { allRename = cached; renderRename(); setRenameBadge(); rqTime('cached, refreshing…'); }
  else box.innerHTML = '<p class="loading">Loading…</p>';
  try { allRename = await NameQueue.list(); }
  catch (e) { if (!(cached && cached.length)) box.innerHTML = '<p class="loading">' + escHtml(e.message) + '</p>'; rqTime('could not refresh: ' + e.message); return; }
  rqCacheSet(allRename); renderRename(); setRenameBadge();
  rqTime(`${allRename.length} item(s) · ${((performance.now() - t0) / 1000).toFixed(1)}s` + (NameQueue.lastPath ? ` (${NameQueue.lastPath})` : ''));
}
function rqLocal(id, patch, drop) {
  const i = allRename.findIndex(x => x.id === id);
  if (i >= 0) { if (drop) allRename.splice(i, 1); else Object.assign(allRename[i], patch); }
  rqCacheSet(allRename); setRenameBadge();
  const card = document.querySelector('[data-card="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
  const f = document.getElementById('rqFilter').value;
  if (card && (drop || !allRename[i] || allRename[i].status !== f)) card.remove();
  if (!document.querySelector('#rqList .rq-card')) document.getElementById('rqList').innerHTML = '<p class="loading">Nothing here.</p>';
}
function shownRename() {
  const f = document.getElementById('rqFilter').value, b = document.getElementById('rqBoard').value;
  return allRename.filter(x => x.status === f && (!b || (x.board || 'federal') === b));
}
function nameCheckBoard(name, board) {
  const c = nameCheck(name);
  if (c.ok && board === 'punjab' && Number(c.info.cls) < 9) return { ok: false, reason: 'Punjab Board material is Class 9-12 only' };
  return c;
}
function rqCheckHtml(name, board) {
  const c = nameCheckBoard(name, board);
  if (!c.ok) return '<span style="color:#b45309">⚠ Heads-up: the Auto-Publisher may not accept this name (' + escHtml(c.reason) + '). You can still approve it - it will be renamed and rebranded exactly as written.</span>';
  return '<span class="rq-ok">✓ OK — Class ' + escHtml(c.info.cls) + ' · ' + escHtml(c.info.subject) + ' · ' + escHtml(c.info.type) + (c.info.item ? ' · ' + escHtml(c.info.item) : '') + '</span>';
}
function rqImgOk(t) { return /^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+\/=]+$/.test(t || ''); }
const rqThumbCache = new Map();
async function rqLoadThumbs() {
  const todo = [...document.querySelectorAll('#rqList .rq-ph[data-th]')].filter(el => el.textContent.indexOf('Loading') === 0);
  let i = 0;
  const one = async () => {
    while (i < todo.length) {
      const el = todo[i++], id = el.dataset.th;
      try {
        let t = rqThumbCache.get(id);
        if (t === undefined) { t = await NameQueue.thumb(id); rqThumbCache.set(id, t); }
        if (!el.isConnected) continue;
        if (rqImgOk(t)) { const img = document.createElement('img'); img.className = 'rq-thumb'; img.alt = 'Page 1 preview'; img.src = t; el.replaceWith(img); }
        else el.textContent = 'No preview';
      } catch (_) { if (el.isConnected) el.textContent = 'No preview'; }
    }
  };
  await Promise.all([one(), one(), one()]);
}
function renderRename() {
  const box = document.getElementById('rqList'), list = shownRename(), f = document.getElementById('rqFilter').value;
  document.getElementById('rqApproveAll').style.display = f === 'suggested' ? '' : 'none';
  if (!list.length) { box.innerHTML = '<div class="panel-card" style="text-align:center;color:var(--ad-muted);padding:2rem">Nothing here.</div>'; return; }
  box.innerHTML = list.map(p => {
    const thumb = rqImgOk(p.thumb) ? '<img class="rq-thumb" alt="Page 1 preview" src="' + p.thumb + '">'
      : '<div class="rq-thumb rq-ph" data-th="' + escHtml(p.id) + '" style="height:150px;display:flex;align-items:center;justify-content:center;color:#64748b;font-size:.8rem;text-align:center">' + (p.hasThumb === false ? 'No preview' : 'Loading preview…') + '</div>';
    const editable = p.status === 'suggested' || p.status === 'error';
    const shown = p.finalName || p.suggestedName || '';
    const acts = f === 'suggested' || f === 'error'
      ? '<button class="btn btn-primary btn-sm" data-rq="approve" data-id="' + escHtml(p.id) + '">Approve</button> <button class="btn btn-secondary btn-sm" data-rq="reject" data-id="' + escHtml(p.id) + '">Reject</button>'
      : f === 'rejected' ? '<button class="btn btn-primary btn-sm" data-rq="restore" data-id="' + escHtml(p.id) + '">Restore</button> <button class="btn btn-danger btn-sm" data-rq="remove" data-id="' + escHtml(p.id) + '">Delete</button>'
      : f === 'approved' ? '<button class="btn btn-secondary btn-sm" data-rq="restore" data-id="' + escHtml(p.id) + '">Back to waiting</button>' : '';
    return '<div class="rq-card" data-card="' + escHtml(p.id) + '">' + thumb + '<div class="rq-body">' +
      '<span class="board-badge ' + (p.board === 'punjab' ? 'board-punjab' : 'board-federal') + '">' + (p.board === 'punjab' ? 'Punjab' : 'Federal') + '</span> <small style="color:var(--ad-muted)">' + escHtml(p.folderPath || '') + '</small>' +
      '<div class="rq-label">Old name</div><div class="rq-old">' + escHtml(p.oldName || '') + '</div>' +
      '<div class="rq-label">' + (editable ? 'Suggested name — edit if needed' : 'Name') + '</div>' +
      '<input class="rq-name" type="text" value="' + escHtml(shown) + '"' + (editable ? '' : ' readonly') + ' spellcheck="false">' +
      '<div class="rq-check">' + (editable ? rqCheckHtml(shown, p.board) : '') + '</div>' +
      (p.notes ? '<div class="rq-note">' + escHtml(p.notes) + '</div>' : '') +
      (p.error ? '<div class="rq-note rq-bad">' + escHtml(p.error) + '</div>' : '') +
      '<div class="rq-actions">' + acts + '</div></div></div>';
  }).join('');
  rqLoadThumbs();
}
async function rqApprove(id) {
  const card = document.querySelector('[data-card="' + (window.CSS && CSS.escape ? CSS.escape(id) : id) + '"]');
  let name = card ? card.querySelector('.rq-name').value.trim() : '';
  if (!name) { toast('Type a name first', 'warn'); return false; }
  if (!/\.pdf$/i.test(name)) { name += '.pdf'; if (card) card.querySelector('.rq-name').value = name; }
  // the admin decides: there is no blocking check of the name
  try { await NameQueue.approve(id, name); rqLocal(id, { status: 'approved', finalName: name }); return true; }
  catch (e) { toast('Error: ' + e.message, 'error'); return false; }
}
document.addEventListener('click', async e => {
  const t = e.target;
  if (t.classList && t.classList.contains('rq-thumb') && t.tagName === 'IMG') { t.classList.toggle('rq-big'); return; }
  const b = t.closest && t.closest('[data-rq]');
  if (b) {
    b.disabled = true; let ok = false; const act = b.dataset.rq, id = b.dataset.id, t0 = performance.now();
    try {
      if (act === 'approve') ok = await rqApprove(id);
      else if (act === 'reject') { await NameQueue.reject(id); rqLocal(id, { status: 'rejected' }); ok = true; }
      else if (act === 'restore') { await NameQueue.restore(id); rqLocal(id, { status: 'suggested' }); ok = true; }
      else if (act === 'remove') { if (confirm('Delete this item permanently?')) { await NameQueue.remove(id); rqLocal(id, null, true); ok = true; } }
    } catch (err) { toast('Error: ' + err.message, 'error'); }
    if (ok) rqTime('Done in ' + ((performance.now() - t0) / 1000).toFixed(1) + 's'); else b.disabled = false;
    return;
  }
  if (t.id === 'rqApproveAll') {
    const list = shownRename().filter(x => x.status === 'suggested'); if (!list.length) return;
    if (!confirm('Approve ' + list.length + ' name(s) exactly as shown in the boxes?')) return;
    t.disabled = true; let ok = 0, skipped = 0, failed = '';
    const todo = list.map(p => ({ p, name: ((document.querySelector('[data-card="' + (window.CSS && CSS.escape ? CSS.escape(p.id) : p.id) + '"] .rq-name') || {}).value || '').trim() }));
    const worker = async () => {
      while (todo.length) {
        const it = todo.shift(), p = it.p; let name = it.name;
        if (!name) { skipped++; continue; }
        if (!/\.pdf$/i.test(name)) name += '.pdf';
        try { await NameQueue.approve(p.id, name); p.status = 'approved'; p.finalName = name; ok++; } catch (err) { failed = err.message; skipped++; }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    t.disabled = false; rqCacheSet(allRename); renderRename(); setRenameBadge();
    toast(ok + ' approved' + (skipped ? ', ' + skipped + ' not approved (empty name or an error)' : '') + (failed ? '. Error: ' + failed : ''), failed ? 'warn' : 'success');
  }
  if (t.id === 'rqReload') loadRename(true);
});
document.addEventListener('change', e => { if (e.target.id === 'rqFilter' || e.target.id === 'rqBoard') renderRename(); });
document.addEventListener('input', e => {
  if (e.target.classList && e.target.classList.contains('rq-name')) {
    const card = e.target.closest('.rq-card'), c = card.querySelector('.rq-check'), rec = allRename.find(x => x.id === card.dataset.card) || {};
    if (c) c.innerHTML = rqCheckHtml(e.target.value, rec.board);
  }
});
