'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function check() {
  const elements = {};
  let focused;
  class Element {
    dataset = {};
    handlers = {};
    children = [];
    attributes = {};
    classList = { add() {} };
    addEventListener(name, fn) { this.handlers[name] = fn; }
    setAttribute(name, val) { this.attributes[name] = val; }
    removeAttribute(name) { delete this.attributes[name]; }
    querySelector() { return new Element(); }
    after() {}
    append(...items) { this.children.push(...items); }
    replaceChildren(...items) { this.children = items; }
    focus() { focused = this; }
    select() { this.selection = this.value; }
  }
  const el = key => elements[key] ??= new Element();
  const questions = ['Bahnhof', 'Guten Morgen', 'Straße'].map(answer => ({
    wordId: answer, answer, words: [{uk: answer}], hints: []
  }));
  const store = new Map();
  const key = id => 'oqaats:v1:word:' + id;
  store.set(key('Bahnhof'), JSON.stringify({stage:'learned', reviewStep: 2}));
  store.set(key('Straße'), JSON.stringify({stage:'recall', streak: 3}));
  let completed;
  const ctx = vm.createContext({
    accountUser: null, navigator: {},
    localStorage: {getItem: k => store.get(k), setItem: (k,v) => store.set(k,v)},
    document: {
      querySelector: id => ['#login-form', '#google-login', '#progress-settings'].includes(id) ? null : el(id),
      querySelectorAll: () => [], addEventListener() {}, createElement: () => new Element()
    },
    location: {search:'?review=1'}, URLSearchParams, accountReady: Promise.resolve(),
    fetch: async () => ({ok:true, json:async () => ({})}),
    topics: {
      load() {}, pending: () => completed ? {count:0} : {
        count: questions.length, words: new Map(questions.map(q => [q.wordId, [q]]))
      },
      reviewed: ids => { completed = Array.from(ids); }
    },
    course: {currentStep: () => null, refresh() {}, persist(fn, done) { fn(); done(); }}
  });
  for (const name of ['progress', 'site']) {
    if (name === 'site') vm.runInContext('shuffle = items => items', ctx);
    vm.runInContext(fs.readFileSync(require.resolve('../js/' + name + '.js'), 'utf8'), ctx);
  }
  await new Promise(resolve => setImmediate(resolve));
  const field = el('#answer');
  const meter = el('#test-meter');
  const form = el('#exercise');
  const read = id => JSON.parse(store.get(key(id)));
  const submit = () => form.handlers.submit({preventDefault() {}});
  form.requestSubmit = () => { form.saving = submit(); };
  async function type(value, enter = false) {
    field.value = value;
    field.handlers.input();
    assert.equal(field.attributes['aria-invalid'], undefined);
    if (!enter) return submit();
    field.handlers.keydown({key:'Enter', preventDefault() {}});
    return form.saving;
  }
  const first = el('#sentence').children[0];
  for (const value of ['Auto', 'Bahnhef', 'Auto']) {
    await type(value, true);
    assert.equal(field.selection, value);
    assert.equal(field.attributes['aria-invalid'], 'true');
    assert.equal(focused, field);
    assert.equal(field.readOnly, false);
    assert.equal(field.disabled, false);
    assert.equal(el('#next-question').hidden, true);
    assert.equal(el('#check-answer').disabled, false);
    assert.equal(el('#sentence').children[0], first);
    assert.match(el('#exercise-feedback').textContent, /Bahnhof/);
    assert.equal(meter.value, 0);
    assert.equal(read('Bahnhof').reviewDueAt, undefined);
    assert.equal(completed, undefined);
  }
  await type('bahnhof');
  assert.equal(meter.value, 1);
  assert.equal(read('Bahnhof').reviewStep, 0);
  assert(Math.abs(Date.parse(read('Bahnhof').reviewDueAt) - Date.now() - 86400000) < 5000);
  await type('guten morgen', true);
  assert.equal(meter.value, 2);
  assert.equal(read('Guten Morgen').streak, 1);
  await type('Stra');
  assert.equal(meter.value, 2);
  assert.equal(form.hidden, false);
  assert.equal(completed, undefined);
  await type('straße', true);
  assert.equal(form.hidden, true);
  assert.equal(read('Straße').streak, 0);
  assert.deepEqual(completed, questions.map(q => q.wordId));
  assert.match(el('#loading').textContent, /1 з 3/);
  console.log('Review retries, correction, daily completion and first-attempt scheduling passed');
}
check().catch(error => { console.error(error); process.exitCode = 1; });
