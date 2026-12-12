// "My Papers" (notebook mode): works ONLY on what the student supplied (sample paper, test paper, notes).
//   action "answers"  -> a solved answer key / model answers for the paper
//   action "summary"  -> revision notes + key points + likely question types FROM that material
// The material arrives from the student's browser with the request, is sent to Gemini, and is not stored anywhere on the server.
const { FBISE_CONTEXT, SOURCE_RULES, STAGE_OF, sourcePack, limiter, guard, callGemini, clean, cleanClass } = require('./_lib');
const limited = limiter(6);
const LANGS = { en: 'English', ur: 'Urdu (Urdu script), keeping technical terms in English', roman: 'Roman Urdu (Urdu in English letters), keeping technical terms in English' };

const SYSTEM = FBISE_CONTEXT + SOURCE_RULES + `\n\nMY PAPERS RULES
- Formatting: short paragraphs, **bold** key terms, lists starting with "- " or "1.". No tables, no # headings. Use a plain line like "Q1." or "Question 2 (a)" before each answer.
- Never invent questions that are not in the material. If part of the paper is unreadable or cut off, say which part.`;

const TASKS = {
  answers: 'Solve this paper. Go question by question using the paper\'s own numbering. For MCQs give the correct option and one short reason. For short/long questions write a model answer of the right length for the marks. For numericals show Given, Formula, Substitution and Answer with unit. At the end add 3 short tips on how to score better in this kind of paper.',
  summary: 'Make revision notes from this material: (1) one line on what it covers, (2) the key points / definitions / formulas / steps exactly as the material teaches them, (3) 5 likely exam-style questions with short answers, (4) a 3-step plan to revise it. Stay inside the material.'
};

module.exports = async (req, res) => {
  const g = guard(req, res, limited, { busyMsg: 'Too many requests. Please wait a minute and try again.' });
  if (!g) return;
  const b = g.body;
  const pack = sourcePack(b);
  if (!pack.has) return res.status(400).json({ detail: 'Please add a paper, notes or a photo in My Papers first.' });
  const action = TASKS[b.action] ? b.action : 'answers';
  const cls = cleanClass(b.class), subject = clean(b.subject, 60);
  const lang = LANGS[b.lang] ? b.lang : 'en';
  const parts = [];
  if (pack.text) parts.push({ text: 'STUDENT SOURCES:\n' + pack.text + '\n\n---' });
  pack.images.forEach(d => parts.push({ inlineData: { mimeType: 'image/jpeg', data: d } }));
  parts.push({ text: `${TASKS[action]}\n${cls ? 'Class: ' + cls + ' (' + STAGE_OF(cls) + ')\n' : ''}${subject && subject !== 'all' ? 'Subject: ' + subject + '\n' : ''}Language of the answer: ${LANGS[lang]}.` });
  try {
    const out = await callGemini({ budgetMs: 52000, key: g.key, board: g.board, system: SYSTEM, contents: [{ role: 'user', parts }], maxTokens: 8192, temperature: action === 'answers' ? 0.2 : 0.4 });
    if (!out.ok) return res.status(502).json({ detail: out.detail });
    return res.status(200).json({ answer: out.text || 'I could not produce an answer from this material. Try a clearer photo or paste the text.', truncated: !!out.truncated });
  } catch (e) {
    console.error('source error', e && e.message);
    return res.status(502).json({ detail: 'LeemAI had a problem. Please try again.' });
  }
};
