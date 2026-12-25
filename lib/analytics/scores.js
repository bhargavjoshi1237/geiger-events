import { questionsOf, summarise } from "../community/questions.js";

// Survey scores from the answers events.community_results counts. Pure.

const NOTHING = { answers: 0, promoters: 0, passives: 0, detractors: 0 };

export const npsOf = (s) => (s.answers ? Math.round(((s.promoters - s.detractors) / s.answers) * 100) : null);

// One survey: how many scored it, the 0 to 10 spread, and the average of its 1 to 5 ratings.
export function surveyScore(record, tally, responses) {
  const questions = summarise(questionsOf(record), (tally || []).map((t) => ({ ...t, people: Number(t.people) })), responses);
  const spread = Array.from({ length: 11 }, () => 0);
  const stars = Array.from({ length: 5 }, () => 0);
  for (const q of questions) {
    for (const bar of q.bars || []) {
      if (bar.removed) continue;
      if (q.type === "nps") spread[Number(bar.answer)] += bar.people;
      if (q.type === "rating") stars[Number(bar.answer) - 1] += bar.people;
    }
  }
  return { questions, responses, spread, stars, nps: bucket(spread), ...rating(stars) };
}

function bucket(spread) {
  const of = (from, to) => spread.slice(from, to + 1).reduce((n, v) => n + v, 0);
  const s = { promoters: of(9, 10), passives: of(7, 8), detractors: of(0, 6) };
  return { ...s, answers: s.promoters + s.passives + s.detractors };
}

function rating(stars) {
  const ratings = stars.reduce((n, v) => n + v, 0);
  return { ratings, average: ratings ? stars.reduce((n, v, i) => n + v * (i + 1), 0) / ratings : null };
}

// Several surveys added up from their answers, never by averaging averages.
export function addScores(scores) {
  const spread = Array.from({ length: 11 }, (_, i) => scores.reduce((n, s) => n + s.spread[i], 0));
  const stars = Array.from({ length: 5 }, (_, i) => scores.reduce((n, s) => n + s.stars[i], 0));
  return { responses: scores.reduce((n, s) => n + s.responses, 0), spread, stars, nps: scores.length ? bucket(spread) : NOTHING, ...rating(stars) };
}
