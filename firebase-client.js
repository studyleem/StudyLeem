// StudyLeem — Firebase backend (Firestore + Auth). Loaded as <script type="module">.
// Exposes globals used by every page: DB, Auth, Messages, toSlug.
import { SLT } from './types.js';
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getFirestore, collection, doc, getDoc, getDocs, addDoc, setDoc, updateDoc, deleteDoc,
  query, where, orderBy, limit, writeBatch, serverTimestamp, Timestamp
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';
import {
  getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';

// Domain lock (keep in sync with domain-guard.js): no data is fetched on any other domain.
const HOST_OK = ['studyleem.vercel.app', 'localhost', '127.0.0.1'];
if (!HOST_OK.includes(location.hostname)) throw new Error('StudyLeem: this domain is not allowed');

const firebaseConfig = {
  apiKey: "AIzaSyD3v1qSVW-DIuqLhJFRESjl903VjH55umA",
  authDomain: "studyleem0786.firebaseapp.com",
  projectId: "studyleem0786",
  storageBucket: "studyleem0786.firebasestorage.app",
  messagingSenderId: "458499883774",
  appId: "1:458499883774:web:bb623188b2c6570fe25baf",
  measurementId: "G-HB80RDNDKQ"
};

const app  = initializeApp(firebaseConfig);
const db   = getFirestore(app);
const auth = getAuth(app);

/* ── helpers ── */
function toSlug(s) {
  return String(s || '').toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9\-]/g, '')
    .replace(/-+/g, '-').replace(/^-|-$/g, '');
}
function chapterSlugOf(m) {
  if (m.type === 'books') return m.chapterSlug || (m.chapterNumber != null ? SLT.genericSlug(m) : null);   // old single textbooks have no slug (URL uses book-<id>); a book PART (chapter number) gets one
  if (m.type !== 'notes') return m.chapterSlug || SLT.genericSlug(m) || null;   // any other type: stored slug (or built from number + title)
  if (m.chapterNumber == null || m.chapterNumber === '') return toSlug(m.chapterTitle) || null;
  if (m.contentType === 'exercise') return m.review ? `review-exercise-${m.chapterNumber}` : `exercise-${m.chapterNumber}${m.exerciseNumber ? '-' + m.exerciseNumber : ''}`;
  return `chapter-${m.chapterNumber}`;
}
const ms = t => (t && typeof t.toMillis === 'function') ? t.toMillis() : (typeof t === 'number' ? t : 0);
// every material belongs to a board; documents saved before boards existed have no field and are Federal Board
const BOARD_KEYS = () => Object.keys(window.BOARDS || { federal: 1, punjab: 1 });
const curBoard = () => (window.BOARD && window.BOARD.key) || 'federal';
const boardOk = b => BOARD_KEYS().includes(String(b));
const fromDoc = d => { const x = d.data(); return { ...x, id: d.id, class: String(x.class), board: boardOk(x.board) ? x.board : 'federal', createdAt: ms(x.createdAt) }; };
const only = (list, board) => { const b = board || curBoard(); return b === 'all' ? list : list.filter(m => (m.board || 'federal') === b); };
const num = (v, f) => (v === null || v === undefined || v === '' ? null : f(v));
const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

function friendly(e) {
  const c = e && e.code || '';
  if (c.includes('permission-denied')) return new Error('Permission denied. Check Firestore rules and admin login.');
  if (c.includes('unavailable') || c.includes('network')) return new Error('Network error. Check your connection.');
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found') || c.includes('invalid-email'))
    return new Error('Invalid email or password');
  if (c.includes('too-many-requests')) return new Error('Too many attempts. Try again later.');
  return e instanceof Error ? e : new Error(String(e));
}

/* ── cache: public reads are cached 60 min to stay well inside the free Firestore 50k reads/day quota ── */
const TTL = 60 * 60 * 1000, PFX = 'sl_cache_v3:';
let _admin = false;
const cacheGet = k => { try { const o = JSON.parse(localStorage.getItem(PFX + k)); return o && Date.now() - o.t < TTL ? o.v : null; } catch (_) { return null; } };
const cacheSet = (k, v) => { try { localStorage.setItem(PFX + k, JSON.stringify({ t: Date.now(), v })); } catch (_) {} };
const cacheClear = () => { try { Object.keys(localStorage).filter(k => k.startsWith(PFX) || k.startsWith('sl_cache_v2:')).forEach(k => localStorage.removeItem(k)); } catch (_) {} };

async function cached(key, fn) {
  if (!_admin) { const hit = cacheGet(key); if (hit) return hit; }
  const v = await fn();
  if (!_admin) cacheSet(key, v);
  return v;
}

function clean(b, base = {}) {
  const m = { ...base };
  if (b.type !== undefined) {
    const r = SLT.resolve(b.type);                       // "Main Exercise" -> exercises ; "Notes" -> notes ; custom text -> its own type
    m.type = r ? r.slug : String(b.type || '').trim();
    m.typeLabel = str(String(b.typeLabel || (r ? r.label : '') || ''), 60) || undefined;
  } else if (b.typeLabel !== undefined) m.typeLabel = str(String(b.typeLabel || ''), 60);
  if (b.board !== undefined) m.board = String(b.board || '').trim();
  if (b.contentType !== undefined) m.contentType = b.contentType;
  if (b.chapterSlug !== undefined) m.chapterSlug = b.chapterSlug ? toSlug(String(b.chapterSlug)).slice(0, 90) : null;
  for (const [k, max] of [['title', 300], ['class', 4], ['subject', 200], ['chapterTitle', 300], ['coverImage', 2000], ['pdfLink', 2000], ['description', 5000], ['summary', 5000], ['session', 20]])
    if (b[k] !== undefined) m[k] = str(String(b[k] ?? ''), max);
  if (b.summary !== undefined) m.summaryDraft = null;
  if (b.chapterNumber !== undefined) m.chapterNumber = num(b.chapterNumber, v => parseInt(v, 10));
  if (b.exerciseNumber !== undefined) m.exerciseNumber = num(b.exerciseNumber, parseFloat);
  if (b.review !== undefined) m.review = !!b.review;
  return m;
}
function validate(m) {
  const e = [];
  if (!SLT.isValidType(m.type)) e.push('type (use English letters/numbers, e.g. Notes, Book, Main Exercise)');
  if (!m.title) e.push('title');
  if (!boardOk(m.board)) e.push('board');
  if (!['5', '6', '7', '8', '9', '10', '11', '12'].includes(String(m.class))) e.push('class');
  if (m.board === 'punjab' && Number(m.class) < 9) e.push('class (Punjab Board material is Class 9-12 only)');
  if (!m.subject) e.push('subject');
  for (const k of ['coverImage', 'pdfLink']) if (m[k] && !/^https?:\/\//i.test(m[k])) e.push(k + ' (must be an http/https URL)');
  if (m.chapterNumber != null && Number.isNaN(m.chapterNumber)) e.push('chapterNumber');
  if (e.length) throw new Error('Invalid: ' + e.join(', '));
}
function finalize(m) {
  if (m.type === 'notes' && !m.contentType) m.contentType = 'chapter';
  if (m.type === 'books') {
    m.contentType = null; m.review = false;
    // an old-style single textbook has no chapter info; a book part (chapter number / slug) keeps it
    if (m.chapterNumber == null && !m.chapterSlug) { m.chapterNumber = null; m.exerciseNumber = null; m.chapterTitle = null; }
  } else if (m.type !== 'notes') { m.contentType = null; m.review = false; }   // every other type: one flat list of items
  if (m.type === 'notes' && m.contentType !== 'exercise') m.review = false;
  if (m.review) m.exerciseNumber = null;          // a review exercise has no exercise number
  validate(m);
  const out = {
    board: m.board, type: m.type, typeLabel: m.typeLabel || SLT.label(m.type), contentType: m.contentType ?? null, title: m.title, class: String(m.class),
    subject: m.subject, subjectSlug: toSlug(m.subject),
    chapterNumber: m.chapterNumber ?? null, exerciseNumber: m.exerciseNumber ?? null, review: !!m.review,
    chapterTitle: m.chapterTitle ?? null, chapterSlug: chapterSlugOf(m),
    coverImage: m.coverImage || null, pdfLink: m.pdfLink || null, description: m.description || null
  };
  if (m.summary !== undefined) out.summary = m.summary || null;
  if (m.summaryDraft !== undefined) out.summaryDraft = m.summaryDraft || null;
  if (m.session) out.session = m.session;
  return out;
}

/* a new-style item (any type except old notes / old single books) must have a slug nobody else uses in the same class + subject + type */
async function uniqueItemSlug(rec) {
  const s = await getDocs(query(collection(db, 'materials'), where('class', '==', String(rec.class))));
  const taken = new Set(s.docs.map(fromDoc)
    .filter(m => m.board === rec.board && m.type === rec.type && (m.subjectSlug || toSlug(m.subject)) === rec.subjectSlug && m.chapterSlug).map(m => m.chapterSlug));
  let slug = rec.chapterSlug, n = 2;
  while (taken.has(slug)) slug = `${rec.chapterSlug.slice(0, 80)}-${n++}`;
  return slug;
}

/* ── Materials ── */
const DB = {
  setAdminMode(on) { _admin = !!on; },

  async createRecord(data) {
    try {
      const rec = finalize(clean({ ...data, board: data.board || curBoard() }));
      if (rec.type !== 'notes' && rec.chapterSlug) rec.chapterSlug = await uniqueItemSlug(rec);
      const ref = await addDoc(collection(db, 'materials'), { ...rec, createdAt: serverTimestamp() });
      cacheClear(); return { ...rec, id: ref.id, createdAt: Date.now() };
    } catch (e) { throw friendly(e); }
  },
  async create(data) {
    return (await this.createRecord(data)).id;
  },
  async approveSummary(id, text) {
    try {
      const cleanText = str(String(text || ''), 5000);
      if (!cleanText) throw new Error('Summary text cannot be empty.');
      await updateDoc(doc(db, 'materials', id), { summary: cleanText, summaryDraft: null });
      cacheClear();
    } catch (e) { throw friendly(e); }
  },
  async discardSummaryDraft(id) {
    try {
      await updateDoc(doc(db, 'materials', id), { summaryDraft: null });
      cacheClear();
    } catch (e) { throw friendly(e); }
  },
  async update(id, data) {
    try {
      const snap = await getDoc(doc(db, 'materials', id));
      if (!snap.exists()) throw new Error('Material not found');
      const b = { ...data };
      const cur = fromDoc(snap);
      if (b.exerciseNumber && cur.type === 'notes' && b.contentType === undefined) b.contentType = 'exercise';
      if (cur.type === 'notes' && b.exerciseNumber === null && b.contentType === undefined) b.contentType = 'chapter';
      await updateDoc(doc(db, 'materials', id), finalize(clean(b, cur)));
      cacheClear();
    } catch (e) { throw friendly(e); }
  },
  async delete(id) { try { await deleteDoc(doc(db, 'materials', id)); cacheClear(); } catch (e) { throw friendly(e); } },

  // board: 'federal' | 'punjab' | 'all'.  Default = the board of the page the visitor is on (window.BOARD).
  async getAll(board) {
    try {
      return only(await cached('all', async () => {
        const s = await getDocs(collection(db, 'materials'));
        return s.docs.map(fromDoc).sort((a, b) => b.createdAt - a.createdAt);
      }), board);
    } catch (e) { console.error('❌ Firestore:', e); return []; }
  },
  async getByClass(c, board) {
    try {
      return only(await cached('c' + c, async () => {
        const s = await getDocs(query(collection(db, 'materials'), where('class', '==', String(c))));
        return s.docs.map(fromDoc).sort((a, b) => b.createdAt - a.createdAt);
      }), board);
    } catch (e) { console.error('❌ Firestore:', e); return []; }
  },
  async getBySubject(c, subject, board) {
    return (await this.getByClass(c, board)).filter(m => m.subject === subject);
  },
  async getBySubjectSlug(c, slug, type, board) {
    try {
      const classHit = !_admin && cacheGet('c' + c);
      let list;
      if (classHit) {
        list = classHit.filter(m => (m.subjectSlug || toSlug(m.subject)) === slug);
      } else {
        list = await cached('cs_' + c + '_' + slug, async () => {
          const s = await getDocs(query(collection(db, 'materials'), where('class', '==', String(c)), where('subjectSlug', '==', slug)));
          if (!s.empty) return s.docs.map(fromDoc).sort((a, b) => b.createdAt - a.createdAt);
          // Fallback for legacy docs missing subjectSlug
          return (await this.getByClass(c, 'all')).filter(m => (m.subjectSlug || toSlug(m.subject)) === slug);
        });
      }
      return only(list, board).filter(m => !type || type === 'all' || m.type === type);
    } catch (e) { console.error('❌ Firestore:', e); return []; }
  },
  async getByChapterSlug(c, slug, ch, type, board) {
    const items = await this.getBySubjectSlug(c, slug, type, board);
    return items.filter(m => (m.chapterSlug || chapterSlugOf(m)) === ch);
  },
  async getById(id) {
    try {
      return await cached('id_' + id, async () => {
        const s = await getDoc(doc(db, 'materials', String(id)));
        return s.exists() ? fromDoc(s) : null;
      });
    } catch (e) { console.error('❌ Firestore:', e); return null; }
  },
  async getTypes(board) { return SLT.typesFrom(await this.getAll(board)); },
  async getStats(board, preloaded) {
    const items = Array.isArray(preloaded) ? only(preloaded, board || 'all') : await this.getAll(board || 'all');
    const stats = {
      total: items.length, books: 0, notes: 0,
      summariesLive: 0, summariesDraft: 0, summariesMissing: 0,
      byBoard: { federal: 0, punjab: 0 },
      byClass: { '5': 0, '6': 0, '7': 0, '8': 0, '9': 0, '10': 0, '11': 0, '12': 0 },
      types: SLT.typesFrom(items, { always: true })
    };
    items.forEach(m => {
      if (m.type === 'books') stats.books++;
      else if (m.type === 'notes' || !m.type) stats.notes++;
      if (stats.byClass[m.class] !== undefined) stats.byClass[m.class]++;
      if (stats.byBoard[m.board] !== undefined) stats.byBoard[m.board]++;
      if (m.summary) stats.summariesLive++;
      else if (m.summaryDraft) stats.summariesDraft++;
      else stats.summariesMissing++;
    });
    return stats;
  },

  // Bulk import (keeps document IDs so existing /book-ID links keep working). Safe to re-run.
  async importItems(items) {
    let n = 0, skipped = 0;
    for (let i = 0; i < items.length; i += 400) {
      const batch = writeBatch(db);
      for (const x of items.slice(i, i + 400)) {
        try {
          const r = SLT.resolve(x.type), type = r ? r.slug : 'notes';
          const rec = finalize(clean({
            ...x, board: x.board || curBoard(), type, typeLabel: x.typeLabel || (r ? r.label : undefined),
            class: String(x.class),
            contentType: type === 'notes' ? (x.contentType || (x.exerciseNumber ? 'exercise' : 'chapter')) : null
          }));
          if (x.chapterSlug && type !== 'books') rec.chapterSlug = x.chapterSlug;
          const t = x.createdAt ? Timestamp.fromMillis(typeof x.createdAt === 'number' ? x.createdAt : Date.parse(x.createdAt) || Date.now()) : Timestamp.now();
          const ref = x.id ? doc(db, 'materials', String(x.id)) : doc(collection(db, 'materials'));
          batch.set(ref, { ...rec, createdAt: t });
          n++;
        } catch (_) { skipped++; }
      }
      await batch.commit();
    }
    cacheClear();
    return { imported: n, skipped };
  }
};

/* ── Admin auth (Firebase Auth email/password; admin = UID listed in ADMIN_UIDS) ── */
const authReady = new Promise(res => { const un = onAuthStateChanged(auth, u => { un(); res(u); }); });
// Admin accounts (Firebase Auth UIDs). Must match the list in firestore.rules.
const ADMIN_UIDS = ['FtNUvUpPIxfMMO1ag5SARCMqDqE3'];
async function isAdminUser(u) { return !!u && ADMIN_UIDS.includes(u.uid); }
const Auth = {
  async check() { const u = await authReady.then(() => auth.currentUser); return await isAdminUser(u); },
  async login(email, password) {
    let cred;
    try { cred = await signInWithEmailAndPassword(auth, String(email).trim(), String(password)); }
    catch (e) { throw friendly(e); }
    if (!(await isAdminUser(cred.user))) {
      await signOut(auth);
      throw new Error('This account is not authorized as admin.');
    }
    return { ok: true, email: cred.user.email };
  },
  async logout() { await signOut(auth); }
};

/* ── Contact messages ── */
const Messages = {
  async send(d) {
    if (d.website) return { ok: true }; // honeypot
    const name = str(d.name, 120), email = str(d.email, 200), message = str(d.message, 5000), subjectLabel = str('[' + ((window.BOARD && window.BOARD.short) || 'FBISE') + '] ' + String(d.subjectLabel || ''), 200);   // which board the visitor was browsing
    if (!name || !message || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error('Please provide a valid name, email and message.');
    const last = +localStorage.getItem('sl_last_msg') || 0;
    if (Date.now() - last < 30000) throw new Error('Please wait a few seconds before sending another message.');
    try {
      await addDoc(collection(db, 'contact_messages'), { name, email, subjectLabel, message, read: false, sentAt: serverTimestamp() });
      localStorage.setItem('sl_last_msg', String(Date.now()));
      return { ok: true };
    } catch (e) { throw friendly(e); }
  },
  async list() {
    try {
      const s = await getDocs(query(collection(db, 'contact_messages'), orderBy('sentAt', 'desc'), limit(500)));
      return s.docs.map(d => ({ ...d.data(), id: d.id, sentAt: ms(d.data().sentAt) }));
    } catch (e) { throw friendly(e); }
  },
  async markRead(id) { try { await updateDoc(doc(db, 'contact_messages', id), { read: true }); } catch (e) { throw friendly(e); } },
  async remove(id)   { try { await deleteDoc(doc(db, 'contact_messages', id)); } catch (e) { throw friendly(e); } }
};


/* ── Blog (collection: blogPosts, document id = URL slug) ── */
const BLOG_SLUG = /^[a-z0-9][a-z0-9-]{2,90}$/;
const fromPost = d => { const x = d.data(); return { ...x, id: d.id, slug: d.id, publishedAt: ms(x.publishedAt), createdAt: ms(x.createdAt), updatedAt: ms(x.updatedAt) }; };
const Blog = {
  isValidSlug: s => BLOG_SLUG.test(String(s || '')),
  // public: published posts, newest first (cached 5 min)
  async listPublished(max = 100) {
    return cached('blog_list', async () => {
      try {
        const s = await getDocs(query(collection(db, 'blogPosts'), where('status', '==', 'published'), limit(max)));
        return s.docs.map(fromPost).sort((a, b) => b.publishedAt - a.publishedAt);
      } catch (e) { throw friendly(e); }
    });
  },
  async getBySlug(slug) {
    if (!BLOG_SLUG.test(String(slug || ''))) return null;
    try {
      const d = await getDoc(doc(db, 'blogPosts', slug));
      if (!d.exists()) return null;
      const p = fromPost(d);
      return (p.status === 'published' || _admin) ? p : null;
    } catch (e) {
      if (String(e && e.code).includes('permission-denied')) return null;
      throw friendly(e);
    }
  },
  // admin: everything including drafts
  async listAll() {
    try {
      const s = await getDocs(query(collection(db, 'blogPosts'), limit(500)));
      return s.docs.map(fromPost).sort((a, b) => (b.publishedAt || b.createdAt) - (a.publishedAt || a.createdAt));
    } catch (e) { throw friendly(e); }
  },
  async save(slug, d, isNew) {
    if (!BLOG_SLUG.test(String(slug || ''))) throw new Error('Slug must be 3-90 characters: lowercase letters, numbers and hyphens.');
    const content = str(d.content, 60000), title = str(d.title, 200);
    if (!title || content.length < 50) throw new Error('A title and some content are required.');
    const words = content.split(/\s+/).filter(Boolean).length;
    const status = d.status === 'published' ? 'published' : 'draft';
    const data = {
      title, excerpt: str(d.excerpt, 400), metaDescription: str(d.metaDescription, 200), keywords: str(d.keywords, 400),
      category: str(d.category, 60) || 'Study Tips', content, wordCount: words,
      readingMinutes: Math.max(1, Math.round(Number(d.readingMinutes)) || Math.ceil(words / 200)),
      status, updatedAt: serverTimestamp()
    };
    if (status === 'published' && !d.hadPublishedAt) data.publishedAt = serverTimestamp();
    if (isNew) { data.createdAt = serverTimestamp(); data.source = 'admin'; }
    try {
      if (isNew && (await getDoc(doc(db, 'blogPosts', slug))).exists()) throw new Error('A post with this slug already exists.');
      await setDoc(doc(db, 'blogPosts', slug), data, { merge: true });
      cacheClear();
    } catch (e) { throw friendly(e); }
  },
  async remove(slug) { try { await deleteDoc(doc(db, 'blogPosts', slug)); cacheClear(); } catch (e) { throw friendly(e); } }
};

/* ── Site settings (collection: siteSettings, document "social" = Facebook / Instagram / YouTube ... links shown in the footer) ── */
const Settings = {
  async getSocial() {
    try {
      const d = await getDoc(doc(db, 'siteSettings', 'social'));
      const x = d.exists() ? d.data() : {};
      if (Array.isArray(x.links)) return x.links;
      const old = { facebook: 'Facebook', instagram: 'Instagram', youtube: 'YouTube', tiktok: 'TikTok', x: 'X', whatsapp: 'WhatsApp' };
      return Object.keys(old).filter(k => x[k]).map(k => ({ title: old[k], url: x[k] }));
    } catch (e) { throw friendly(e); }
  },
  async saveSocial(list) {
    const links = list.map(l => ({ title: String(l.title || '').trim(), url: String(l.url || '').trim() })).filter(l => l.title || l.url);
    if (links.length > 20) throw new Error('You can add up to 20 links.');
    for (const l of links) {
      if (!l.title || l.title.length > 40) throw new Error('Every link needs a title of 1-40 characters.');
      if (!/^https:\/\/[^\s"'<>]{4,300}$/i.test(l.url)) throw new Error(l.title + ': the link must start with https://');
    }
    try { await setDoc(doc(db, 'siteSettings', 'social'), { links, updatedAt: serverTimestamp() }); try { localStorage.removeItem('sl_social_v2'); } catch (_) {} cacheClear(); }
    catch (e) { throw friendly(e); }
  }
};

/* ── Approval queue: files sent by the Apps Script auto-publishers wait here until the admin approves them ── */
const PEND_FIELDS = ['board', 'type', 'typeLabel', 'contentType', 'title', 'seoTitle', 'class', 'subject', 'subjectSlug', 'chapterNumber', 'exerciseNumber', 'review', 'chapterTitle', 'chapterSlug', 'coverImage', 'pdfLink', 'description', 'session'];
const Pending = {
  async list() {
    try {
      const s = await getDocs(query(collection(db, 'pendingMaterials'), limit(500)));
      return s.docs.map(d => { const x = d.data(); return { ...x, id: d.id, class: String(x.class || ''), status: x.status || 'pending', createdAt: ms(x.createdAt) }; })
        .sort((a, b) => b.createdAt - a.createdAt);
    } catch (e) { throw friendly(e); }
  },
  async approve(id) {
    try {
      const ref = doc(db, 'pendingMaterials', id), snap = await getDoc(ref);
      if (!snap.exists()) throw new Error('This item no longer exists.');
      const p = snap.data();
      if (p.action === 'replace') {
        if (!p.replaceId) throw new Error('Replacement item has no target.');
        const target = doc(db, 'materials', p.replaceId);
        if (!(await getDoc(target)).exists()) throw new Error('The item to replace was deleted from the site. Reject this one or upload it as new.');
        await updateDoc(target, { pdfLink: p.pdfLink || null, coverImage: p.coverImage || null, description: p.description || null, seoTitle: p.seoTitle || null, session: p.session || '2026-27', updatedAt: serverTimestamp() });
      } else {
        const mid = String(p.targetId || id);
        if (!boardOk(p.board || 'federal')) throw new Error('Unknown board on this item.');
        if ((p.board === 'punjab') && Number(p.class) < 9) throw new Error('Punjab Board material is Class 9-12 only.');
        const target = doc(db, 'materials', mid);
        if ((await getDoc(target)).exists()) throw new Error('An item with this id is already published.');
        const data = {};
        PEND_FIELDS.forEach(k => { data[k] = p[k] === undefined ? null : p[k]; });
        data.session = p.session || '2026-27';
        data.class = String(p.class); data.board = p.board || 'federal';
        data.source = 'auto-publisher'; data.approvedAt = serverTimestamp(); data.createdAt = p.createdAt || serverTimestamp();
        await setDoc(target, data);
      }
      await deleteDoc(ref); cacheClear();
    } catch (e) { throw (e && e.message && !/permission|network|unavailable/i.test(e.message)) ? e : friendly(e); }
  },
  async reject(id) { try { await updateDoc(doc(db, 'pendingMaterials', id), { status: 'rejected', rejectedAt: serverTimestamp() }); } catch (e) { throw friendly(e); } },
  async restore(id) { try { await updateDoc(doc(db, 'pendingMaterials', id), { status: 'pending' }); } catch (e) { throw friendly(e); } },
  async remove(id) { try { await deleteDoc(doc(db, 'pendingMaterials', id)); } catch (e) { throw friendly(e); } }
};

/* ── Name approvals: the Drive scripts suggest a file name + page-1 preview (collection renameQueue / renameThumbs); the admin approves or
      edits it BEFORE the PDF is renamed and rebranded.  Status: suggested -> approved -> renamed -> done  (or rejected / error).
      SPEED: this tab talks to Firestore over plain HTTPS (one small request per action, only the fields it needs, never the previews).
      The Firestore web SDK keeps a long-lived streaming connection that is very slow on some networks (45-60 s); if the HTTPS call fails
      for any reason the SDK is used as a fallback, so nothing gets worse. ── */
/* REST-BEGIN */
const FS_REST = 'https://firestore.googleapis.com/v1/projects/' + firebaseConfig.projectId + '/databases/(default)/documents';
async function fsRest(path, method, body) {
  await authReady;
  const u = auth.currentUser;
  if (!u) throw Object.assign(new Error('Not signed in'), { code: 'unauthenticated' });
  const tok = await u.getIdToken();
  const ctl = new AbortController(), to = setTimeout(() => ctl.abort(), 20000);
  try {
    const r = await fetch(FS_REST + path, { method: method || 'GET', signal: ctl.signal,
      headers: Object.assign({ Authorization: 'Bearer ' + tok }, body ? { 'Content-Type': 'application/json' } : {}), body: body ? JSON.stringify(body) : undefined });
    if (r.status === 404) return null;
    if (!r.ok) throw Object.assign(new Error('Firestore HTTP ' + r.status), { code: r.status === 403 ? 'permission-denied' : 'rest-' + r.status });
    return await r.json();
  } finally { clearTimeout(to); }
}
const fsVal = v => ('stringValue' in v ? v.stringValue : 'timestampValue' in v ? Date.parse(v.timestampValue) : 'integerValue' in v ? Number(v.integerValue) : 'booleanValue' in v ? v.booleanValue : 'doubleValue' in v ? v.doubleValue : null);
const fsDocOut = d => { const o = { id: d.name.split('/').pop() }; const fl = d.fields || {}; for (const k in fl) o[k] = fsVal(fl[k]); return o; };
const RQ_FIELDS = ['board', 'fileId', 'oldName', 'suggestedName', 'finalName', 'status', 'folderPath', 'notes', 'error', 'hasThumb', 'confident', 'createdAt', 'size'];
const rqPatch = (id, fields) => fsRest('/renameQueue/' + encodeURIComponent(id) + '?currentDocument.exists=true&' + Object.keys(fields).map(k => 'updateMask.fieldPaths=' + k).join('&'), 'PATCH', { fields });
const rqFail = e => { if (e && e.code === 'permission-denied') throw friendly(e); };
/* REST-END */
const NameQueue = {
  async list() {
    try {
      const r = await fsRest(':runQuery', 'POST', { structuredQuery: { from: [{ collectionId: 'renameQueue' }], select: { fields: RQ_FIELDS.map(x => ({ fieldPath: x })) }, limit: 400 } });
      NameQueue.lastPath = 'fast HTTPS';
      return (r || []).filter(x => x.document).map(x => { const o = fsDocOut(x.document); o.status = o.status || 'suggested'; o.createdAt = o.createdAt || 0; return o; }).sort((a, b) => b.createdAt - a.createdAt);
    } catch (e) {
      rqFail(e);
      try {
        NameQueue.lastPath = 'slow fallback';
        const s = await getDocs(query(collection(db, 'renameQueue'), limit(400)));
        return s.docs.map(d => { const x = d.data(); delete x.thumb; return { ...x, id: d.id, status: x.status || 'suggested', createdAt: ms(x.createdAt) }; }).sort((a, b) => b.createdAt - a.createdAt);
      } catch (e2) { throw friendly(e2); }
    }
  },
  async approve(id, name) {
    const n = String(name || '').trim();
    if (!/^[^\\\/:*?"<>|]{3,200}\.pdf$/i.test(n)) throw new Error('The name must end with .pdf and must not contain \\ / : * ? " < > |');
    try { await rqPatch(id, { finalName: { stringValue: n }, status: { stringValue: 'approved' }, approvedAt: { timestampValue: new Date().toISOString() } }); }
    catch (e) { rqFail(e); try { await updateDoc(doc(db, 'renameQueue', id), { finalName: n, status: 'approved', approvedAt: serverTimestamp() }); } catch (e2) { throw friendly(e2); } }
  },
  async reject(id) {
    try { await rqPatch(id, { status: { stringValue: 'rejected' }, rejectedAt: { timestampValue: new Date().toISOString() } }); }
    catch (e) { rqFail(e); try { await updateDoc(doc(db, 'renameQueue', id), { status: 'rejected', rejectedAt: serverTimestamp() }); } catch (e2) { throw friendly(e2); } }
  },
  async restore(id) {
    try { await rqPatch(id, { status: { stringValue: 'suggested' } }); }
    catch (e) { rqFail(e); try { await updateDoc(doc(db, 'renameQueue', id), { status: 'suggested' }); } catch (e2) { throw friendly(e2); } }
  },
  async remove(id) {
    try { await fsRest('/renameQueue/' + encodeURIComponent(id), 'DELETE'); try { await fsRest('/renameThumbs/' + encodeURIComponent(id), 'DELETE'); } catch (_) {} }
    catch (e) { rqFail(e); try { await deleteDoc(doc(db, 'renameQueue', id)); try { await deleteDoc(doc(db, 'renameThumbs', id)); } catch (_) {} } catch (e2) { throw friendly(e2); } }
  },
  /** The page-1 preview lives in its own small document, so the list above stays tiny and fast (old items: inline field, read on demand). */
  async thumb(id) {
    try {
      const d = await fsRest('/renameThumbs/' + encodeURIComponent(id) + '?mask.fieldPaths=thumb');
      const t = d && d.fields && d.fields.thumb && d.fields.thumb.stringValue;
      if (t) return t;
      const q = await fsRest('/renameQueue/' + encodeURIComponent(id) + '?mask.fieldPaths=thumb');
      return (q && q.fields && q.fields.thumb && q.fields.thumb.stringValue) || '';
    } catch (e) {
      try { const s = await getDoc(doc(db, 'renameThumbs', id)); if (s.exists() && s.data().thumb) return s.data().thumb; const q = await getDoc(doc(db, 'renameQueue', id)); return q.exists() ? (q.data().thumb || '') : ''; } catch (_) { return ''; }
    }
  }
};

Object.assign(window, { DB, Auth, Messages, Blog, Settings, Pending, NameQueue, toSlug });
window.dispatchEvent(new Event('firebase-ready'));
