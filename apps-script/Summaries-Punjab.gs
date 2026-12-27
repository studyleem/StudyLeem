/** PUNJAB board copy: add to the Punjab Apps Script project.
 *  Drafts a summary for up to 5 materials per run. Drafts are NOT shown on the site:
 *  open each item in Admin -> Edit, check the text against the PDF, then Save. Uses helpers in AutoPublisher-Punjab.gs. */
function draftSummaries() {
  const BOARD = 'punjab';
  const key = props_().getProperty('GEMINI_API_KEY');
  if (!key) throw new Error('GEMINI_API_KEY is missing in Script properties.');
  const pref = props_().getProperty('GEMINI_MODEL');
  const models = (pref ? [pref] : []).concat(CFG.MODELS).filter((m, i, a) => a.indexOf(m) === i);
  const started = Date.now();
  let token = '', done = 0;
  do {
    const page = fsGet_('materials?pageSize=100' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    for (const d of page.documents || []) {
      const f = d.fields || {};
      if (done >= 5 || Date.now() - started > 4 * 60 * 1000) return;
      if (((f.board || {}).stringValue || 'federal') !== BOARD) continue;   // items with no board are Federal
      if (f.summary || f.summaryDraft) continue;
      const id = String((f.pdfLink || {}).stringValue || '').match(/[-\w]{25,}/);
      if (!id) continue;
      let pdf;
      try {
        const blob = DriveApp.getFileById(id[0]).getBlob();
        if (blob.getBytes().length > 14e6) { Logger.log('Too large: ' + d.name); continue; }
        pdf = Utilities.base64Encode(blob.getBytes());
      } catch (e) { Logger.log('Cannot open PDF for ' + d.name + ': ' + e.message); continue; }

      const text = summarise_(pdf, key, models);
      if (!text) continue;
      const res = fsCall_('patch', fsBase_() + '/materials/' + d.name.split('/').pop() + '?updateMask.fieldPaths=summaryDraft',
        { fields: { summaryDraft: { stringValue: text } } });
      if (res.code !== 200) throw new Error('Save failed ' + res.code + ': ' + res.text.slice(0, 200));
      done++;
      Logger.log('Drafted: ' + d.name);
    }
    token = page.nextPageToken;
  } while (token);
}

/** Tries each model in turn. Returns '' to skip this PDF; throws to stop the run (bad key, quota, service down). */
function summarise_(pdf, key, models) {
  let last = '', serviceProblem = false;
  for (const model of models) {
    const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
      method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key }, muteHttpExceptions: true,
      payload: JSON.stringify({ contents: [{ parts: [
        { text: 'Write a 100-200 word plain-text summary of this PDF for students: the actual topics, key terms and question types it contains. Use only what is in the file.' },
        { inlineData: { mimeType: 'application/pdf', data: pdf } } ] }] })
    });
    const code = r.getResponseCode(), body = r.getContentText();
    if (code === 200) {
      const c = (JSON.parse(body).candidates || [])[0];
      const text = ((c && c.content && c.content.parts) || []).map(p => p.text || '').join('').trim();
      if (text) return text;
      last = 'empty reply from ' + model;
      continue;
    }
    last = code + ' from ' + model + ': ' + body.slice(0, 200);
    if (code === 401 || code === 403 || /API key/i.test(body)) throw new Error('Gemini key problem. ' + last);
    if (code === 404 || code === 429 || code >= 500) serviceProblem = true;
  }
  if (serviceProblem) throw new Error('Stopping: Gemini is unavailable or out of quota. ' + last);
  Logger.log('Skipped a PDF. ' + last);
  return '';
}
