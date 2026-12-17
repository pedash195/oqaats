const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const exercises = require('../data/exercises.json');
const catalog = require('../data/a1.json');

async function check() {
  let records = [];
  const stored = new Map();
  const ctx = vm.createContext({
    accountUser: null, navigator: {}, document: { addEventListener() {} }, window: { setTimeout() {} },
    localStorage: { getItem(key) { return stored.get(key); } },
    fetch: async file => ({ ok: true, json: async () =>
      file.includes('driving.json') ? require('../data/driving.json') :
      file.includes('routes.json') ? require('../data/routes.json') : catalog }),
    course: {
      refresh: async () => {},
      read: () => records, goals: [5, 7, 10], readingRefs: () => [],
      save: async (key, rows) => { records = rows; }
    }
  });
  for (const file of ['progress', 'topics']) {
    vm.runInContext(fs.readFileSync(require.resolve('../js/' + file + '.js'), 'utf8'), ctx);
  }
  const topics = vm.runInContext('topics', ctx);
  await topics.load();
  const ids = [];
  for (const [i, lesson] of topics.lessons.entries()) {
    const quiz = topics.questions(i, exercises);
    const passage = topics.passage(i);
    const targets = passage.parts.filter(part => part.target);
    assert.equal(targets.length, lesson.ids.length);
    assert(lesson.ids.length < 31, 'Review bit mask overflow');
    assert.deepEqual(Array.from(quiz, q => q.wordId), lesson.ids);
    for (const [n, q] of quiz.entries()) {
      assert.equal(q.answer.toLowerCase(), targets[n].de.toLowerCase());
      assert(q.hints.includes(q.answer));
      assert(q.words.every(w => w.uk));
      assert.equal(q.words.filter(w => !w.de).length, 1);
      const line = q.words.map(w => w.de || q.answer + w.after).join(' ');
      assert(lesson.de.replace(/[„“\[\]]/g, '').toLowerCase().includes(line.toLowerCase()), line);
      assert(q.translation && passage.uk.includes(q.translation));
      ids.push(q.wordId);
    }
  }
  assert.equal(ids.length, new Set(ids).size);
  assert.deepEqual(new Set(ids), new Set(exercises.A1.map(q => q.wordId)));
  const due = () => topics.pending(exercises);
  const lesson = { level: 'A1', index: 0 };
  const first = topics.lessons[0].ids;
  const phase = () => topics.completed('A1', 0);
  assert.equal(phase(), 0);
  await assert.rejects(topics.complete({ ...lesson, phase: 2 }));
  await topics.complete({ ...lesson, phase: 0 });
  assert.equal(phase(), 1);
  await assert.rejects(topics.complete({ ...lesson, phase: 2 }));
  await topics.complete({ ...lesson, phase: 1 });
  assert.equal(phase(), 2);
  await topics.complete({ ...lesson, phase: 2 });
  await topics.complete({ ...lesson, phase: 0 });
  assert.equal(phase(), 3);
  assert.equal(due().count, 0);
  const today = records.A1[0][0];
  for (const reading of [today - 1, -1]) {
    records = [[today - 1, 31, reading]];
    assert.equal(phase(), 2);
    assert.equal(due().count, first.length);
    await topics.reviewed(new Set(first.slice(1)));
    assert.equal(due().url, './test.html?review=1');
    assert.equal(due().count, 1);
    await topics.reviewed(new Set([first[0]]));
    assert.equal(due().count, 0);
    assert.equal(phase(), 2);
    await topics.complete({ ...lesson, phase: 2 });
    assert.equal(phase(), 3);
  }
  records.A1[0][0]--;
  records.reviewDay--;
  assert.equal(due().count, first.length);
  for (const id of first) stored.set('oqaats:v1:word:' + id, JSON.stringify({
    stage: 'learned', reviewDueAt: new Date(Date.now() + 86400000).toISOString()
  }));
  assert.equal(due().count, Math.min(5, first.length));
  await topics.reviewed(new Set(first));
  assert.equal(due().count, 0);
  const svg = fs.readFileSync(require.resolve('../assets/journey.svg'), 'utf8');
  for (const [prefix, items] of [['theme', topics.themes], ['lesson', topics.lessons]]) {
    items.forEach((_, i) => assert(svg.includes('<view id="' + prefix + i + '"')));
  }
  const translations = require('../data/translations-uk.json');
  const scenes = new Set();
  for (const level of ['A2', 'B1', 'B2']) {
    const path = topics.path(level);
    const seen = new Set();
    assert.deepEqual(Array.from(path.lessons.slice(0, 3)), [null, null, null]);
    for (const theme of path.themes) {
      assert(theme.lessons.length > 0);
      assert(svg.includes('<view id="lesson' + theme.art + '"'));
    }
    for (const [index, item] of path.lessons.entries()) {
      if (!item) continue;
      assert(item.ids.length > 0 && item.ids.length < 31);
      const quiz = topics.questions(index, exercises, level);
      const targets = item.de && topics.passage(index, level).parts.filter(p => p.target);
      if (targets) assert.equal(targets.length, quiz.length);
      assert(item.label && quiz.some(q => q.answer === item.label));
      assert(svg.includes('<view id="scene' + item.art + '"'));
      const scene = item.art + ':' + item.label;
      assert(!scenes.has(scene), scene);
      scenes.add(scene);
      for (const [j, q] of quiz.entries()) {
        assert.equal(q.wordId, item.ids[j]);
        assert(!seen.has(q.wordId), q.wordId);
        seen.add(q.wordId);
        assert.equal(q.hints.length, 4);
        assert(q.hints.includes(q.answer), q.wordId);
        assert.equal(q.words.filter(w => !w.de).length, 1);
        if (targets) {
          assert.equal(targets[j].de.toLowerCase(), q.answer.toLowerCase());
          assert(item.uk);
        } else {
          const line = q.words.map(w => w.de || q.answer + (w.after || '')).join(' ');
          assert(translations[line], line);
        }
      }
    }
    assert.deepEqual(seen, new Set(exercises[level].map(q => q.wordId)));
    console.log(level, path.themes.length, 'themes,', path.lessons.length - 3, 'lessons,', seen.size, 'entries');
  }

  stored.clear();
  records = { version: 2, A1: [], A2: [[today, 1, 0, 0, ['freund:0']]], B1: [], B2: [] };
  assert.equal(topics.questions(0, exercises, 'A2')[0].wordId, 'freund');
  await topics.complete({level: 'A2', index: 0, phase: 1});
  for (const level of ['A2', 'B1', 'B2']) {
    const index = topics.path(level).lessons.length - 1;
    for (const phase of [0, 1, 2]) {
      await topics.complete({level, index, phase});
      assert.equal(topics.completed(level, index), phase + 1);
    }
    assert.equal(due().count, 0);
  }
  assert.equal(topics.completed('A2', 0), 2);
  assert.equal(topics.path('A2').lessons[0].refs[0], 'freund:0');
  records.tracks.B1.day--;
  const last = topics.path('B1').lessons.at(-1);
  assert.equal(due().count, last.ids.length);
  await topics.reviewed(new Set(last.ids.slice(1)));
  assert.equal(due().count, 1);
  await topics.reviewed(new Set([last.ids[0]]));
  assert.equal(due().count, 0);
  assert.equal(topics.completed('B1', topics.path('B1').lessons.length - 1), 3);
  // Driving has independent progress and no legacy slots. It shares the review gate.
  const driving = topics.path('drive');
  const allExercises = { ...exercises, drive: topics.drivingExercises };
  const drivingIds = new Set();
  assert.equal(driving.themes.length, 10);
  assert.equal(driving.lessons.length, 30);
  for (const [index, unit] of driving.lessons.entries()) {
    assert(svg.includes('<view id="drive' + unit.art + '"'));
    const cards = topics.questions(index, allExercises, 'drive');
    const text = topics.passage(index, 'drive');
    const targets = text.parts.filter(p => p.target);
    assert.equal(cards.length, 6);
    assert.equal(text.parts.map(p => p.de).join(''), cards.map(c => c.sentence).join(' '));
    assert.equal(text.uk, cards.map(c => c.translation).join(' '));
    for (const [i, card] of cards.entries()) {
      assert(!drivingIds.has(card.wordId));
      assert(!Object.values(exercises).some(list => list.some(q => q.wordId === card.wordId)));
      drivingIds.add(card.wordId);
      assert.equal(card.answer, targets[i].de);
      assert.equal(new Set(card.hints).size, 4);
      assert(card.hints.includes(card.answer));
      assert(card.words.find(w => !w.de).uk && card.translation);
      assert.equal(card.words.map(w => w.de || card.answer + w.after).join(' '), card.sentence);
    }
  }
  assert.equal(drivingIds.size, 180);
  for (const phase of [0, 1, 2]) await topics.complete({level: 'drive', index: 0, phase});
  assert.equal(topics.completed('drive', 0), 3);
  assert.equal(topics.completed('A2', 0), 2);
  assert.equal(topics.pending(allExercises).count, 0);
  records.tracks.drive.day--;
  assert.equal(topics.pending(allExercises).count, 6);
  await topics.reviewed(new Set(driving.lessons[0].ids));
  assert.equal(topics.pending(allExercises).count, 0);
  console.log('Driving lessons, translations and shared daily review passed');
  console.log(ids.length, 'A1 entries covered. Daily review checks passed.');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
