// The questions behind a poll or survey, and what counts as an answer. Pure; shared by the editor, the public page and the server.

export const QUESTION_TYPES = [
  { value: "text", label: "Written answer" },
  { value: "choice", label: "One choice" },
  { value: "multi", label: "Several choices" },
  { value: "yesno", label: "Yes or no" },
  { value: "rating", label: "Rating, 1 to 5" },
  { value: "nps", label: "Recommend, 0 to 10" },
];
const TYPES = new Set(QUESTION_TYPES.map((t) => t.value));
export const POLL_QUESTION = "vote";
const MAX_TEXT = 2000;

const clean = (list) => [...new Set((Array.isArray(list) ? list : []).map((v) => String(v ?? "").trim().slice(0, 200)).filter(Boolean))].slice(0, 50);
const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

// What someone can pick, or null for a written answer.
export function choicesOf(question) {
  if (question.type === "yesno") return ["Yes", "No"];
  if (question.type === "rating") return range(1, 5);
  if (question.type === "nps") return range(0, 10);
  return question.type === "text" ? null : question.options;
}

// config.questions stays a plain list of texts, which the phone app edits too; config.form adds the type and options by text.
export function questionsOf(record) {
  const config = record?.config || {};
  if (record?.module === "poll") return [{ id: POLL_QUESTION, text: record.name || "", type: config.multiple ? "multi" : "choice", options: clean(config.options), required: true }];
  const form = Array.isArray(config.form) ? config.form.filter((q) => q && typeof q === "object") : [];
  const seen = new Set();
  return clean(config.questions).map((text) => {
    const known = form.find((q) => String(q.text || "").trim() === text) || {};
    let id = String(known.id || text).slice(0, 200);
    if (seen.has(id)) id = `${id}#${seen.size}`;
    seen.add(id);
    return { id, text, type: TYPES.has(known.type) ? known.type : "text", options: clean(known.options), required: Boolean(known.required) };
  });
}

// What still stops it from taking answers.
export function questionProblems(record) {
  const questions = questionsOf(record);
  if (record.module === "poll") return questions[0].options.length < 2 ? ["Add at least two options."] : [];
  if (!questions.length) return ["Add at least one question."];
  return questions.filter((q) => ["choice", "multi"].includes(q.type) && q.options.length < 2).map((q) => `"${q.text}" needs at least two options.`);
}

// { answers } ready to store, or { error } in words for the person answering.
export function checkAnswers(questions, given) {
  const answers = {};
  for (const q of questions) {
    const raw = given && typeof given === "object" ? given[q.id] : undefined;
    const choices = choicesOf(q);
    let value;
    if (!choices) value = String(raw ?? "").trim().slice(0, MAX_TEXT);
    else if (q.type === "multi") value = clean(Array.isArray(raw) ? raw : []).filter((v) => choices.includes(v));
    else value = choices.includes(String(raw ?? "")) ? String(raw) : "";
    if (!value.length) {
      if (q.required) return { error: questions.length > 1 ? `Please answer "${q.text}".` : "Pick an answer first." };
      continue;
    }
    answers[q.id] = value;
  }
  return Object.keys(answers).length ? { answers } : { error: "Answer at least one question." };
}

// question id -> [{ answer, people, share }], in the order the choices are shown. Answers since removed come last.
export function summarise(questions, tally, responses) {
  return questions.map((q) => {
    const choices = choicesOf(q);
    const rows = (tally || []).filter((t) => t.question === q.id);
    if (!choices) return { ...q, answered: 0, bars: null };
    const people = new Map(rows.map((r) => [r.answer, Number(r.people) || 0]));
    const gone = rows.filter((r) => !choices.includes(r.answer)).map((r) => r.answer);
    const answered = q.type === "multi" ? responses : rows.reduce((n, r) => n + Number(r.people), 0);
    const bars = [...choices, ...gone].map((answer) => ({ answer, people: people.get(answer) || 0, share: answered ? Math.round(((people.get(answer) || 0) / answered) * 100) : 0, removed: !choices.includes(answer) }));
    const scored = ["rating", "nps"].includes(q.type) && answered;
    const total = bars.reduce((n, b) => n + Number(b.answer) * b.people, 0);
    const out = { ...q, answered, bars };
    if (scored) out.average = Math.round((total / answered) * 10) / 10;
    if (scored && q.type === "nps") {
      const of = (test) => bars.filter((b) => test(Number(b.answer))).reduce((n, b) => n + b.people, 0);
      out.nps = Math.round(((of((v) => v >= 9) - of((v) => v <= 6)) / answered) * 100);
    }
    return out;
  });
}

// Taking answers right now?
export const isOpen = (record, now = new Date()) => ["Live", "Open"].includes(record?.status) && !(record.endsAt && new Date(record.endsAt) <= now);
