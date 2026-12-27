/* ═══════════════════════════════════════════════════
   StudyLeem Admin Panel JS — Full Rewrite
   Handles: login, upload (chapters + exercises), manage, stats, messages
═══════════════════════════════════════════════════ */

let currentEditId = null;
let allMaterials  = [];
let allMessages   = [];

// ── Boot ──────────────────────────────────────────
document.addEventListener('DOMContentLoaded', async () => {
  DB.setAdminMode(true);
  (await Auth.check()) ? showDashboard() : showLogin();
});

// ── Auth ──────────────────────────────────────────
function showLogin() {
  document.getElementById('loginPage').style.display    = 'flex';
  document.getElementById('dashboardPage').style.display = 'none';
  document.getElementById('loginForm').onsubmit = async e => {  
    e.preventDefault();
    const errorEl = document.getElementById('loginError');
    errorEl.textContent = '';
    try {
      await Auth.login(
        document.getElementById('email').value,
        document.getElementById('password').value
      );
      showDashboard();
    } catch (err) {
      errorEl.textContent = err.message;
    }
  };
}

function showDashboard() {
  document.getElementById('loginPage').style.display    = 'none';
  document.getElementById('dashboardPage').style.display = 'flex';
  setupNavigation();
  setupForms();
  setupMobileSidebar();
  loadMaterials();
  loadStats();
}

// ── Navigation ────────────────────────────────────
function setupNavigation() {
  const titles = { upload:'Upload Material', manage:'Manage Materials', stats:'Statistics', messages:'Contact Messages', approvals:'Old approvals', rename:'Name Approvals', blog:'Blog Posts', social:'Social Links' };
  document.querySelectorAll('.admin-nav-link[data-page]').forEach(link => {
    link.onclick = e => {
      e.preventDefault();
      const page = link.dataset.page;
      document.querySelectorAll('.admin-nav-link').forEach(l => l.classList.remove('active'));
      link.classList.add('active');
      document.querySelectorAll('.admin-page').forEach(p => p.classList.remove('active'));
      document.getElementById(`${page}Page`).classList.add('active');
      document.getElementById('pageTitle').textContent = titles[page] || page;
      document.getElementById('adminSidebar').classList.remove('active');
      if (page === 'manage')   loadMaterials();
      if (page === 'stats')    loadStats();
      if (page === 'messages') loadMessages();
      if (page === 'approvals') loadApprovals();
      if (page === 'rename')   loadRename();
      if (page === 'blog')     loadBlog();
      if (page === 'social')   loadSocial();
    };
  });
  refreshApprovalBadge();
  document.getElementById('logoutBtn').onclick = async e => {
    e.preventDefault();
    if (confirm('Logout?')) { await Auth.logout(); location.reload(); }
  };
}

// ── Mobile sidebar ────────────────────────────────
function setupMobileSidebar() {
  document.getElementById('sidebarToggle').onclick = () =>
    document.getElementById('adminSidebar').classList.add('active');
  document.getElementById('adminSidebar').addEventListener('click', e => { if (e.target.closest('a,.sidebar-link,li')) e.currentTarget.classList.remove('active'); });
  document.getElementById('sidebarClose').onclick = () =>
    document.getElementById('adminSidebar').classList.remove('active');
}

// ── Forms ─────────────────────────────────────────
function setupForms() {
  const bsel = document.getElementById('board');
  bsel.value = (window.BOARD && BOARD.key) || 'federal';
  bsel.onchange = () => updateTypePreview();

  // Material type is WRITTEN by the admin (Notes, Book, Main Exercise, ...). Suggestions come from the data.
  refreshTypeList();
  document.getElementById('materialTypeText').oninput = updateTypePreview;
  ['chapterNumber','exerciseNumber','title'].forEach(id => { document.getElementById(id).oninput = updateTypePreview; });
  updateTypePreview();

  // PDF link preview
  document.getElementById('pdfLink').oninput = function () {
    const v = this.value.trim();
    const el = document.getElementById('pdfPreviewLink');
    if (!v) { el.innerHTML = ''; return; }
    const isGDrive = v.includes('drive.google.com') || /mega\.(nz|co\.nz)/i.test(v);
    el.innerHTML = isGDrive
      ? ic('check-circle') + ' ' + (v.includes('mega.') ? 'Mega link detected — will embed with the Mega viewer' : 'Google Drive link detected — will embed with Google viewer')
      : `Preview: <a href="${escHtml(v)}" target="_blank" rel="noopener">Open URL ${ic('external')}</a>`;
  };

  // Upload form
  document.getElementById('uploadForm').onsubmit = async e => {
    e.preventDefault();
    const statusEl = document.getElementById('uploadStatus');
    const btnText  = document.getElementById('uploadBtnText');
    const genUrl   = document.getElementById('generatedUrl');
    const genLink  = document.getElementById('generatedUrlLink');
    statusEl.textContent = ''; statusEl.className = '';
    genUrl.style.display = 'none';

    const typeText = document.getElementById('materialTypeText').value.trim();
    const rt = SLT.resolve(typeText);

    const data = {
      board:       document.getElementById('board').value,
      type:        typeText,
      title:       document.getElementById('title').value.trim(),
      class:       document.getElementById('class').value,
      subject:     document.getElementById('subject').value.trim(),
      coverImage:  document.getElementById('coverImage').value.trim(),
      pdfLink:     document.getElementById('pdfLink').value.trim(),
      description: document.getElementById('description').value.trim(),
      summary: document.getElementById('summary').value.trim(),
      session: '2026-27',
      chapterNumber:  parseInt(document.getElementById('chapterNumber').value) || null,
      exerciseNumber: parseFloat(document.getElementById('exerciseNumber').value) || null,
      chapterTitle:   document.getElementById('chapterTitle').value.trim() || null
    };
    if (rt && rt.slug === 'notes') data.contentType = data.exerciseNumber ? 'exercise' : 'chapter';   // same behaviour as the old Notes uploads

    // Validate
    const errors = [];
    if (!rt)              errors.push('Material type (use English letters, e.g. Notes, Book, Main Exercise)');
    if (!data.title)      errors.push('Title');
    if (!data.class)      errors.push('Class');
    if (!data.subject)    errors.push('Subject');
    if (!data.coverImage) errors.push('Cover Image URL');
    if (!data.pdfLink)    errors.push('PDF Link');
    if (!data.description) errors.push('Description');

    if (errors.length) {
      statusEl.textContent = 'Required: ' + errors.join(', ');
      statusEl.className   = 'status-message error';
      return;
    }

    try {
      btnText.textContent = 'Uploading...';
      document.getElementById('uploadForm').querySelectorAll('input,select,textarea,button').forEach(el => el.disabled = true);

      const id = await DB.create(data);

      // Build the clean URL for reference (reads the saved item so the real slug is used)
      const saved = await DB.getById(id);
      const url = saved ? SLT.itemHref(saved) : `${boardBase(data.board)}/${rt.slug}`;

      statusEl.textContent = 'Uploaded successfully!';
      statusEl.className   = 'status-message success';
      genLink.textContent  = location.origin + url;
      genLink.href         = url;
      genUrl.style.display = 'block';

      const keepBoard = document.getElementById('board').value;
      document.getElementById('uploadForm').reset();
      document.getElementById('board').value = keepBoard;           // the next upload is usually for the same board
      document.getElementById('pdfPreviewLink').innerHTML = '';
      refreshTypeList(); updateTypePreview();
      setTimeout(() => { statusEl.textContent = ''; statusEl.className = ''; }, 8000);
    } catch (err) {
      statusEl.textContent = 'Upload failed: ' + err.message;
      statusEl.className   = 'status-message error';
    } finally {
      btnText.textContent = 'Upload Material';
      document.getElementById('uploadForm').querySelectorAll('input,select,textarea,button').forEach(el => el.disabled = false);
    }
  };

  // Edit form
  document.getElementById('editForm').onsubmit = async e => {
    e.preventDefault();
    if (!currentEditId) return;
    const type = document.getElementById('editType').value;
    const updates = {
      board:       document.getElementById('editBoard').value,
      title:       document.getElementById('editTitle').value.trim(),
      class:       document.getElementById('editClass').value,
      subject:     document.getElementById('editSubject').value.trim(),
      coverImage:  document.getElementById('editCoverImage').value.trim(),
      pdfLink:     document.getElementById('editPdfLink').value.trim(),
      description: document.getElementById('editDescription').value.trim(),
      summary:     document.getElementById('editSummary').value.trim()
    };
    updates.chapterNumber  = parseInt(document.getElementById('editChapterNumber').value) || null;
    updates.exerciseNumber = parseFloat(document.getElementById('editExerciseNumber').value) || null;
    updates.chapterTitle   = document.getElementById('editChapterTitle').value.trim() || null;
    if (type === 'notes') {
      // old Notes behaviour: chapter / exercise / review exercise, slug follows the numbers
      const isRev = document.getElementById('editReview').checked;
      const isEx  = isRev || !!updates.exerciseNumber;
      if (isRev) updates.exerciseNumber = null;
      updates.review = isRev;
      updates.contentType = isEx ? 'exercise' : 'chapter';
    }
    try {
      await DB.update(currentEditId, updates);
      closeModal('editModal');
      loadMaterials();
      alert('Material updated');
    } catch (err) {
      alert('Update failed: ' + err.message);
    }
  };

  document.getElementById('closeEditModal').onclick  = () => closeModal('editModal');
  document.getElementById('closeEditModal2').onclick = () => closeModal('editModal');
  document.getElementById('closeViewMessage').onclick = () => closeModal('viewMessageModal');

  ['editModal','viewMessageModal'].forEach(id => {
    document.getElementById(id).onclick = e => { if (e.target.id === id) closeModal(id); };
  });

  const importStatus = document.getElementById('importStatus');
  const say = t => { importStatus.textContent = t; };

  document.getElementById('exportBtn').onclick = async () => {
    const items = await DB.getAll('all');
    const blob = new Blob([JSON.stringify({ items }, null, 2)], { type: 'application/json' });
    const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: `studyleem-materials-${new Date().toISOString().slice(0,10)}.json` });
    a.click(); URL.revokeObjectURL(a.href);
    say(`Exported ${items.length} materials.`);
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
      loadStats(); loadMaterials();
    } catch (e) { say('Error: ' + e.message); }
    this.value = '';
  };

  // Reads the OLD Firebase project over its public REST API (same access the old site had)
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
      loadStats(); loadMaterials();
    } catch (e) { say('Error: ' + e.message); }
    this.disabled = false;
  };

  document.getElementById('searchMaterials').oninput = filterTable;
  document.getElementById('filterClass').onchange    = filterTable;
  document.getElementById('filterBoard').onchange    = filterTable;
  document.getElementById('filterType').onchange     = filterTable;
  document.getElementById('searchMessages').oninput       = filterMessages;
  document.getElementById('filterMessageStatus').onchange = filterMessages;
}

let knownTypes = [];
async function refreshTypeList() {
  try {
    knownTypes = await DB.getTypes('all');
    const names = {}; knownTypes.forEach(t => { names[t.label] = 1; });
    ['Notes', 'Books', 'Main Exercise', 'Review Exercise', 'MCQs Explanation', 'Past Papers'].forEach(n => { names[n] = names[n] || 1; });
    document.getElementById('typeSuggestions').innerHTML = Object.keys(names).map(n => `<option value="${escHtml(n)}"></option>`).join('');
  } catch (_) {}
}
function updateTypePreview() {
  const el = document.getElementById('typePreview'), v = document.getElementById('materialTypeText').value.trim();
  const ch = document.getElementById('chapterNumber').value, ex = document.getElementById('exerciseNumber').value;
  const pill = document.getElementById('exercisePreview');
  if (pill) pill.textContent = 'Item: ' + (ch ? 'Chapter ' + ch : '—') + (ex ? ' · Exercise ' + (ch ? ch + '.' : '') + ex : '');
  el.style.background = ''; el.style.color = '';
  if (!v) { el.textContent = 'Type: — (write what you are uploading)'; return; }
  const r = SLT.resolve(v);
  if (!r) { el.textContent = 'Please write the type with English letters (e.g. "Main Exercise")'; el.style.background = '#fef2f2'; el.style.color = '#b91c1c'; return; }
  const known = knownTypes.some(t => t.slug === r.slug);
  el.textContent = `Shows as “${r.label}”  →  ${boardBase(document.getElementById('board').value)}/${r.slug}` + (known ? '' : '   ✨ NEW type – a new section will appear on the homepage');
}

function closeModal(id) {
  document.getElementById(id).classList.remove('active');
}

// ── Materials ─────────────────────────────────────
async function loadMaterials() {
  const tbody = document.getElementById('materialsTableBody');
  try {
    tbody.innerHTML = '<tr><td colspan="9" class="loading">Loading...</td></tr>';
    allMaterials = await DB.getAll('all');
    const ft = document.getElementById('filterType'), cur = ft.value;
    ft.innerHTML = '<option value="">All Types</option>' + SLT.typesFrom(allMaterials, { always: true }).map(t => `<option value="${escHtml(t.slug)}">${escHtml(t.label)} (${t.count})</option>`).join('');
    ft.value = cur;
    renderTable(allMaterials);
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="8" class="loading">Error: ${escHtml(err.message)}</td></tr>`;
  }
}

function renderTable(materials) {
  const tbody = document.getElementById('materialsTableBody');
  if (!materials.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="loading">No materials found</td></tr>';
    return;
  }
  tbody.innerHTML = materials.map(m => {
    const subSlug = m.subjectSlug || toSlug(m.subject || '');
    const url = SLT.itemHref(m);
    const chEx = m.review ? `Review Ex ${m.chapterNumber}`
      : m.contentType === 'exercise'
      ? `Ex ${m.chapterNumber}.${m.exerciseNumber || '?'}`
      : (m.chapterNumber ? `Ch ${m.chapterNumber}` + (m.exerciseNumber != null && m.exerciseNumber !== '' ? ` · Ex ${m.exerciseNumber}` : '') : '—');
    return `<tr>
      <td><img src="${escHtml(m.coverImage)}" class="material-cover-thumb"
          onerror="this.src='data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 width=%2760%27 height=%2760%27%3E%3Crect fill=%27%23f3f4f6%27 width=%2760%27 height=%2760%27/%3E%3C/svg%3E'"></td>
      <td><span class="board-badge board-${escHtml(m.board)}">${m.board === 'punjab' ? 'Punjab' : 'Federal'}</span></td>
      <td>${escHtml(m.title)}</td>
      <td>${ic(SLT.icon(m.type))} ${escHtml(SLT.label(m.type, m.typeLabel))}</td>
      <td>Class ${m.class}</td>
      <td>${escHtml(m.subject)}</td>
      <td>${chEx}</td>
      <td>${url ? `<a href="${escHtml(url)}" target="_blank" rel="noopener" style="color:#2563eb;font-size:.78rem;">View ${ic('external')}</a>` : '—'}</td>
      <td>
        <div class="table-actions">
          <button class="btn btn-secondary btn-sm" data-mat-edit="${escHtml(m.id)}">Edit</button>
          <button class="btn btn-danger btn-sm"    data-mat-del="${escHtml(m.id)}">Delete</button>
        </div>
      </td>
    </tr>`;
  }).join('');
}

function filterTable() {
  const search = document.getElementById('searchMaterials').value.toLowerCase();
  const cls    = document.getElementById('filterClass').value;
  const type   = document.getElementById('filterType').value;
  const board  = document.getElementById('filterBoard').value;
  let filtered = allMaterials;
  if (board)  filtered = filtered.filter(m => m.board === board);
  if (cls)    filtered = filtered.filter(m => m.class === cls);
  if (type)   filtered = filtered.filter(m => m.type  === type);
  if (search) filtered = filtered.filter(m =>
    [m.title, m.subject, m.chapterTitle].some(v => v && v.toLowerCase().includes(search))
  );
  renderTable(filtered);
}

window.editMaterial = function(id) {
  const m = allMaterials.find(x => x.id === id);
  if (!m) return;
  currentEditId = id;
  document.getElementById('editId').value          = id;
  document.getElementById('editType').value         = m.type;
  document.getElementById('editTypeShow').textContent = `${SLT.label(m.type, m.typeLabel)}  (${boardBase(m.board)}/${m.type})`;
  document.getElementById('editBoard').value        = m.board || 'federal';
  document.getElementById('editTitle').value        = m.title || '';
  document.getElementById('editClass').value        = m.class || '';
  document.getElementById('editSubject').value      = m.subject || '';
  document.getElementById('editCoverImage').value   = m.coverImage || '';
  document.getElementById('editPdfLink').value      = m.pdfLink || '';
  document.getElementById('editDescription').value  = m.description || '';
  document.getElementById('editSummary').value      = m.summary || m.summaryDraft || '';
  const sb = document.getElementById('editSummaryBadge');
  if (sb) sb.style.display = (!m.summary && m.summaryDraft) ? 'inline-block' : 'none';
  const chRow = document.getElementById('editChapterRow');
  chRow.style.display = 'block';
  document.getElementById('editChapterNumber').value  = m.chapterNumber || '';
  document.getElementById('editExerciseNumber').value = m.exerciseNumber || '';
  document.getElementById('editReview').checked       = !!m.review;
  document.getElementById('editReviewRow').style.display = m.type === 'notes' ? 'flex' : 'none';
  document.getElementById('editChapterTitle').value   = m.chapterTitle || '';
  document.getElementById('editModal').classList.add('active');
};

window.deleteMaterial = async function(id) {
  if (!confirm('Delete permanently? Cannot be undone.')) return;
  try {
    await DB.delete(id);
    loadMaterials(); loadStats();
    alert('Deleted');
  } catch (err) {
    alert('Error: ' + err.message);
  }
};

// ── Stats ─────────────────────────────────────────
async function loadStats() {
  try {
    const s = await DB.getStats();
    document.getElementById('totalMaterialsStat').textContent = s.total;
    document.getElementById('totalBooksStat').textContent     = s.books;
    document.getElementById('totalNotesStat').textContent     = s.notes;
    document.getElementById('typeStatsExtra').innerHTML = (s.types || []).filter(t => t.slug !== 'notes' && t.slug !== 'books')
      .map(t => `<div class="stat-card"><div class="stat-number">${t.count}</div><div class="stat-label">${escHtml(t.label)}</div></div>`).join('');
    document.getElementById('boardFederalCount').textContent = s.byBoard.federal || 0;
    document.getElementById('boardPunjabCount').textContent = s.byBoard.punjab || 0;
    [5, 6, 7, 8].forEach(c => { const el = document.getElementById('class' + c + 'Count'); if (el) el.textContent = s.byClass[String(c)] || 0; });
    document.getElementById('class9Count').textContent        = s.byClass['9']  || 0;
    document.getElementById('class10Count').textContent       = s.byClass['10'] || 0;
    document.getElementById('class11Count').textContent       = s.byClass['11'] || 0;
    document.getElementById('class12Count').textContent       = s.byClass['12'] || 0;
  } catch (err) { console.error('Stats error:', err); }
}

// ── Social links (shown in the website footer; saved in Firestore siteSettings/social) ──────────────
function addSocialRow(link = {}) {
  const row = document.createElement('div');
  row.style.cssText = 'display:flex;flex-wrap:wrap;gap:.5rem;margin-bottom:.75rem';
  row.innerHTML = '<input type="text" maxlength="40" placeholder="Title, e.g. Reddit" style="flex:1 1 9rem"><input type="url" placeholder="https://..." style="flex:3 1 14rem"><button type="button" class="btn">Remove</button>';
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
    try { await Settings.saveSocial(list); st.textContent = 'Saved. The footer updates within about 10 minutes.'; st.className = 'status-message success'; }
    catch (err) { st.textContent = err.message; st.className = 'status-message error'; }
    save.disabled = false;
  };
}

// ── Messages ──────────────────────────────────────
async function loadMessages() {
  const tbody = document.getElementById('messagesTableBody');
  try {
    tbody.innerHTML = '<tr><td colspan="7" class="loading">Loading...</td></tr>';
    allMessages = await Messages.list();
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
      <td>${!m.read ? ic('dot') + ' New' : ic('check-circle') + ' Read'}</td>
      <td>${escHtml(m.name || '')}</td>
      <td><a href="mailto:${escHtml(m.email||'')}">${escHtml(m.email||'')}</a></td>
      <td>${escHtml(m.subjectLabel || m.subject || 'General')}</td>
      <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${escHtml(preview)}</td>
      <td>${date}</td>
      <td><div class="table-actions">
        <button class="btn btn-secondary btn-sm" data-msg-view="${escHtml(m.id)}">View</button>
        <button class="btn btn-danger btn-sm"    data-msg-del="${escHtml(m.id)}">Delete</button>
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
  const msg  = allMessages.find(m => m.id === id);
  if (!msg) return;
  const date = msg.sentAt ? new Date(msg.sentAt).toLocaleString('en-GB') : '—';
  document.getElementById('viewMessageBody').innerHTML = `
    <table style="width:100%;border-collapse:collapse;margin-bottom:1rem;">
      <tr><td style="padding:.45rem 0;color:#6b7280;width:110px"><strong>From:</strong></td><td>${escHtml(msg.name||'')}</td></tr>
      <tr><td style="padding:.45rem 0;color:#6b7280"><strong>Email:</strong></td><td><a href="mailto:${escHtml(msg.email||'')}" style="color:#2563eb">${escHtml(msg.email||'')}</a></td></tr>
      <tr><td style="padding:.45rem 0;color:#6b7280"><strong>Date:</strong></td><td>${date}</td></tr>
    </table>
    <hr style="margin:1rem 0;border:1px solid #e5e7eb;">
    <p style="line-height:1.8;white-space:pre-wrap;color:#1f2937;margin-bottom:1.5rem">${escHtml(msg.message||'')}</p>
    <a href="mailto:${escHtml(msg.email||'')}?subject=Re: StudyLeem" class="btn btn-primary">${ic('undo')} Reply</a>`;
  document.getElementById('viewMessageModal').classList.add('active');
  if (!msg.read) {
    try {
      await Messages.markRead(id);
      const idx = allMessages.findIndex(m => m.id === id);
      if (idx !== -1) allMessages[idx].read = true;
      renderMessages(allMessages);
    } catch (e) { console.error(e); }
  }
};

window.deleteMessage = async function(id) {
  if (!confirm('Delete this message?')) return;
  try {
    await Messages.remove(id);
    allMessages = allMessages.filter(m => m.id !== id);
    renderMessages(allMessages);
  } catch (err) { alert('Error: ' + err.message); }
};

// ── Approvals: PDFs from the Drive auto-publishers wait here until the admin approves them ─────────────
let allPending = [];
async function refreshApprovalBadge() {
  try {
    const list = await Pending.list();
    const n = list.filter(x => x.status === 'pending').length, b = document.getElementById('approvalBadge');
    if (b) { b.textContent = n; b.style.display = n ? 'inline-block' : 'none'; }
    const lg = document.getElementById('legacyApprovalsLink'); if (lg) lg.style.display = list.length ? '' : 'none';      // the old tab only shows while it still holds items
  } catch (_) {}
  refreshRenameBadge();
}
async function loadApprovals() {
  const body = document.getElementById('approvalsBody');
  body.innerHTML = '<tr><td colspan="8" class="loading">Loading...</td></tr>';
  try { allPending = await Pending.list(); } catch (e) { body.innerHTML = '<tr><td colspan="8" class="loading">' + escHtml(e.message) + '</td></tr>'; return; }
  renderApprovals();
  const n = allPending.filter(x => x.status === 'pending').length, b = document.getElementById('approvalBadge');
  if (b) { b.textContent = n; b.style.display = n ? 'inline-block' : 'none'; }
}
function shownApprovals() { const f = document.getElementById('approvalFilter').value; return allPending.filter(x => x.status === f); }
function renderApprovals() {
  const body = document.getElementById('approvalsBody'), list = shownApprovals(), rejected = document.getElementById('approvalFilter').value === 'rejected';
  document.getElementById('approveAllBtn').style.display = rejected ? 'none' : '';
  if (!list.length) { body.innerHTML = '<tr><td colspan="8" class="loading">' + (rejected ? 'No rejected items.' : 'Nothing is waiting for approval.') + '</td></tr>'; return; }
  body.innerHTML = list.map(p => {
    const href = /^https?:\/\//i.test(p.pdfLink || '') ? p.pdfLink : '';
    return '<tr><td>' + (/^https?:\/\//i.test(p.coverImage || '') ? '<img src="' + escHtml(p.coverImage) + '" alt="" style="width:36px;height:46px;object-fit:cover;border-radius:4px;vertical-align:middle;margin-right:.5rem" referrerpolicy="no-referrer">' : '') +
      '<b>' + escHtml(p.title || '') + '</b><br><small>' + escHtml(p.subject || '') + (p.seoTitle ? ' · ' + escHtml(p.seoTitle) : '') + '</small></td>' +
      '<td>' + escHtml(p.board === 'punjab' ? 'Punjab' : 'Federal') + '</td><td>' + escHtml(p.class) + '</td><td>' + escHtml(p.typeLabel || p.type || '') + '</td>' +
      '<td>' + (p.action === 'replace' ? '<span class="board-badge board-federal">Replace PDF</span>' : '<span class="board-badge board-punjab">New</span>') + '</td>' +
      '<td>' + (href ? '<a href="' + escHtml(href) + '" target="_blank" rel="noopener noreferrer">Open</a>' : '—') + '</td>' +
      '<td>' + (p.createdAt ? new Date(p.createdAt).toLocaleDateString() : '') + '</td><td style="white-space:nowrap">' +
      (rejected ? '<button class="btn btn-primary btn-sm" data-ap="restore" data-id="' + escHtml(p.id) + '">Restore</button> <button class="btn btn-sm" data-ap="remove" data-id="' + escHtml(p.id) + '">Delete</button>'
                : '<button class="btn btn-primary btn-sm" data-ap="approve" data-id="' + escHtml(p.id) + '">Approve</button> <button class="btn btn-sm" data-ap="reject" data-id="' + escHtml(p.id) + '">Reject</button>') + '</td></tr>';
  }).join('');
}
async function approvalAction(act, id, quiet) {
  try {
    if (act === 'approve') await Pending.approve(id);
    else if (act === 'reject') await Pending.reject(id);
    else if (act === 'restore') await Pending.restore(id);
    else if (act === 'remove') { if (quiet !== true && !confirm('Delete this item permanently?')) return false; await Pending.remove(id); }
    return true;
  } catch (e) { alert('Error: ' + e.message); return false; }
}
document.addEventListener('click', async e => {
  const me = e.target.closest && e.target.closest('[data-mat-edit]'); if (me) return editMaterial(me.dataset.matEdit);
  const md = e.target.closest && e.target.closest('[data-mat-del]');  if (md) return deleteMaterial(md.dataset.matDel);
  const mv = e.target.closest && e.target.closest('[data-msg-view]'); if (mv) return viewMessage(mv.dataset.msgView);
  const mr = e.target.closest && e.target.closest('[data-msg-del]');  if (mr) return deleteMessage(mr.dataset.msgDel);
  const b = e.target.closest && e.target.closest('[data-ap]');
  if (b) { b.disabled = true; if (await approvalAction(b.dataset.ap, b.dataset.id)) await loadApprovals(); else b.disabled = false; return; }
  if (e.target.id === 'approveAllBtn') {
    const list = shownApprovals(); if (!list.length) return;
    if (!confirm('Approve and publish ' + list.length + ' item(s) now?')) return;
    e.target.disabled = true; let ok = 0;
    for (const p of list) { if (await approvalAction('approve', p.id)) ok++; else break; }
    e.target.disabled = false; alert(ok + ' of ' + list.length + ' published.'); loadApprovals();
  }
  if (e.target.id === 'approvalsReload') loadApprovals();
});
document.addEventListener('change', e => { if (e.target.id === 'approvalFilter') renderApprovals(); });

// ── Name Approvals: the Drive scripts suggest a file name; the admin approves / edits it BEFORE rename + rebrand ─────────────
/* ---- name check: a faithful port of parseName_ in AutoPublisher.gs / script_check in the rebrander.
        Would the Auto-Publisher accept this file name?  ->  { ok:true, info:{...} }  or  { ok:false, reason:'...' } ---- */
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

  // where the subject ends
  let end = 0;
  for (let i = 0; i < t.length && !end; i++) {
    const sub = NC_SUBJ_LOOKUP.find(x => t.length - i >= x.tk.length && ncEq(t.slice(i), x.tk));
    if (sub) end = i + sub.tk.length;
  }

  // Urdu / English version: right after the subject, or at the end after a chapter number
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

  // poems and surahs need no chapter number and no type word
  const NAMED = { nazam: 'Nazam', nazm: 'Nazm', ghazal: 'Ghazal', gazal: 'Ghazal', poem: 'Poem', surah: 'Surah', surat: 'Surah', sura: 'Surah',
    'نظم': 'Nazam', 'غزل': 'Ghazal', 'سورہ': 'Surah', 'سورۃ': 'Surah', 'سورت': 'Surah' };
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
  if (b) { b.textContent = n; b.style.display = n ? 'inline-block' : 'none'; }
}
async function refreshRenameBadge() { try { allRename = await NameQueue.list(); setRenameBadge(); } catch (_) {} }
function rqStyle() {
  if (document.getElementById('rqStyle')) return;
  const st = document.createElement('style'); st.id = 'rqStyle';
  st.textContent = '.rq-card{display:flex;gap:1rem;background:#fff;border:1px solid #e2e8f0;border-radius:12px;padding:.9rem;margin-bottom:.9rem;flex-wrap:wrap}' +
    '.rq-thumb{width:190px;max-width:100%;border-radius:8px;border:1px solid #e2e8f0;background:#f1f5f9;align-self:flex-start;cursor:zoom-in}' +
    '.rq-thumb.rq-big{width:min(520px,100%);cursor:zoom-out}' +
    '.rq-body{flex:1;min-width:240px}.rq-label{font-size:.72rem;text-transform:uppercase;letter-spacing:.04em;color:#64748b;margin:.5rem 0 .15rem}' +
    '.rq-old{font-size:.85rem;color:#334155;word-break:break-all}.rq-name{width:100%;box-sizing:border-box;padding:.55rem .65rem;border:1px solid #cbd5e1;border-radius:8px;font:inherit;font-size:.92rem}' +
    '.rq-check{font-size:.8rem;margin:.3rem 0}.rq-ok{color:#15803d}.rq-bad{color:#b91c1c}.rq-note{font-size:.78rem;color:#64748b;margin:.3rem 0}.rq-actions{margin-top:.5rem;display:flex;gap:.5rem;flex-wrap:wrap}';
  document.head.appendChild(st);
}
function rqTime(msg) { const el = document.getElementById('rqTime'); if (el) el.textContent = msg || ''; }
function rqCacheGet() { try { return JSON.parse(sessionStorage.getItem('rqList') || 'null'); } catch (_) { return null; } }
function rqCacheSet(list) { try { sessionStorage.setItem('rqList', JSON.stringify(list)); } catch (_) {} }
/** shows the list saved a moment ago AT ONCE, then refreshes it from the database (about 1 second) */
async function loadRename(force) {
  rqStyle();
  const box = document.getElementById('rqList'), t0 = performance.now(), cached = force ? null : rqCacheGet();
  if (cached && cached.length) { allRename = cached; renderRename(); setRenameBadge(); rqTime('showing the saved list, refreshing…'); }
  else box.innerHTML = '<p class="loading">Loading...</p>';
  try { allRename = await NameQueue.list(); }
  catch (e) { if (!(cached && cached.length)) box.innerHTML = '<p class="loading">' + escHtml(e.message) + '</p>'; rqTime('could not refresh: ' + e.message); return; }
  rqCacheSet(allRename); renderRename(); setRenameBadge();
  rqTime('Loaded ' + allRename.length + ' item(s) in ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s' + (NameQueue.lastPath ? ' (' + NameQueue.lastPath + ')' : ''));
}
/** after an action: update the item in memory and take its card away - NO reload of the list (and other cards keep what you typed) */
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
// board rule kept from the old approval step: Punjab Board material is Class 9-12 only
function nameCheckBoard(name, board) {
  const c = nameCheck(name);
  if (c.ok && board === 'punjab' && Number(c.info.cls) < 9) return { ok: false, reason: 'Punjab Board material is Class 9-12 only' };
  return c;
}
function rqCheckHtml(name, board) {
  const c = nameCheckBoard(name, board);
  if (!c.ok) return '<span class="rq-bad">✗ The publisher would not accept this name: ' + escHtml(c.reason) + '</span>';
  return '<span class="rq-ok">✓ OK — Class ' + escHtml(c.info.cls) + ' · ' + escHtml(c.info.subject) + ' · ' + escHtml(c.info.type) + (c.info.item ? ' · ' + escHtml(c.info.item) : '') + '</span>';
}
function rqImgOk(t) { return /^data:image\/(?:jpeg|png);base64,[A-Za-z0-9+\/=]+$/.test(t || ''); }
const rqThumbCache = new Map();
/** previews are loaded one by one AFTER the list is shown (the list itself is tiny) - 3 at a time */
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
  if (!list.length) { box.innerHTML = '<p class="loading">Nothing here.</p>'; return; }
  box.innerHTML = list.map(p => {
    const thumb = rqImgOk(p.thumb) ? '<img class="rq-thumb" alt="Page 1 preview" src="' + p.thumb + '">'
      : '<div class="rq-thumb rq-ph" data-th="' + escHtml(p.id) + '" style="height:150px;display:flex;align-items:center;justify-content:center;color:#64748b;font-size:.8rem;text-align:center">' + (p.hasThumb === false ? 'No preview' : 'Loading preview…') + '</div>';
    const editable = p.status === 'suggested' || p.status === 'error';
    const shown = p.finalName || p.suggestedName || '';
    const acts = f === 'suggested' || f === 'error'
      ? '<button class="btn btn-primary btn-sm" data-rq="approve" data-id="' + escHtml(p.id) + '">Approve</button> <button class="btn btn-sm" data-rq="reject" data-id="' + escHtml(p.id) + '">Reject</button>'
      : f === 'rejected' ? '<button class="btn btn-primary btn-sm" data-rq="restore" data-id="' + escHtml(p.id) + '">Restore</button> <button class="btn btn-sm" data-rq="remove" data-id="' + escHtml(p.id) + '">Delete</button>'
      : f === 'approved' ? '<button class="btn btn-sm" data-rq="restore" data-id="' + escHtml(p.id) + '">Back to waiting</button>' : '';
    return '<div class="rq-card" data-card="' + escHtml(p.id) + '">' + thumb + '<div class="rq-body">' +
      '<span class="board-badge ' + (p.board === 'punjab' ? 'board-punjab' : 'board-federal') + '">' + (p.board === 'punjab' ? 'Punjab' : 'Federal') + '</span> <small>' + escHtml(p.folderPath || '') + '</small>' +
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
  const name = card ? card.querySelector('.rq-name').value.trim() : '';
  const rec = allRename.find(x => x.id === id) || {};
  const c = nameCheckBoard(name, rec.board);
  if (!c.ok) { alert('Cannot approve yet: ' + c.reason); return false; }
  try { await NameQueue.approve(id, name); rqLocal(id, { status: 'approved', finalName: name }); return true; } catch (e) { alert('Error: ' + e.message); return false; }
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
    } catch (err) { alert('Error: ' + err.message); }
    if (ok) rqTime('Done in ' + ((performance.now() - t0) / 1000).toFixed(1) + ' s'); else b.disabled = false;
    return;
  }
  if (t.id === 'rqApproveAll') {
    const list = shownRename().filter(x => x.status === 'suggested'); if (!list.length) return;
    if (!confirm('Approve ' + list.length + ' name(s) exactly as shown in the boxes? Names the publisher would not accept are skipped.')) return;
    t.disabled = true; let ok = 0, skipped = 0, failed = '';
    const todo = list.map(p => ({ p, name: ((document.querySelector('[data-card="' + (window.CSS && CSS.escape ? CSS.escape(p.id) : p.id) + '"] .rq-name') || {}).value || '').trim() }));
    const worker = async () => {                                   // 4 at a time
      while (todo.length) {
        const { p, name } = todo.shift();
        if (!nameCheckBoard(name, p.board).ok) { skipped++; continue; }
        try { await NameQueue.approve(p.id, name); p.status = 'approved'; p.finalName = name; ok++; } catch (err) { failed = err.message; }
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
    t.disabled = false; rqCacheSet(allRename); renderRename(); setRenameBadge();
    alert(ok + ' approved' + (skipped ? ', ' + skipped + ' skipped (fix the name first)' : '') + (failed ? '. Error: ' + failed : '') + '.');
  }
  if (t.id === 'rqReload') loadRename(true);
});
document.addEventListener('change', e => { if (e.target.id === 'rqFilter' || e.target.id === 'rqBoard') renderRename(); });
document.addEventListener('input', e => { if (e.target.classList && e.target.classList.contains('rq-name')) { const card = e.target.closest('.rq-card'), c = card.querySelector('.rq-check'), rec = allRename.find(x => x.id === card.dataset.card) || {}; if (c) c.innerHTML = rqCheckHtml(e.target.value, rec.board); } });

// ── Utilities ─────────────────────────────────────
function escHtml(t) {
  if (!t) return '';
  const d = document.createElement('div');
  d.textContent = t;
  return d.innerHTML;
}

function toSlug(str) {
  return String(str).toLowerCase().replace(/\s+/g,'-').replace(/[^a-z0-9\-]/g,'').replace(/-+/g,'-').replace(/^-|-$/g,'');
}
