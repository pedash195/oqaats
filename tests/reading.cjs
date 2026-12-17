'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const reader = fs.readFileSync('js/reading.js', 'utf8');
const progress = fs.readFileSync('js/progress.js', 'utf8');
const sample = require('../data/a1.json').themes[0].lessons[1];
const parts = sample.lines.map(line => line[0]).join(' ').split(/\[([^\]]+)\]/)
  .map((de, index) => ({ de, target: !!(index % 2) }));
const text = parts.map(part => part.de).join('');
const words = text.split(' ');

async function lesson(recall, storage = new Map(), user = 'student', voiceOnly = false) {
  const elements = {};
  const utterances = [];
  let session, saves = 0;
  class Element {
    dataset = {};
    children = [];
    classList = { add() {}, remove() {}, toggle() {} };
    append(child) { this.children.push(child); }
    replaceChildren(...children) { this.children = children; }
    querySelector() { return this.child ??= new Element(); }
    scrollIntoView() {}
    scrollTop = 0;
    scrollTo({top}) { this.scrollTop = Math.max(0, top); }
    getBoundingClientRect() { return {top: this.top ?? 0, height: 22}; }
  }
  const el = key => elements[key] ??= new Element();
  el('finished').hidden = true;
  el('passage').clientHeight = 250;
  class SpeechRecognition {
    start() { session = this; this.onstart(); }
    stop() { this.onend(); }
    results = [];
    say(transcript, isFinal = true) {
      const current = Object.assign([{ transcript }], { isFinal });
      this.onresult({ results: [...this.results, current] });
      if (isFinal) this.results.push(current);
    }
  }
  const localStorage = {
    getItem: key => storage.get(key),
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key)
  };
  if (!user) localStorage.setItem('oqaats:v1:targets', JSON.stringify({guided: 1, recall}));
  const context = vm.createContext({
    Option: class { constructor(text, value) { this.text = text; this.value = value; } },
    localStorage, accountUser: user && {id: user}, accountTargets: {guided: 1, recall},
    accountReady: Promise.resolve(), fetch: async () => ({ok:true, json:async () => ({})}),
    topics: {
      load() {}, pending: () => ({count: 0}), path: () => ({lessons: [{group: 0, de: text}]}),
      passage: () => ({parts, personal: true, sources: []})
    },
    course: {
      refresh() {}, currentStep: () => ({level: 'A1', index: 0}), prerequisite() {},
      finish(step, saved) { saves++; saved(); }, url: () => 'recall'
    },
    document: {getElementById: el, createElement: () => new Element(), addEventListener() {}},
    window: {
      isSecureContext: true, addEventListener() {}, SpeechRecognition: voiceOnly ? null : SpeechRecognition,
      SpeechSynthesisUtterance: class { constructor(text) { this.text = text; } },
      speechSynthesis: {
        getVoices: () => [
          {lang:'en-US', name:'English (Premium)'},
          {lang:'de-DE', name:'Standard', localService:true},
          {lang:'de-DE', name:'Deutsch (Natural)'}
        ],
        speak(u) { utterances.push(u); u.onstart(); }, cancel() {}
      }
    }
  });
  vm.runInContext(progress, context);
  await vm.runInContext(reader, context);
  return {el, utterances, mic: () => session, saves: () => saves};
}

(async () => {
  const ranking = vm.runInNewContext(reader.slice(0, reader.indexOf('(async () => {')) + '\ngermanVoices');
  const mac = ['Eddy', 'Flo', 'Анна'].map(name => ({lang: 'de-DE', name}));
  assert.equal(ranking(mac)[0].name, 'Анна');
  assert.equal(ranking([...mac, {lang: 'de-DE', name: 'Katrin (Enhanced)'}])[0].name, 'Katrin (Enhanced)');
  const storage = new Map();
  const p = await lesson(undefined, storage);
  const {el, mic, utterances} = p;
  const tokens = el('passage').children.filter(piece => typeof piece !== 'string');
  assert.equal(tokens.length, 500);
  assert.equal(el('read-progress').max, 500);
  assert.equal(el('passage').children.map(c => c.textContent ?? c).join(''), Array(10).fill(text).join(' '));
  el('listen').onclick();
  assert.equal(el('mic').disabled, true);
  for (const phrase of utterances) {
    assert.equal(phrase.voice.lang, 'de-DE');
    assert.equal(phrase.voice.name, 'Deutsch (Natural)');
    assert.equal(phrase.rate, .96);
    phrase.onend();
  }
  assert(utterances.length < sample.lines.length);
  assert.equal(utterances.map(u => u.text).join(' '), text);
  assert.equal(el('mic').disabled, false);
  assert.equal(el('read-progress').value, 0);
  el('mic').onclick();
  assert.equal(el('listen').disabled, true);
  tokens[51].top = 470;
  mic().say(text + ' Am', false);
  assert.equal(el('read-progress').value, 51);
  assert(el('passage').scrollTop > 0);
  assert.equal(storage.size, 0);
  mic().say(words.slice(0, 20).join(' '));
  assert.equal(el('read-progress').value, 20);
  assert.equal(tokens[51].className, '');
  mic().say(words.slice(20).join(' ') + ' Am Morgen');
  assert.equal(el('read-progress').value, 52);
  assert.equal(p.saves(), 0);
  el('mic').onclick();
  assert.equal(el('listen').disabled, false);
  assert.equal((await lesson(10, storage, 'other')).el('read-progress').value, 0);

  const q = await lesson(3, storage);
  assert.equal(q.el('read-progress').value, 50);
  q.el('mic').onclick();
  const noisy = count => words.map((w, i) => i < count ? 'falsch' : w).join(' ');
  q.mic().say(noisy(26));
  assert.equal(q.el('restart').hidden, false);
  assert.match(q.el('mic-help').textContent, /50%/);
  assert.equal(q.saves(), 0);
  q.el('restart').onclick();
  assert.equal(q.el('read-progress').value, 50);
  q.mic().say(noisy(25));
  assert.equal(q.el('rounds').textContent, 'Читання 3 з 3');
  assert.equal((await lesson(3, storage)).el('read-progress').value, 100);
  const previous = q.mic();
  previous.onend();
  assert.notEqual(q.mic(), previous);
  q.mic().say(text);
  assert.equal(q.saves(), 1);
  assert.equal(q.el('finished').hidden, false);
  assert.equal(storage.size, 0);

  for (const count of [1, 10, 100]) {
    const guest = await lesson(count, new Map(), null);
    guest.el('mic').onclick();
    guest.mic().say(Array(count).fill(text).join(' '));
    assert.equal(guest.saves(), 1);
    assert.equal(guest.el('read-progress').value, 50 * count);
  }
  const demo = await lesson(10, new Map(), 'student', true);
  assert(demo.el('mic').hidden);
  demo.el('listen').onclick();
  demo.el('listen').onclick();
  demo.utterances[0].onend();
  assert.equal(demo.utterances.length, 1);
  const prefs = new Map();
  const custom = await lesson(1, prefs);
  custom.el('listen').onclick();
  custom.utterances[0].onerror();
  assert.equal(custom.utterances[1].voice.name, 'Standard');
  custom.el('voice-choice').value = 'Standard';
  custom.el('voice-rate').value = '0.8';
  custom.el('voice-rate').onchange();
  const reopened = await lesson(1, prefs);
  reopened.el('listen').onclick();
  assert.equal(reopened.utterances[0].voice.name, 'Standard');
  assert.equal(reopened.utterances[0].rate, .8);
  console.log('German voice, scroll, retry, pause, recovery, account isolation and 1–100 repeats passed');
})().catch(error => { console.error(error); process.exitCode = 1; });
