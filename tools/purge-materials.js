#!/usr/bin/env node
/*
 * StudyLeem – standalone script to REMOVE every uploaded PDF item (Firestore collection `materials`) from the website.
 * Run it on YOUR computer with a Firebase service-account key. It is not part of the website and is never deployed.
 *
 *   One-time setup:   npm install firebase-admin
 *   Service account:  Firebase console > Project settings > Service accounts > "Generate new private key"  (keep the .json file private!)
 *
 *   1) Look first (nothing is deleted):
 *        node purge-materials.js --key serviceAccount.json
 *   2) Delete (a full backup file is written FIRST, then the documents are deleted):
 *        node purge-materials.js --key serviceAccount.json --delete
 *      The script asks you to type the project id to confirm.
 *   3) Optional filters:     --board federal | punjab        --class 9        --type notes
 *        node purge-materials.js --key serviceAccount.json --board punjab --class 9 --delete
 *   4) Also empty the approval queue (collection pendingMaterials):   add  --include-pending
 *   5) Put the backup back (only if you change your mind):
 *        node purge-materials.js --key serviceAccount.json --restore materials-backup-2026-12-12T10-00-00.json
 *
 * What it deletes: only the Firestore documents (title, class, subject, PDF link, cover link, description...).
 * It does NOT touch your Google Drive PDFs, the blog, contact messages, social links or any other collection.
 * After the purge, re-upload your PDFs with the Drive auto-publishers (they will now send them to Approvals) or the admin panel.
 */
'use strict';
const fs = require('fs');
const path = require('path');
const readline = require('readline');

const args = process.argv.slice(2);
const has = f => args.includes(f);
const val = f => { const i = args.indexOf(f); return i > -1 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : ''; };

if (has('--help') || has('-h') || !val('--key')) {
  console.log(fs.readFileSync(__filename, 'utf8').split('*/')[0].replace(/^#!.*\n/, '').replace(/^\/\*\n?/, '').replace(/^ \* ?/gm, ''));
  process.exit(val('--key') ? 0 : 1);
}

let admin;
try { admin = require('firebase-admin'); }
catch (_) { console.error('Missing package. Run:  npm install firebase-admin   (in the folder that contains this file)'); process.exit(1); }

const keyFile = path.resolve(val('--key'));
if (!fs.existsSync(keyFile)) { console.error('Service-account file not found: ' + keyFile); process.exit(1); }
const sa = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
admin.initializeApp({ credential: admin.credential.cert(sa) });
const db = admin.firestore();
const Timestamp = admin.firestore.Timestamp;

/* Firestore -> JSON (timestamps kept so the backup can be restored exactly) */
const toJson = v => {
  if (v instanceof Timestamp) return { __ts: v.toDate().toISOString() };
  if (Array.isArray(v)) return v.map(toJson);
  if (v && typeof v === 'object') { const o = {}; for (const k of Object.keys(v)) o[k] = toJson(v[k]); return o; }
  return v;
};
const fromJson = v => {
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    if (typeof v.__ts === 'string' && Object.keys(v).length === 1) return Timestamp.fromDate(new Date(v.__ts));
    const o = {}; for (const k of Object.keys(v)) o[k] = fromJson(v[k]); return o;
  }
  return Array.isArray(v) ? v.map(fromJson) : v;
};
const ask = q => new Promise(res => { const rl = readline.createInterface({ input: process.stdin, output: process.stdout }); rl.question(q, a => { rl.close(); res(a.trim()); }); });
const chunk = (a, n) => { const o = []; for (let i = 0; i < a.length; i += n) o.push(a.slice(i, i + n)); return o; };

async function readAll(collection) {
  const out = []; let last = null;
  for (;;) {
    let q = db.collection(collection).orderBy(admin.firestore.FieldPath.documentId()).limit(500);
    if (last) q = q.startAfter(last);
    const snap = await q.get();
    if (snap.empty) break;
    snap.docs.forEach(d => out.push({ id: d.id, data: d.data() }));
    last = snap.docs[snap.docs.length - 1];
  }
  return out;
}

function matches(d, f) {
  const x = d.data;
  if (f.board && (x.board || 'federal') !== f.board) return false;     // documents saved before boards existed are Federal
  if (f.cls && String(x.class) !== f.cls) return false;
  if (f.type && String(x.type || '').toLowerCase() !== f.type.toLowerCase()) return false;
  return true;
}

async function restore(file) {
  const j = JSON.parse(fs.readFileSync(path.resolve(file), 'utf8'));
  if (j.app !== 'StudyLeem materials backup' || !Array.isArray(j.docs)) throw new Error('This is not a StudyLeem materials backup file.');
  console.log(`Backup of project "${j.project}" with ${j.docs.length} document(s) from ${j.createdAt}.`);
  if (j.project !== sa.project_id) console.log(`WARNING: the backup is from project "${j.project}" but your key is for "${sa.project_id}".`);
  if ((await ask(`Type the project id (${sa.project_id}) to restore into it: `)) !== sa.project_id) { console.log('Cancelled.'); return; }
  let n = 0;
  for (const part of chunk(j.docs, 400)) {
    const b = db.batch();
    part.forEach(d => b.set(db.collection(j.collection || 'materials').doc(d.id), fromJson(d.data)));
    await b.commit(); n += part.length; console.log(`  restored ${n}/${j.docs.length}`);
  }
  console.log('Done.');
}

async function main() {
  if (val('--restore')) return restore(val('--restore'));
  const filter = { board: val('--board').toLowerCase(), cls: val('--class'), type: val('--type') };
  if (filter.board && !['federal', 'punjab'].includes(filter.board)) throw new Error('--board must be federal or punjab');
  const targets = [{ name: 'materials', label: 'uploaded PDF items' }];
  if (has('--include-pending')) targets.push({ name: 'pendingMaterials', label: 'items waiting for approval' });

  console.log(`Project: ${sa.project_id}`);
  const plan = [];
  for (const t of targets) {
    const all = await readAll(t.name);
    const hit = all.filter(d => matches(d, filter));
    plan.push({ ...t, hit, total: all.length });
    const byBoard = {}; hit.forEach(d => { const k = (d.data.board || 'federal') + ' class ' + d.data.class; byBoard[k] = (byBoard[k] || 0) + 1; });
    console.log(`\n${t.name}: ${hit.length} of ${all.length} document(s) match (${t.label}).`);
    Object.keys(byBoard).sort().forEach(k => console.log('   ' + k + ': ' + byBoard[k]));
  }
  if (!has('--delete')) { console.log('\nDRY RUN – nothing was deleted. Add --delete to delete (a backup is written first).'); return; }
  if (!plan.some(p => p.hit.length)) { console.log('\nNothing to delete.'); return; }

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const backup = path.resolve(`materials-backup-${stamp}.json`);
  fs.writeFileSync(backup, JSON.stringify({ app: 'StudyLeem materials backup', project: sa.project_id, createdAt: new Date().toISOString(), collection: 'materials', filter,
    docs: plan[0].hit.map(d => ({ id: d.id, data: toJson(d.data) })),
    pending: (plan[1] ? plan[1].hit.map(d => ({ id: d.id, data: toJson(d.data) })) : []) }));
  console.log(`\nBackup written: ${backup}  (keep it until you have re-uploaded everything)`);

  const answer = await ask(`This will DELETE ${plan.map(p => p.hit.length + ' ' + p.name).join(' + ')} from the LIVE website database.\nType the project id (${sa.project_id}) to continue: `);
  if (answer !== sa.project_id) { console.log('Cancelled – nothing deleted.'); return; }
  for (const p of plan) {
    let n = 0;
    for (const part of chunk(p.hit, 400)) {
      const b = db.batch(); part.forEach(d => b.delete(db.collection(p.name).doc(d.id))); await b.commit(); n += part.length;
      console.log(`  ${p.name}: deleted ${n}/${p.hit.length}`);
    }
  }
  console.log('\nDone. The website caches pages for up to ~30 minutes, so old pages may still show for a while.');
}
main().then(() => process.exit(0), e => { console.error('\nERROR: ' + (e && e.message || e)); process.exit(1); });
