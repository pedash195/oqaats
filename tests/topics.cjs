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
    fetch: async () => ({ ok: true, json: async () => catalog }),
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
  console.log(ids.length, 'A1 entries covered. Daily review checks passed.');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
