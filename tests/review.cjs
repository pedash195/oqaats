'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

async function start(route = null) {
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
    after(node) { this.following = node; }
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
  const checkpoints = [];
  const ctx = vm.createContext({
    accountUser: null, navigator: {}, window: {setTimeout() {}},
    localStorage: {getItem: k => store.get(k), setItem: (k,v) => store.set(k,v),removeItem:k=>store.delete(k)},
    document: {
      querySelector: id => ['#login-form', '#google-login', '#progress-settings'].includes(id) ? null : el(id),
      querySelectorAll: () => [], addEventListener() {}, createElement: () => new Element()
    },
    location: {search:route ? '?level=A1&step=1' : '?review=1'}, URLSearchParams, accountReady: Promise.resolve(),
    fetch: async () => ({ok:true, json:async () => ({})}),
    topics: {
      load() {}, pending: () => completed ? {count:0} : {
        count: questions.length, words: new Map(questions.map(q => [q.wordId, [q]]))
      },
      reviewed: ids => { checkpoints.push(Array.from(ids)); }
    },
    course: {currentStep: () => null, refresh() {}, persist(fn, done) { fn(); completed = checkpoints.at(-1); done(); }}
  });
  if (route) {
    ctx.fetch = async path => ({ok:true, json:async () => require('../' + path.split('?')[0])});
    ctx.course = {
      goals: [5,7,10], read() {}, readingRefs: () => [], refresh() {},
      currentStep: () => route, prerequisite() {}, url: () => 'reading.html',
      finish(step, done) { completed = step; done(); }
    };
    delete ctx.topics;
    store.clear();
  }
  for (const name of route ? ['progress', 'topics', 'site'] : ['progress', 'site']) {
    if (name === 'site') vm.runInContext('shuffle = items => items.slice()', ctx);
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
  return {el, field, form, type, meter, read, questions, ctx, focused: () => focused, checkpoints, completion: () => completed};
}

async function check() {
  const {el, field, form, type, meter, read, questions, focused, completion, checkpoints} = await start();
  assert.equal(el('#hints-block').hidden, true);
  const first = el('#sentence-translation').textContent;
  const portrait = el('#dialogue-speaker').attributes.href;
  for (const value of ['Auto', 'Bahnhef', 'Auto']) {
    await type(value, true);
    assert.equal(field.selection, value);
    assert.equal(field.attributes['aria-invalid'], 'true');
    assert.equal(focused(), field);
    assert.equal(field.readOnly, false);
    assert.equal(field.disabled, false);
    assert.equal(el('#next-question').hidden, true);
    assert.equal(el('#check-answer').disabled, false);
    assert.equal(el('#sentence-translation').textContent, first);
    assert.equal(el('#dialogue-speaker').attributes.href, portrait);
    assert.match(el('#exercise-feedback').textContent, /Bahnhof/);
    assert.equal(meter.value, 0);
    assert.equal(read('Bahnhof').reviewDueAt, undefined);
    assert.equal(completion(), undefined);
  }
  await type('bahnhof');
  assert.notEqual(el('#dialogue-speaker').attributes.href, portrait);
  assert.equal(meter.value, 1);
  assert.equal(read('Bahnhof').reviewStep, 0);
  assert(Math.abs(Date.parse(read('Bahnhof').reviewDueAt) - Date.now() - 86400000) < 5000);
  await type('guten morgen', true);
  assert.equal(meter.value, 2);
  assert.equal(read('Guten Morgen').streak, 1);
  assert.deepEqual(checkpoints, [['Bahnhof'],['Guten Morgen']]);
  await type('Stra');
  assert.equal(meter.value, 2);
  assert.equal(form.hidden, false);
  assert.equal(completion(), undefined);
  await type('straße', true);
  assert.equal(form.hidden, true);
  assert.equal(read('Straße').streak, 0);
  assert.deepEqual(completion(), questions.map(q => q.wordId));
  assert.match(el('#loading').textContent, /1 з 3/);
  console.log('Review retries, correction, daily completion and first-attempt scheduling passed');
}

async function dialogue() {
  const route = {level:'A1', index:0, phase:0};
  const {el, field, form, type, meter, focused, completion, ctx} = await start(route);
  const portraits = new Set();
  const places = new Set();
  const art = fs.readFileSync(require.resolve('../assets/dialogue-scenes.svg'), 'utf8');
  function recordArt() {
    for (const [id, seen] of [['#dialogue-speaker', portraits], ['#dialogue-place', places]]) {
      const [file, name] = el(id).attributes.href.split('#');
      assert.equal(file, './assets/dialogue-scenes.svg');
      assert.ok(art.includes('id="' + name + '"'), name);
      seen.add(name);
    }
  }
  recordArt();
  const toggle = el('#toggle-hints');
  const hints = el('#hints');
  const segments = el('#test-segments').children;
  assert.equal(el('#exercise-title').textContent, 'На першому занятті');
  assert.equal(segments.length, 5);
  assert.equal(segments[0].className, 'current');
  assert.equal(hints.children.length, 4);
  assert.equal(el('#sentence').hidden, false);
  toggle.handlers.click();
  assert.equal(hints.hidden, true);
  assert.equal(toggle.attributes['aria-expanded'], 'false');
  await type('hallo', true);
  recordArt();
  assert.equal(hints.hidden, true);
  assert.equal(segments[0].className, 'done');
  toggle.handlers.click();
  assert.equal(hints.hidden, false);
  await type('ich heiße');
  recordArt();
  assert.equal(el('#sentence-translation').textContent, 'Звідки ти родом?');
  assert.equal(el('#sentence').hidden, true);
  assert.equal(el('#sentence').children.length, 0);
  assert.equal(el('#test-streak').textContent, '3 з 5');
  assert.equal(focused(), field);
  await type('woher kommst du?', true);
  recordArt();
  assert.equal(el('#sentence').hidden, false);
  assert.equal(el('#sentence-translation').textContent, 'Я з України.');
  await type('Ich kamme aus');
  assert.equal(field.following.children[1].textContent, 'a');
  assert.equal(meter.value, 4);
  el('#next-question').handlers.click();
  recordArt();
  assert.equal(portraits.size, 5);
  assert.equal(places.size, 5);
  await type('falsch');
  el('#next-question').handlers.click();
  assert.equal(meter.value, 4);
  assert.equal(el('#sentence-translation').textContent, 'Як у тебе справи?');
  await type('wie geht es dir');
  assert.equal(form.hidden, true);
  assert.equal(completion(), route);
  assert.equal(el('#next-reading').hidden, false);
  const recall = await start({...route, phase:2});
  assert.equal(recall.el('#hints-block').hidden, true);
  assert.equal(recall.el('#hints').children.length, 0);
  const draw = vm.runInContext("shuffle = xs => xs.slice().reverse(); illustrationDeck(['a','b','c'])", ctx);
  const round = () => Array.from({length:3}, () => draw());
  const one = round();
  vm.runInContext("shuffle = xs => xs.slice()", ctx);
  const two = round();
  assert.notEqual(one[2], two[0]);
  assert.equal(new Set(two).size, 3);
  console.log('Dialogue prompts, hint visibility, Enter, typo, retry and lesson completion passed');
}
check().then(dialogue).catch(error => { console.error(error); process.exitCode = 1; });
