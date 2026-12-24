/** Drafts a summary for up to 5 materials per run. Drafts are NOT shown on the site:
 *  open each item in Admin -> Edit, check the text against the PDF, then Save. Uses helpers in AutoPublisher.gs. */
function draftSummaries() {
  const key = props_().getProperty('GEMINI_API_KEY'), model = props_().getProperty('GEMINI_MODEL') || CFG.MODELS[0];
  let token = '', done = 0;
  do {
    const page = fsGet_('materials?pageSize=100' + (token ? '&pageToken=' + encodeURIComponent(token) : ''));
    for (const d of page.documents || []) {
      const f = d.fields || {};
      if (done >= 5) return;
      if (f.summary || f.summaryDraft) continue;
      const id = String((f.pdfLink || {}).stringValue || '').match(/[-\w]{25,}/);
      if (!id) continue;
      try {
        const blob = DriveApp.getFileById(id[0]).getBlob();
        if (blob.getBytes().length > 14e6) { Logger.log('Too large: ' + d.name); continue; }
        const r = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/v1beta/models/' + model + ':generateContent', {
          method: 'post', contentType: 'application/json', headers: { 'x-goog-api-key': key },
          payload: JSON.stringify({ contents: [{ parts: [
            { text: 'Write a 100-200 word plain-text summary of this PDF for students: the actual topics, key terms and question types it contains. Use only what is in the file.' },
            { inlineData: { mimeType: 'application/pdf', data: Utilities.base64Encode(blob.getBytes()) } } ] }] })
        });
        const text = JSON.parse(r.getContentText()).candidates[0].content.parts.map(p => p.text || '').join('').trim();
        const res = fsCall_('patch', fsBase_() + '/materials/' + d.name.split('/').pop() + '?updateMask.fieldPaths=summaryDraft',
          { fields: { summaryDraft: { stringValue: text } } });
        if (res.code === 200) done++; else Logger.log('Save failed ' + res.code);
      } catch (e) { Logger.log(d.name + ': ' + e.message); }
    }
    token = page.nextPageToken;
  } while (token);
}
