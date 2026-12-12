// LeemAI Exam Prep: action "mock" builds a mock test (MCQs) for an entry test / any test the student names;
// action "tips" gives preparation tips and likely high-yield areas (an AI estimate, never official and never "leaked" questions).
// The student's own sample paper (browser-side "My Papers") can be sent as `sources` so questions follow that paper.
const { FBISE_CONTEXT, SOURCE_RULES, sourcePack, limiter, guard, callGemini, parseJson, clean } = require('./_lib');
const EXAMS = require('../exams.json').exams;
const limited = limiter(8);

const LANGS = { en: 'English', ur: 'Urdu (Urdu script), keeping technical terms in English', roman: 'Roman Urdu (Urdu in English letters), keeping technical terms in English' };
const LEVELS = { easy: 'easy', medium: 'medium (typical test level)', hard: 'hard (competitive, merit-deciding level)', mixed: 'a mix: about 30% easy, 50% medium, 20% hard' };

const MOCK_SYSTEM = FBISE_CONTEXT + `\n\nMOCK TEST WRITER RULES
- You write practice MCQs for Pakistani entry tests and recruitment tests. Write original questions in the typical style and difficulty of that test, based on the topics supplied. Never claim a question is from a real past paper and never reproduce copyrighted paper text.
- Exactly 4 options, exactly ONE clearly correct option, plausible distractors. Never use "all of the above", "none of the above" or "both A and B".
- Spread the questions evenly across the sections listed (or all in the one section if only one is listed). Each question carries its "section" and a short "topic".
- Calculation questions must have clean numbers and one defensible answer. If a question depends on recent news, keep it to well-established facts.
- Each explanation is 1-3 sentences: why the answer is right and the common trap.
- Respond with JSON ONLY, no markdown, exactly:
{"title":"...","questions":[{"q":"...","options":["...","...","...","..."],"answer":0,"explanation":"...","topic":"...","section":"..."}]}
"answer" is the index (0-3) of the correct option.`;

const TIPS_SYSTEM = FBISE_CONTEXT + `\n\nEXAM COACH RULES
- You give honest preparation guidance for a Pakistani test. You do NOT know the actual questions of any upcoming paper and you must never claim to. Everything you list as "likely focus" is only a reasoned estimate from the commonly published syllabus and general patterns, and may be wrong.
- Never mention leaked papers, guess papers presented as certain, or guaranteed topics. Say clearly when a detail (pattern, number of questions, marking, dates) may have changed and should be checked on the official notification.
- Be practical: what to revise first, how to practise, how to manage time, typical mistakes, exam-day habits. For tests with interviews/psychological/physical parts (e.g. ISSB) give general preparation advice only.
- Respond with JSON ONLY, no markdown, exactly:
{"overview":"2-3 sentences about what the test checks (hedged where unsure)","high_yield":[{"area":"...","why":"why it usually matters","practise":"how to practise it"}],"common_mistakes":["..."],"plan":[{"period":"e.g. Week 1","focus":"..."}],"time_strategy":["..."],"exam_day":["..."],"verify":"one sentence telling the student what to confirm on the official site"}
Limits: high_yield max 7, common_mistakes max 6, plan 4-6 entries, time_strategy max 5, exam_day max 5.`;

function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

function examOf(b) {
  const key = clean(b.exam, 40).toLowerCase();
  const e = EXAMS.find(x => x.key === key);
  if (e) return { name: e.name, full: e.full, sections: e.sections, note: e.note || '', custom: false };
  // "my own test": any name the student types, with an optional syllabus
  const name = clean(b.customName, 80);
  if (!name) return null;
  const syl = clean(b.customSyllabus, 3000);
  return { name, full: name, sections: [{ name: 'General', topics: syl ? [syl] : ['as typically tested in this test'] }], note: '', custom: true };
}

async function mock(g, b, res) {
  const e = examOf(b); const pack = sourcePack(b);
  if (!e) return res.status(400).json({ detail: 'Please choose a test (or type the name of your test).' });
  const count = Math.min(20, Math.max(3, parseInt(b.count, 10) || 10));
  const level = LEVELS[b.difficulty] ? b.difficulty : 'mixed';
  const lang = LANGS[b.lang] ? b.lang : 'en';
  const wanted = clean(b.section, 80);
  let secs = e.sections;
  if (wanted && wanted !== 'all') { const hit = secs.filter(s => s.name === wanted); if (hit.length) secs = hit; }
  const avoid = (Array.isArray(b.avoid) ? b.avoid : []).slice(0, 30).map(x => clean(x, 90)).filter(Boolean);
  const prompt = `Create ${count} multiple-choice questions for the mock test: ${e.full}.
Sections and topics:
${secs.map(s => `- ${s.name}: ${s.topics.join('; ')}`).join('\n')}
Difficulty: ${LEVELS[level]}
Language of questions and explanations: ${LANGS[lang]} (English-medium tests stay in English)
Variation code: ${Math.random().toString(36).slice(2, 8)}
${e.note ? 'Test note: ' + e.note + '\n' : ''}${pack.has ? 'The student also supplied their own sample/test paper or notes. Write NEW questions in the same style, difficulty and topics as that material.\n\nSTUDENT SOURCES:\n' + pack.text + '\n' : ''}${avoid.length ? 'Do NOT repeat these earlier questions:\n- ' + avoid.join('\n- ') : ''}`;
  const parts = [{ text: prompt }];
  pack.images.forEach(d => parts.push({ inlineData: { mimeType: 'image/jpeg', data: d } }));
  const out = await callGemini({ budgetMs: 52000, key: g.key, board: g.board, system: pack.has ? MOCK_SYSTEM + SOURCE_RULES : MOCK_SYSTEM, contents: [{ role: 'user', parts }], json: true, maxTokens: 8192, temperature: 0.8 });
  if (!out.ok) return res.status(502).json({ detail: out.detail });
  const data = parseJson(out.text);
  const raw = data && Array.isArray(data.questions) ? data.questions : [];
  const names = secs.map(s => s.name);
  const questions = [];
  for (const x of raw) {
    const opts = Array.isArray(x.options) ? x.options.map(o => clean(o, 300)).filter(Boolean) : [];
    const ans = Number.isInteger(x.answer) ? x.answer : parseInt(x.answer, 10);
    if (!x.q || opts.length !== 4 || !(ans >= 0 && ans < 4)) continue;
    const order = shuffle([0, 1, 2, 3]);
    const sec = clean(x.section, 60);
    questions.push({ q: clean(x.q, 700), options: order.map(i => opts[i]), answer: order.indexOf(ans), explanation: clean(x.explanation, 600),
      topic: clean(x.topic, 60) || sec || e.name, section: names.includes(sec) ? sec : (names[0] || 'General') });
    if (questions.length >= count) break;
  }
  if (questions.length < 3) return res.status(502).json({ detail: 'LeemAI could not build the mock test this time. Please try again.' });
  return res.status(200).json({ title: clean(data.title, 120) || `${e.name} mock test`, exam: e.name, questions });
}

async function tips(g, b, res) {
  const e = examOf(b); const pack = sourcePack(b);
  if (!e) return res.status(400).json({ detail: 'Please choose a test (or type the name of your test).' });
  const lang = LANGS[b.lang] ? b.lang : 'en';
  const prompt = `Give preparation tips for: ${e.full}.
Broad sections: ${e.sections.map(s => s.name).join(', ')}
${e.note ? 'Test note: ' + e.note + '\n' : ''}${clean(b.goal, 300) ? 'Student goal / situation: ' + clean(b.goal, 300) + '\n' : ''}Language: ${LANGS[lang]}
${pack.has ? '\nThe student supplied a sample paper / notes - base the "high_yield" areas on what is visible in them where possible.\n\nSTUDENT SOURCES:\n' + pack.text : ''}`;
  const parts = [{ text: prompt }];
  pack.images.forEach(d => parts.push({ inlineData: { mimeType: 'image/jpeg', data: d } }));
  const out = await callGemini({ budgetMs: 52000, key: g.key, board: g.board, system: pack.has ? TIPS_SYSTEM + SOURCE_RULES : TIPS_SYSTEM, contents: [{ role: 'user', parts }], json: true, maxTokens: 4096, temperature: 0.5 });
  if (!out.ok) return res.status(502).json({ detail: out.detail });
  const d = parseJson(out.text);
  if (!d) return res.status(502).json({ detail: 'Could not prepare the tips. Please try again.' });
  const arr = (v, n, m) => (Array.isArray(v) ? v : []).slice(0, n).map(s => clean(s, m)).filter(Boolean);
  return res.status(200).json({
    exam: e.name, overview: clean(d.overview, 700),
    high_yield: (Array.isArray(d.high_yield) ? d.high_yield : []).slice(0, 7).map(h => ({ area: clean(h && h.area, 120), why: clean(h && h.why, 300), practise: clean(h && h.practise, 300) })).filter(h => h.area),
    common_mistakes: arr(d.common_mistakes, 6, 250),
    plan: (Array.isArray(d.plan) ? d.plan : []).slice(0, 6).map(p => ({ period: clean(p && p.period, 40), focus: clean(p && p.focus, 300) })).filter(p => p.focus),
    time_strategy: arr(d.time_strategy, 5, 250), exam_day: arr(d.exam_day, 5, 250),
    verify: clean(d.verify, 300) || 'Please confirm the latest syllabus, pattern and dates on the official website of the testing body.',
    disclaimer: 'AI estimate for practice. It is not official, it is not based on any real paper, and it cannot predict the actual questions.'
  });
}

module.exports = async (req, res) => {
  const g = guard(req, res, limited, { busyMsg: 'Too many exam-prep requests. Please wait a minute and try again.' });
  if (!g) return;
  try {
    if (g.body.action === 'tips') return await tips(g, g.body, res);
    return await mock(g, g.body, res);
  } catch (e) {
    console.error('exam error', e && e.message);
    return res.status(502).json({ detail: 'LeemAI had a problem. Please try again.' });
  }
};
