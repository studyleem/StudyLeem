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
  const titles = { upload:'Upload Material', manage:'Manage Materials', stats:'Statistics', messages:'Contact Messages', approvals:'Approvals', blog:'Blog Posts', social:'Social Links' };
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
      description: document.getElementById('editDescription').value.trim()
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
      <td>${url ? `<a href="${url}" target="_blank" style="color:#2563eb;font-size:.78rem;">View ${ic('external')}</a>` : '—'}</td>
      <td>
        <div class="table-actions">
          <button class="btn btn-secondary btn-sm" onclick="editMaterial('${m.id}')">Edit</button>
          <button class="btn btn-danger btn-sm"    onclick="deleteMaterial('${m.id}')">Delete</button>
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
const SOCIAL_FIELDS = ['facebook', 'instagram', 'youtube', 'tiktok', 'x', 'whatsapp'];
async function loadSocial() {
  const st = document.getElementById('socialStatus');
  try {
    const v = await Settings.getSocial();
    SOCIAL_FIELDS.forEach(k => { document.getElementById('soc_' + k).value = v[k] || ''; });
    st.textContent = ''; st.className = 'status-message';
  } catch (err) { st.textContent = 'Could not load: ' + err.message; st.className = 'status-message error'; }
  const f = document.getElementById('socialForm');
  if (!f.dataset.bound) {
    f.dataset.bound = '1';
    f.onsubmit = async e => {
      e.preventDefault();
      const btn = document.getElementById('socialSaveBtn'); btn.disabled = true;
      const vals = {}; SOCIAL_FIELDS.forEach(k => { vals[k] = document.getElementById('soc_' + k).value.trim(); });
      try { await Settings.saveSocial(vals); st.textContent = 'Saved. The icons appear in the footer within a few minutes (cached for up to 10 minutes).'; st.className = 'status-message success'; }
      catch (err) { st.textContent = err.message; st.className = 'status-message error'; }
      btn.disabled = false;
    };
  }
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
        <button class="btn btn-secondary btn-sm" onclick="viewMessage('${m.id}')">View</button>
        <button class="btn btn-danger btn-sm"    onclick="deleteMessage('${m.id}')">Delete</button>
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
  } catch (_) {}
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
