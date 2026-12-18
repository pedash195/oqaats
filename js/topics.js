'use strict';

const topics = (() => {
  const key = 'a1_topics_v1';
  let catalog;
  const paths = {};
  let glosses;
  const day = () => {
    const d = new Date();
    return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / dayMs;
  };

  // Each line supplies one gap, its Ukrainian gloss, and a complete translation.
  function buildDriving(themes) {
    const exercises = [];
    const lessons = themes.flatMap((theme, group) => theme.lessons.map(lesson => {
      const cards = lesson.lines.map(([sentence, uk, translation], i) => {
        const [before, answer, after] = sentence.split(/\[([^\]]+)\]/);
        const suffix = after.match(/^[.,!?]+/)?.[0] || '';
        const tokens = text => text.trim().split(/\s+/).filter(Boolean).map(de => ({de, uk: ''}));
        const words = [...tokens(before), {uk, after: suffix}, ...tokens(after.slice(suffix.length))];
        const wordId = 'drive_' + lesson.id + '_' + i;
        return {wordId, answer, words, translation, sentence: before + answer + after};
      });
      for (const card of cards) {
        const others = cards.filter(item => item !== card).map(item => item.answer);
        card.hints = [card.answer, ...shuffle(others).slice(0, 3)];
      }
      exercises.push(...cards);
      lesson.ids = cards.map(card => card.wordId);
      return {
        ...lesson, group, cards, art: lesson.id,
        de: lesson.lines.map(line => line[0]).join(' '),
        uk: cards.map(card => card.translation).join(' ')
      };
    }));
    return { themes, lessons, exercises };
  }

  const reserved = level => level === 'drive' ? 0 : course.goals.length;

  async function load() {
    if (!catalog) catalog = Promise.all(['a1.json?v=1', 'routes.json?v=1', 'driving.json?v=1'].map(async file => {
      const response = await fetch('./data/' + file);
      if (!response.ok) throw new Error('Missing topics');
      return response.json();
    })).then(([a1, routes, driving]) => {
      paths.drive = buildDriving(driving);
      glosses = a1.glosses;
      paths.A1 = { themes: a1.themes, lessons: a1.themes.flatMap((theme, group) =>
        theme.lessons.map(lesson => ({
          ...lesson, group,
          de: lesson.lines.map(line => line[0]).join(' '),
          uk: lesson.lines.map(line => line[1]).join(' ')
        }))) };
      for (const level of levels.slice(1)) {
        const themes = routes[level];
        // Reserve the first three indices for previously generated individual lessons.
        const lessons = Array(course.goals.length).fill(null);
        themes.forEach((theme, group) => {
          for (const lesson of theme.lessons) {
            lessons.push({ ...lesson, group, ids: lesson.refs.map(ref => ref.split(':')[0]) });
          }
        });
        paths[level] = { themes, lessons };
      }
      return a1.themes;
    });
    return catalog;
  }

  function path(level, data = state()) {
    const base = paths[level];
    if (level === 'A1' || level === 'drive') return base;
    const lessons = base.lessons.slice();
    const themes = base.themes.slice();
    const previous = [];
    course.goals.forEach((_, index) => {
      const refs = data[level][index]?.[4];
      if (!refs?.length) return;
      lessons[index] = {
        group: themes.length, title: 'Заняття ' + (index + 1), refs,
        ids: refs.map(ref => ref.split(':')[0]), art: 76 + 3 * (levels.indexOf(level) - 1) + index
      };
      previous.push(lessons[index]);
    });
    if (previous.length) themes.push({ title: 'Попередні заняття', art: 58, lessons: previous });
    return { themes, lessons };
  }

  // Keep the original three random lessons and A1 rows intact. Extra routes use
  // one digit per lesson plus today's partial masks, keeping account metadata small.
  function state(source) {
    const saved = source ?? course.read(key);
    const shared = !source && typeof syncCourse !== 'undefined' && syncCourse.current;
    const finish = data => shared ? syncCourse.restoreRoute(data,shared.progress) : data;
    if (saved?.version === 2) {
      const data = { ...saved, A1: (saved.A1 || []).slice() };
      for (const level of courseIds.slice(1)) {
        const rows = data[level] = (saved[level] || []).slice();
        const track = saved.tracks?.[level];
        if (!track) continue;
        for (const [i, digit] of [...track.steps].entries()) {
          if (digit === '0') continue;
          const index = i + reserved(level);
          const phase = (+digit - 1) % 3 + 1;
          const all = (1 << paths[level].lessons[index].ids.length) - 1;
          rows[index] = [track.day, +digit > 3 ? all : track.partial[i] || 0,
            Number(phase >= 2), Number(phase === 3)];
        }
      }
      return finish(data);
    }
    const data = { version: 2, A1: Array.isArray(saved) ? saved.slice() : [] };
    for (const level of courseIds.slice(1)) {
      if (level === 'drive') {
        data.drive = [];
        continue;
      }
      data[level] = course.goals.map((goal, i) => {
        const refs = course.readingRefs(level, i * 2 + 2);
        if (!refs.length) return null;
        return [0, 0, Number(Boolean(course.read(course.stepKey(level, i * 2 + 2)))), 0, refs];
      });
    }
    return finish(data);
  }

  function pack(data) {
    const today = day();
    const tracks = {};
    for (const level of courseIds.slice(1)) {
      const rows = data[level];
      if (rows.length <= reserved(level)) continue;
      const partial = {};
      let steps = '';
      for (let i = reserved(level); i < rows.length; i++) {
        const row = rows[i];
        if (!row) { steps += '0'; continue; }
        const mask = row[0] === today ? row[1] : 0;
        const full = mask === (1 << paths[level].lessons[i].ids.length) - 1;
        if (mask && !full) partial[i - reserved(level)] = mask;
        steps += completed(level, i, data) + (full ? 3 : 0);
      }
      tracks[level] = { day: today, steps, partial };
      data[level] = rows.slice(0, reserved(level));
    }
    return { ...data, tracks };
  }

  function completed(level, index, data = state()) {
    const row = data[level][index];
    return !row ? 0 : row[3] ? 3 : row[2] ? 2 : 1;
  }

  async function update(change) {
    async function write() {
      await course.refresh();
      const data = JSON.parse(JSON.stringify(state()));
      change(data);
      await course.save(key, pack(data));
    }
    if (navigator.locks) return navigator.locks.request(progressKey + key, write);
    return write();
  }

  function complete({level, index, phase}) {
    return update(data => {
      const current = completed(level, index, data);
      if (current > phase) return;
      if (current !== phase) throw new Error('Prerequisite missing');
      if (phase === 0) {
        const size = paths[level].lessons[index].ids.length;
        const row = [day(), (1 << size) - 1, 0, 0];
        data[level][index] = row;
      } else {
        data[level][index][phase + 1] = 1;
      }
    });
  }

  function questions(index, exercises, level = 'A1') {
    const lesson = path(level).lessons[index];
    if (level === 'drive') return lesson.cards;
    if (level !== 'A1') {
      const byId = new Map(lesson.ids.map(id => [id, []]));
      for (const q of exercises[level]) byId.get(q.wordId)?.push(q);
      return lesson.refs.map(ref => {
        const [id, variant] = ref.split(':');
        const variants = byId.get(id);
        return variants[Number(variant)] || variants[0];
      });
    }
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

  function passage(index, level = 'A1') {
    const lesson = path(level).lessons[index];
    return {
      title: lesson.title, uk: lesson.uk, personal: true, sources: [],
      parts: lesson.de.split(/\[([^\]]+)\]/).map((de, i) => ({ de, target: i % 2 === 1 }))
    };
  }

  function forEachWord(data, visit) {
    for (const level of courseIds) {
      data[level].forEach((row, i) => {
        if (!row) return;
        const ids = paths[level].lessons[i]?.ids || row[4].map(ref => ref.split(':')[0]);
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
    if (typeof syncCourse !== 'undefined' && syncCourse.current) {
      for (const id of syncCourse.current.progress.unfinishedReview || []) active.set(id,[]);
    }
    if (typeof accountUser !== 'undefined' && !accountUser && typeof readSaved === 'function') {
      for (const id of readSaved('guest-review',[])) active.set(id,[]);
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
  return { load, path, questions, passage, completed, state, complete, pending, reviewed,
    get drivingExercises() { return paths.drive.exercises; },
    get lessons() { return paths.A1.lessons; }, get themes() { return paths.A1.themes; } };
})();
