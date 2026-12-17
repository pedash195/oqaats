'use strict';

const topics = (() => {
  const key = 'a1_topics_v1';
  let catalog;
  let themes, lessons, glosses;
  const day = () => {
    const d = new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / dayMs;
  };

  async function load() {
    if (!catalog) catalog = fetch('./data/a1.json?v=1').then(async response => {
      if (!response.ok) throw new Error('Missing topics');
      ({ themes, glosses } = await response.json());
      lessons = themes.flatMap((theme, group) => theme.lessons.map(lesson => ({
        ...lesson, group,
        de: lesson.lines.map(line => line[0]).join(' '),
        uk: lesson.lines.map(line => line[1]).join(' ')
      })));
      return themes;
    });
    return catalog;
  }

  // Per lesson: practice day, reviewed word bits, reading completed, recall
  // completed, and (for randomized courses only) the exact quiz variants.
  // Old reading dates and -1 both represent a completed reading.
  function state() {
    const saved = course.read(key);
    if (saved?.version === 2) return saved;
    const data = { version: 2, A1: Array.isArray(saved) ? saved : [] };
    for (const level of levels.slice(1)) {
      data[level] = course.goals.map((goal, i) => {
        const refs = course.readingRefs(level, i * 2 + 2);
        if (!refs.length) return null;
        return [0, 0, Number(Boolean(course.read(course.stepKey(level, i * 2 + 2)))), 0, refs];
      });
    }
    return data;
  }

  function completed(level, index, data = state()) {
    const row = data[level][index];
    return !row ? 0 : row[3] ? 3 : row[2] ? 2 : 1;
  }

  function refs(level, index) {
    return state()[level][index]?.[4] || [];
  }

  async function update(change) {
    async function write() {
      await course.refresh();
      const data = JSON.parse(JSON.stringify(state()));
      change(data);
      await course.save(key, data);
    }
    if (navigator.locks) return navigator.locks.request(progressKey + key, write);
    return write();
  }

  function complete({level, index, phase}, variants) {
    return update(data => {
      const current = completed(level, index, data);
      if (current > phase) return;
      if (current !== phase) throw new Error('Prerequisite missing');
      if (phase === 0) {
        const size = level === 'A1' ? lessons[index].ids.length : variants.length;
        const row = [day(), (1 << size) - 1, 0, 0];
        if (level !== 'A1') row.push(variants);
        data[level][index] = row;
      } else {
        data[level][index][phase + 1] = 1;
      }
    });
  }

  function questions(index, exercises) {
    const lesson = lessons[index];
    const quiz = [];
    let position = 0;
    // Each bracketed phrase is one card, even when it contains several words.
    for (const [de, translation] of lesson.lines) {
      if (!de.includes('[')) continue;
      const tokens = de.replace(/^—\s*|[„“]/g, '').match(/\[[^\]]+\][^\s]*|\S+/g);
      const parts = tokens.map(token => {
        const match = token.match(/^\[([^\]]+)\](.*)$/);
        if (!match) {
          const word = token.toLowerCase().replace(/^[^\p{L}]+|[^\p{L}]+$/gu, '');
          return { de: token, uk: glosses[word] || '' };
        }
        const [, answer, after] = match;
        const wordId = lesson.ids[position++];
        const original = exercises.A1.find(q => q.wordId === wordId &&
          q.answer.toLowerCase() === answer.toLowerCase());
        if (!original) throw new Error('Missing word ' + wordId);
        return { de: answer + after, uk: original.words.find(w => !w.de).uk, original, after };
      });
      for (const part of parts) {
        if (!part.original) continue;
        const { wordId, answer, hints } = part.original;
        const words = parts.map(w => w === part ? { uk: w.uk, after: w.after } : { de: w.de, uk: w.uk });
        quiz.push({ wordId, answer, hints, words, translation });
      }
    }
    return quiz;
  }

  function passage(index) {
    const lesson = lessons[index];
    return {
      title: lesson.title, uk: lesson.uk, personal: true, sources: [],
      parts: lesson.de.split(/\[([^\]]+)\]/).map((de, i) => ({ de, target: i % 2 === 1 }))
    };
  }

  function forEachWord(data, visit) {
    for (const level of levels) {
      data[level].forEach((row, i) => {
        if (!row) return;
        const ids = level === 'A1' ? lessons[i].ids : row[4].map(ref => ref.split(':')[0]);
        ids.forEach((id, position) => visit(id, row, 1 << position));
      });
    }
  }

  function pending(exercises) {
    const words = collectDueReviews(exercises);
    const data = state();
    const today = day();
    const active = new Map();
    const learned = new Set();
    forEachWord(data, (id, row, bit) => {
      if (row[0] === today && (row[1] & bit)) return;
      if (readWord(id).stage === 'learned') learned.add(id);
      else active.set(id, []);
    });
    // On a day between scheduled reviews, practise up to five familiar words
    // without advancing their spaced-repetition intervals.
    if (!active.size && !words.size && data.reviewDay !== today && learned.size) {
      const pool = [...learned];
      for (let i = 0; i < Math.min(5, pool.length); i++) {
        active.set(pool[(today + i) % pool.length], []);
      }
    }
    if (active.size) {
      for (const list of Object.values(exercises)) {
        for (const q of list) active.get(q.wordId)?.push(q);
      }
      for (const [id, variants] of active) if (variants.length) words.set(id, variants);
    }
    const count = words.size;
    const url = count ? './test.html?review=1' : './index.html';
    const label = count ? 'Без підказок · Слів до повторення — ' + count
      : data.reviewDay === today ? 'На сьогодні все повторено!' : 'На сьогодні повторень немає.';
    return { words, count, url, label };
  }

  function reviewed(ids) {
    const today = day();
    return update(data => {
      data.reviewDay = today;
      forEachWord(data, (id, row, bit) => {
        if (!ids.has(id)) return;
        if (row[0] !== today) { row[0] = today; row[1] = 0; }
        row[1] |= bit;
      });
    });
  }

  function watchDay() {
    const opened = day();
    const check = () => { if (!document.hidden && opened !== day()) location.reload(); };
    document.addEventListener('visibilitychange', check);
    const midnight = new Date();
    midnight.setHours(24, 0, 0, 100);
    window.setTimeout(check, midnight - Date.now());
  }
  watchDay();
  return { load, questions, passage, completed, state, refs, complete, pending, reviewed,
    get lessons() { return lessons; }, get themes() { return themes; } };
})();
