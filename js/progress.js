'use strict';

const progressKey = 'oqaats:v1:';
const levels = ['A1', 'A2', 'B1', 'B2'];
const courseIds = [...levels, 'drive'];
const courseLabel = id => id === 'drive' ? 'Водіння' : id;
const defaultTargets = { guided: 10, recall: 10 };

function readSaved(key, fallback) {
  try {
    return JSON.parse(localStorage.getItem(progressKey + key)) ?? fallback;
  } catch {
    return fallback;
  }
}

function readTargets() {
  const saved = accountUser ? accountTargets ?? defaultTargets : readSaved('targets', defaultTargets);
  return Object.fromEntries(Object.entries(defaultTargets).map(([stage, fallback]) => {
    const value = saved[stage];
    return [stage, Number.isInteger(value) && value >= 1 && value <= 100 ? value : fallback];
  }));
}

const reviewIntervals = [1, 3, 7, 14, 30];
const reviewSessionSize = 12;
const dayMs = 24 * 60 * 60 * 1000;

function readStoredWord(wordId) {
  return accountUser ? accountWords.get(wordId) ?? {} : readSaved('word:' + wordId, {});
}

function readWord(wordId) {
  const saved = readStoredWord(wordId);
  const stage = ['guided', 'recall', 'learned'].includes(saved.stage) ? saved.stage : 'guided';
  const streak = Number.isSafeInteger(saved.streak) && saved.streak >= 0 ? saved.streak : 0;
  return { stage, streak };
}

function advanceWord({ stage, streak }, correct, targets) {
  if (stage === 'learned') return { stage, streak };
  if (!correct) return { stage, streak: 0 };
  if (streak + 1 < targets[stage]) return { stage, streak: streak + 1 };
  return { stage: stage === 'guided' ? 'recall' : 'learned', streak: 0 };
}

async function saveTargets(targets) {
  if (accountUser && syncCourse.current) return syncCourse.commit(doc=>Object.assign(doc.preferences,targets));
  if (accountUser) {
    const { error } = await accountClient.from('oqaats_settings').upsert({ user_id: accountUser.id, ...targets });
    if (error) throw error;
    accountTargets = targets;
  } else {
    localStorage.setItem(progressKey + 'targets', JSON.stringify(targets));
  }
}

async function saveAttempt(wordId, stage, correct) {
  if (accountUser && syncCourse.current) {
    let result;
    await syncCourse.commit(doc=>{
      const w = doc.progress.words[wordId] ??= {stage:0,streak:0,interval:0};
      if (['guided','recall','learned'][w.stage] !== stage) return;
      result = advanceWord({stage,streak:w.streak},correct,doc.preferences);
      w.stage = ['guided','recall','learned'].indexOf(result.stage);
      w.streak = result.streak;
      if (w.stage === 2) w.due = Date.now()+dayMs;
    });
    return result;
  }
  if (accountUser) {
    const result = await accountRpc('oqaats_save_attempt', {
      p_account: accountUser.id,
      p_word_id: wordId,
      p_stage: stage,
      p_revision: accountWords.get(wordId)?.revision ?? 0,
      p_correct: correct
    });
    if (result.accepted && result.stage === 'learned') {
      result.reviewDueAt = new Date(Date.now() + dayMs).toISOString();
    }
    accountWords.set(wordId, { ...readStoredWord(wordId), ...result });
    if (result.accepted) accountTargets = { ...readTargets(), [stage]: result.target };
    return result.accepted ? result : null;
  }

  function write() {
    const current = readWord(wordId);
    if (current.stage !== stage) return null;
    const updated = advanceWord(current, correct, readTargets());
    if (updated.stage === 'learned') {
      updated.reviewDueAt = new Date(Date.now() + dayMs).toISOString();
    }
    localStorage.setItem(progressKey + 'word:' + wordId, JSON.stringify(updated));
    return updated;
  }

  return navigator.locks ? navigator.locks.request(progressKey + 'word:' + wordId, write) : write();
}

function reviewIsDue(word, now) {
  return word.stage === 'learned' && (!word.reviewDueAt || Date.parse(word.reviewDueAt) <= now);
}

function collectDueReviews(exercises, now = Date.now()) {
  const due = new Map();
  const checked = new Set();
  for (const question of Object.values(exercises).flat()) {
    if (!checked.has(question.wordId)) {
      checked.add(question.wordId);
      if (reviewIsDue(readStoredWord(question.wordId), now)) due.set(question.wordId, []);
    }
    due.get(question.wordId)?.push(question);
  }
  return due;
}

async function saveReview(wordId, correct) {
  if (accountUser && syncCourse.current) {
    let result;
    await syncCourse.commit(doc=>{
      const w = doc.progress.words[wordId];
      if (!w || w.stage !== 2 || w.due > Date.now()) return;
      w.interval = correct ? Math.min(w.interval+1,4) : 0;
      w.due = Date.now()+reviewIntervals[w.interval]*dayMs;
      result = {reviewStep:w.interval,reviewDueAt:new Date(w.due).toISOString()};
    });
    return result;
  }
  if (accountUser) {
    const result = await accountRpc('oqaats_save_review', {
      p_account: accountUser.id, p_word_id: wordId, p_correct: correct
    });
    if (result) accountWords.set(wordId, { ...readStoredWord(wordId), ...result });
    return result;
  }

  function write() {
    const word = readStoredWord(wordId);
    const now = Date.now();
    if (!reviewIsDue(word, now)) return null;
    const reviewStep = correct ? Math.min((word.reviewStep ?? 0) + 1, reviewIntervals.length - 1) : 0;
    const reviewDueAt = new Date(now + dayMs * reviewIntervals[reviewStep]).toISOString();
    localStorage.setItem(progressKey + 'word:' + wordId, JSON.stringify({ ...word, reviewStep, reviewDueAt }));
    return { reviewStep, reviewDueAt };
  }

  return navigator.locks ? navigator.locks.request(progressKey + 'word:' + wordId, write) : write();
}

function scoreAnswer(question, written) {
  const characters = Array.from(written.trim().normalize('NFC'));
  const expected = Array.from(question.answer.normalize('NFC'));
  if (characters.length !== expected.length) return null;

  const letter = /^\p{L}$/u;
  let typoIndex = -1;
  for (let index = 0; index < expected.length; index++) {
    const entered = characters[index];
    const correct = expected[index];
    if (entered.toLowerCase() === correct.toLowerCase()) continue;
    if (typoIndex !== -1 || !letter.test(entered) || !letter.test(correct)) return null;
    typoIndex = index;
  }
  return { characters, typoIndex };
}

function shuffle(items) {
  const shuffled = [...items];
  for (let index = shuffled.length - 1; index > 0; index--) {
    const other = Math.floor(Math.random() * (index + 1));
    [shuffled[index], shuffled[other]] = [shuffled[other], shuffled[index]];
  }
  return shuffled;
}

async function fetchExercises() {
  const [response] = await Promise.all([fetch('./data/exercises.json'), topics.load()]);
  if (!response.ok) throw new Error('Exercise data unavailable');
  return { ...await response.json(), drive: topics.drivingExercises };
}

// The Web Speech API provides names and locales, but no standard quality flag.
function germanVoices(voices) {
  function rank(voice) {
    const name = voice.name + ' ' + voice.voiceURI;
    let score = /^de[-_]DE/i.test(voice.lang) ? 40 : 0;
    if (/premium|natural|neural|natürlich|wavenet|siri/i.test(name)) score += 30;
    else if (/enhanced|erweitert|verbessert|покращен|улучшен/i.test(name)) score += 25;
    else if (/google deutsch|google german/i.test(name)) score += 15;
    // macOS may list character voices before its standard German reader.
    else if (/^(anna|анна)(?:\s|$)/i.test(voice.name) || /[.-]anna(?:$|[.-])/i.test(voice.voiceURI)) score += 10;
    else if (/compact|espeak|novelty/i.test(name)) score -= 10;
    return score + Number(!!voice.default);
  }
  return voices.filter(v => /^de([-_]|$)/i.test(v.lang)).sort((a, b) => rank(b) - rank(a));
}
