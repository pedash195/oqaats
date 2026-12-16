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

  // Compact per-lesson record: last practice day, reviewed word bits, first
  // reading day (0 = unread, -1 = the next-day reading is complete).
  function state() {
    const saved = course.read(key);
    return Array.isArray(saved) ? saved.slice(0, lessons.length) : [];
  }
  function done(step) {
    const row = state()[Math.floor((step - 1) / 2)];
    return Boolean(row && (step % 2 || row[2]));
  }

  async function update(change) {
    async function write() {
      await course.refresh();
      const rows = state().map(row => row?.slice() ?? null);
      change(rows);
      await course.save(key, rows);
    }
    if (navigator.locks) return navigator.locks.request(progressKey + key, write);
    return write();
  }

  function complete({index, step}, repeat = false) {
    return update(rows => {
      const row = rows[index];
      if (step % 2) {
        if (!row) rows[index] = [day(), (1 << lessons[index].ids.length) - 1, 0];
      } else {
        if (!row) throw new Error('Quiz missing');
        if (repeat && row[2] > 0 && row[2] < day()) row[2] = -1;
        else if (!row[2]) row[2] = day();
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

  function pending(exercises) {
    const words = collectDueReviews(exercises);
    const readings = [];
    const active = new Map();
    const today = day();
    const rows = state();
    lessons.forEach((lesson, index) => {
      const row = rows[index];
      if (!row) return;
      if (row[2] > 0 && row[2] < today) readings.push(index);
      lesson.ids.forEach((id, position) => {
        if (row[0] === today && (row[1] & (1 << position))) return;
        if (readWord(id).stage === 'learned') return;
        active.set(id, []);
      });
    });
    if (active.size) {
      for (const q of exercises.A1) active.get(q.wordId)?.push(q);
      for (const [id, variants] of active) words.set(id, variants);
    }
    const count = words.size + readings.length;
    const url = words.size ? './test.html?review=1' : readings.length
      ? './reading.html?level=A1&step=' + (2 * readings[0] + 2) + '&repeat=1' : './index.html';
    const label = count ? 'Слів — ' + words.size + ' · Текстів — ' + readings.length : 'На сьогодні повторень немає.';
    return { words, readings, count, url, label };
  }

  function reviewed(ids) {
    const today = day();
    return update(rows => {
      lessons.forEach((lesson, index) => {
        const row = rows[index];
        if (!row) return;
        lesson.ids.forEach((id, position) => {
          if (!ids.has(id)) return;
          if (row[0] !== today) { row[0] = today; row[1] = 0; }
          row[1] |= 1 << position;
        });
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
  return { load, questions, passage, done, complete, pending, reviewed,
    get lessons() { return lessons; }, get themes() { return themes; } };
})();
