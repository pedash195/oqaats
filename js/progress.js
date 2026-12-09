'use strict';

const progressKey = 'oqaats:v1:';
const levels = ['A1', 'A2', 'B1', 'B2'];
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

function readWord(wordId) {
  const saved = accountUser ? accountWords.get(wordId) ?? {} : readSaved('word:' + wordId, {});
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
  if (accountUser) {
    const { error } = await accountClient.from('oqaats_settings').upsert({ user_id: accountUser.id, ...targets });
    if (error) throw error;
    accountTargets = targets;
  } else {
    localStorage.setItem(progressKey + 'targets', JSON.stringify(targets));
  }
}

async function saveAttempt(wordId, stage, correct) {
  if (accountUser) {
    const result = await accountRpc('oqaats_save_attempt', {
      p_account: accountUser.id,
      p_word_id: wordId,
      p_stage: stage,
      p_revision: accountWords.get(wordId)?.revision ?? 0,
      p_correct: correct
    });
    accountWords.set(wordId, result);
    if (result.accepted) accountTargets = { ...readTargets(), [stage]: result.target };
    return result.accepted ? result : null;
  }

  function write() {
    const current = readWord(wordId);
    if (current.stage !== stage) return null;
    const updated = advanceWord(current, correct, readTargets());
    localStorage.setItem(progressKey + 'word:' + wordId, JSON.stringify(updated));
    return updated;
  }

  return navigator.locks ? navigator.locks.request(progressKey + 'word:' + wordId, write) : write();
}

function scoreAnswer(question, written) {
  // German nouns must retain their capitalization. Normalize equivalent Unicode spellings.
  return written.trim().normalize('NFC') === question.answer.normalize('NFC');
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
  const response = await fetch('./data/exercises.json');
  if (!response.ok) throw new Error('Exercise data unavailable');
  return response.json();
}
