'use strict';

const spokenNumbers = {
  ...'null eins zwei drei vier fünf sechs sieben acht neun zehn elf zwölf dreizehn vierzehn fünfzehn sechzehn siebzehn achtzehn neunzehn zwanzig einundzwanzig'.split(' '),
  24: 'vierundzwanzig', 30: 'dreißig', 40: 'vierzig', 50: 'fünfzig', 60: 'sechzig',
  70: 'siebzig', 80: 'achtzig', 90: 'neunzig', 100: 'hundert', 101: 'hunderteins',
  200: 'zweihundert', 500: 'fünfhundert', 1000: 'tausend', 1999: 'neunzehnhundertneunundneunzig',
  2002: 'zweitausendzwei', 2014: 'zweitausendvierzehn'
};

function speechWords(text) {
  const clean = text.normalize('NFC').toLowerCase()
    .replace(/\b(\d{1,2}):(\d{2})\b(?:\s*uhr)?/g, (_, hour, minute) =>
      Number(hour) + ' uhr' + (Number(minute) ? ' ' + Number(minute) : ''))
    .replace(/\b1(?=\s*uhr\b)/g, 'ein')
    .replace(/\d+/g, n => spokenNumbers[Number(n)] || n)
    .replaceAll('ß', 'ss');
  return clean.match(/[\p{L}\p{M}\p{N}]+/gu) || [];
}

async function readingLesson(step) {
  if (step.level === 'A1') return topics.passage(step.index);
  const refs = topics.refs(step.level, step.index);
  if (!refs.length) {
    const data = await course.load();
    const sample = data.readings[step.level][step.index];
    return { ...sample, parts: [{ de: sample.text }], sources: [] };
  }
  const [catalog, translations] = await Promise.all([fetchExercises(), fetchTranslations()]);
  const parts = [];
  const sources = [];
  const uk = [];
  for (const [index, ref] of refs.entries()) {
    const [id, variant] = ref.split(':');
    const variants = catalog[step.level].filter(item => item.wordId === id);
    const question = variants[Number(variant)] || variants[0];
    if (!question) throw new Error('Missing exercise');
    const sentence = question.words.map(word => ({
      de: word.de || question.answer + (word.after || ''),
      target: !word.de
    }));
    parts.push(...sentence);
    uk.push(translations[sentence.map(word => word.de).join(' ')]);
    if (question.source) sources.push({ ...question.source, number: index + 1 });
  }
  return { title: 'Слова з вашого тесту', personal: true, parts, sources, uk: uk.every(Boolean) ? uk.join(' ') : '' };
}

// Align speech with a prefix. A skipped or repeated word should not shift the rest of the text.
function alignReading(expected, heard, boundary = expected.length) {
  const rows = [Array.from({ length: expected.length + 1 }, (_, index) => index)];
  for (let i = 1; i <= heard.length; i++) {
    const row = [i];
    for (let j = 1; j <= expected.length; j++) {
      const cost = Number(heard[i - 1] !== expected[j - 1]);
      row.push(Math.min(rows[i - 1][j - 1] + cost, rows[i - 1][j] + 1, row[j - 1] + 1));
    }
    rows.push(row);
  }

  let i = heard.length;
  const last = rows[i];
  const end = last.lastIndexOf(Math.min(...last));
  const matches = Array(expected.length).fill(false);
  let j = end;
  let consumed = i;
  while (i && j) {
    if (j === boundary) consumed = i;
    const same = heard[i - 1] === expected[j - 1];
    if (same && rows[i][j] === rows[i - 1][j - 1]) {
      matches[j - 1] = true;
      i--;
      j--;
    } else if (rows[i][j] === rows[i - 1][j] + 1) {
      i--;
    } else if (rows[i][j] === rows[i][j - 1] + 1) {
      j--;
    } else {
      i--;
      j--;
    }
  }
  return { matches: matches.slice(0, boundary), end: Math.min(end, boundary), consumed };
}

// Look a few words into the next copy so a single recognition result can
// straddle a repeat. Limit the alignment matrix to one passage plus context.
function matchPass(text, words, hasNext) {
  const size = text.length;
  const expected = hasNext ? text.concat(text.slice(0, 5)) : text;
  let result = alignReading(expected, words.slice(0, expected.length), size);
  if (result.end < size && words.length > expected.length) {
    // Repeated or misheard words can make a spoken pass longer than the model.
    result = alignReading(expected, words.slice(0, size * 2), size);
  }
  result.count = result.matches.filter(Boolean).length;
  return result;
}

function buildPassage(passage, lesson, level, repeats) {
  const expected = [];
  const offsets = [];
  let text = '';
  const tokens = [];
  const pieces = [];
  for (const { de, target } of lesson.parts) {
    if (text && level !== 'A1') {
      pieces.push({ piece: ' ' });
      text += ' ';
    }
    for (const piece of de.normalize('NFC').split(/([\p{L}\p{M}\p{N}]+)/u)) {
      if (!piece) continue;
      const [word] = speechWords(piece);
      if (word) {
        offsets.push(text.length);
        expected.push(word);
      }
      pieces.push({ piece, word, target });
      text += piece;
    }
  }
  for (let copy = 0; copy < repeats; copy++) {
    if (copy) passage.append(' ');
    for (const { piece, word, target } of pieces) {
      if (!word) {
        passage.append(piece);
        continue;
      }
      const token = document.createElement('span');
      token.textContent = piece;
      if (target) token.dataset.target = '';
      passage.append(token);
      tokens.push(token);
    }
  }
  return { text, tokens, offsets, expected };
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

// Keep short sentences together so the voice can phrase a thought naturally.
// Split at speaker changes or before a chunk becomes too long for mobile TTS.
function voicePhrases(text) {
  const phrases = [];
  for (const match of text.matchAll(/\S.*?(?:[.!?]+[“”»"]*(?=\s|$)|$)/gu)) {
    const last = phrases.at(-1);
    const { 0: sentence, index } = match;
    if (last && !sentence.startsWith('—') && index + sentence.length - last.index <= 120) {
      last.text = text.slice(last.index, index + sentence.length);
    } else {
      phrases.push({ text: sentence, index });
    }
  }
  return phrases;
}

// Speak a single model reading, in short phrases for mobile speech engines.
// Playback never feeds the learner's transcript or changes the score.
function setupVoice({ text, offsets, tokens, mic, restart, passage, getOffset, follow }) {
  const synth = window.speechSynthesis;
  const listen = document.getElementById('listen');
  const status = document.getElementById('voice-state');
  if (!synth || !window.SpeechSynthesisUtterance) {
    listen.hidden = true;
    status.textContent = 'У цьому браузері озвучка недоступна.';
    return;
  }
  const phrases = voicePhrases(text);
  const choice = document.getElementById('voice-choice');
  const rate = document.getElementById('voice-rate');
  const key = 'voice:' + (accountUser?.id || 'guest');
  const saved = readSaved(key, {});
  let preferred = saved.voice;
  rate.value = ['0.8', '0.96', '1.1'].includes(saved.rate) ? saved.rate : '0.96';
  const id = v => v.voiceURI || v.name;
  function refreshVoices() {
    const voices = germanVoices(synth.getVoices());
    const auto = voices[0]?.name ? 'Автоматично · ' + voices[0].name : 'Автоматично';
    choice.replaceChildren(new Option(auto, ''), ...voices.map(v => new Option(v.name + ' · ' + v.lang, id(v))));
    choice.value = voices.some(v => id(v) === preferred) ? preferred : '';
  }
  function remember() {
    stop();
    preferred = choice.value;
    try {
      localStorage.setItem(progressKey + key, JSON.stringify({ voice: preferred, rate: rate.value }));
    } catch { /* Playback is available even if device storage is disabled. */ }
  }
  refreshVoices();
  synth.addEventListener?.('voiceschanged', refreshVoices);
  choice.onchange = rate.onchange = remember;
  document.getElementById('voice-settings').hidden = false;
  let active, marked;
  function stop(message = '') {
    if (!active) return;
    active = null;
    synth.cancel();
    marked?.classList.remove('spoken');
    passage.classList.toggle('playing', false);
    listen.querySelector('span').textContent = 'Послухати';
    document.getElementById('mic-state').hidden = false;
    mic.disabled = false;
    restart.disabled = false;
    status.textContent = message;
    follow(getOffset(), true);
  }
  listen.disabled = false;
  listen.onclick = () => {
    if (active) return stop();
    const voices = synth.getVoices();
    const german = germanVoices(voices);
    const voice = german.find(v => id(v) === preferred) || german[0];
    if (voices.length && !voice) {
      status.textContent = 'Додайте німецький голос у налаштуваннях пристрою й повторіть спробу.';
      return;
    }
    const base = Math.floor(getOffset() / offsets.length) * offsets.length;
    const failure = 'Не вдалося озвучити текст. Перевірте доступність німецького голосу на пристрої.';
    mic.disabled = true;
    restart.disabled = true;
    passage.classList.toggle('playing', true);
    listen.querySelector('span').textContent = 'Зупинити озвучку';
    document.getElementById('mic-state').hidden = true;
    status.textContent = 'Зразок вимови · одне прочитання';
    function play(index, speaker = voice) {
      const phrase = phrases[index];
      if (!phrase) return stop();
      const utterance = new window.SpeechSynthesisUtterance(phrase.text);
      active = utterance;
      utterance.lang = speaker?.lang || 'de-DE';
      if (speaker) utterance.voice = speaker;
      utterance.rate = Number(rate.value);
      function highlight(position) {
        if (active !== utterance) return;
        const word = offsets.findIndex(at => at >= phrase.index + position);
        if (word === -1) return;
        marked?.classList.remove('spoken');
        marked = tokens[base + word];
        marked.classList.add('spoken');
        follow(base + word, index === 0 && position === 0);
      }
      utterance.onstart = () => highlight(0);
      utterance.onboundary = event => {
        if (event.name !== 'sentence') highlight(event.charIndex);
      };
      utterance.onend = () => { if (active === utterance) play(index + 1, speaker); };
      utterance.onerror = () => {
        if (active !== utterance) return;
        const fallback = german.find(v => v.localService && v !== speaker);
        if (speaker === voice && fallback) {
          status.textContent = 'Обраний голос недоступний. Читає ' + fallback.name + '.';
          play(index, fallback);
        } else stop(failure);
      };
      try {
        synth.speak(utterance);
      } catch {
        stop(failure);
      }
    }
    play(0);
  };
  window.addEventListener('pagehide', () => stop());
  document.addEventListener('visibilitychange', () => { if (document.hidden) stop(); });
}

(async () => {
  const byId = id => document.getElementById(id);
  let step, exercises;
  const state = byId('mic-state');
  const mic = byId('mic');
  const restart = byId('restart');
  const help = byId('mic-help');
  const passage = byId('passage');
  const meter = byId('read-progress');
  let lesson;
  try {
    [exercises] = await Promise.all([fetchExercises(), topics.load(), accountReady, course.refresh()]);
    step = course.currentStep(true);
    if (!step) return location.replace('./index.html');
    const due = topics.pending(exercises);
    if (due.count) return location.replace(due.url);
    const prerequisite = course.prerequisite(step);
    if (prerequisite) return location.replace(prerequisite);
    if (step.level === 'A1') {
      byId('back-route').href = './index.html?topic=' + (topics.lessons[step.index].group + 1);
    }
    lesson = await readingLesson(step);
  } catch {
    state.textContent = 'Не вдалося завантажити заняття. Оновіть сторінку.';
    return;
  }
  byId('reader-level').textContent = step.level + ' · Крок 2 з 3';
  byId('reading-title').textContent = lesson.title;
  byId('translation').hidden = !lesson.uk;
  byId('translation').querySelector('p').textContent = lesson.uk;
  if (!lesson.personal) {
    byId('take-quiz').href = './test.html?level=' + step.level + '&step=' + (step.step - 1);
    byId('sample-info').hidden = false;
  }
  const credits = byId('credits');
  for (const { number, author, sentenceId } of lesson.sources) {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.textContent = 'Речення ' + number + ' · ' + author;
    link.href = 'https://tatoeba.org/sentences/show/' + encodeURIComponent(sentenceId);
    item.append(link);
    credits.querySelector('ul').append(item);
    credits.hidden = false;
  }
  const repeats = readTargets().recall;
  const model = buildPassage(passage, lesson, step.level, repeats);
  const { tokens, expected } = model;
  const size = expected.length;
  const requiredMatches = Math.ceil(size / 2);
  const total = tokens.length;
  const listen = byId('listen');
  const hideTargets = byId('hide-targets');
  byId('recall-tools').hidden = !lesson.personal;
  let recall = false;
  hideTargets.onclick = () => {
    recall = !recall;
    passage.classList.toggle('recall', recall);
    hideTargets.setAttribute('aria-pressed', String(recall));
    hideTargets.textContent = recall ? 'Показати слова з тесту' : 'Приховати слова з тесту';
  };
  meter.max = total;
  let recognition = null;
  let stopping = false;
  let failed = false;
  let pending = [];
  let cursor = 0;
  let passed = [];
  const finished = byId('finished');
  const instruction = help.textContent;
  const done = () => passed.length === repeats;
  const offset = () => passed.length * size;
  const checkpoint = 'reader:' + (accountUser?.id || 'guest') + ':' + step.level + ':' + step.index;
  // Only checkpoint accepted rounds. Never persist microphone input or transcripts.
  function saveCheckpoint() {
    try {
      if (done()) localStorage.removeItem(progressKey + checkpoint);
      else localStorage.setItem(progressKey + checkpoint, JSON.stringify({ text: model.text, passed }));
    } catch { /* Storage is optional during a session. */ }
  }

  function follow(index, center = false) {
    const token = tokens[index];
    if (!token || !passage.clientHeight) return;
    if (center) byId('reading-area').scrollIntoView?.({ block: 'nearest' });
    const box = passage.getBoundingClientRect();
    const word = token.getBoundingClientRect();
    const relative = word.top - box.top + word.height / 2;
    const height = passage.clientHeight;
    if (!center && relative >= height * .18 && relative <= height * .7) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    passage.scrollTo({ top: passage.scrollTop + relative - height * .36, behavior: reduce || center ? 'auto' : 'smooth' });
  }

  function color(start, matches, end) {
    for (let i = 0; i < size; i++) {
      const token = tokens[start + i];
      const style = matches[i] ? 'heard' : i < end ? 'missed' : i === end ? 'upcoming' : '';
      if (token.className !== style) token.className = style;
    }
  }

  const saved = readSaved(checkpoint, null);
  if (saved?.text === model.text && Array.isArray(saved.passed) && saved.passed.length < repeats &&
      saved.passed.every(bits => typeof bits === 'string' && bits.length === size &&
        /^[01]+$/.test(bits) && bits.replaceAll('0', '').length >= requiredMatches)) {
    passed = saved.passed;
    passed.forEach((bits, i) => color(i * size, [...bits].map(Number), size));
  }

  let previewEnd = 0;
  function paint(partial = []) {
    let position = offset();
    let painted = position;
    let preview = pending.concat(partial);
    while (position < total) {
      const result = matchPass(expected, preview, position + size < total);
      color(position, result.matches, result.end);
      painted = position + size;
      position += result.end;
      if (failed || result.end < size || result.count < requiredMatches || !result.consumed) break;
      preview = preview.slice(result.consumed);
    }
    // Clear later highlights when the recognizer revises a multi-pass preview.
    for (let i = painted; i < previewEnd; i++) tokens[i].className = '';
    previewEnd = painted;
    cursor = Math.min(position, painted - 1);
    meter.value = position;
    byId('read-count').textContent = meter.value + ' / ' + total + ' слів';
    const round = Math.floor(cursor / size) + 1;
    const label = done() ? 'Прочитано ' + repeats + ' з ' + repeats : 'Читання ' + round + ' з ' + repeats;
    if (byId('rounds').textContent !== label) byId('rounds').textContent = label;
    if (recognition) follow(cursor);
  }

  // Commit only immutable speech results. Interim hypotheses may change or vanish.
  function accept(words) {
    pending.push(...words);
    while (pending.length && !done() && !failed) {
      const result = matchPass(expected, pending, passed.length + 1 < repeats);
      if (result.end < size) {
        // If speech has drifted too far, let the learner restart this copy.
        failed = pending.length >= size * 2;
        break;
      }
      if (result.count < requiredMatches || !result.consumed) {
        failed = true;
        break;
      }
      color(offset(), result.matches, size);
      passed.push(result.matches.map(Number).join(''));
      pending.splice(0, result.consumed);
      if (!done()) saveCheckpoint();
    }
  }

  paint();
  setupVoice({ ...model, mic, restart, passage, getOffset: () => cursor, follow });
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition || !window.isSecureContext) {
    mic.hidden = true;
    state.textContent = 'Перевірка голосу тут недоступна.';
    help.textContent = 'Для перевірки голосу відкрийте сайт через HTTPS у браузері з підтримкою розпізнавання мовлення, наприклад Chrome.';
    return;
  }
  const errors = {
    'not-allowed': 'Дозвольте сайту доступ до мікрофона в налаштуваннях браузера та спробуйте ще раз.',
    'service-not-allowed': 'Браузер заборонив розпізнавання мовлення. Перевірте дозволи або змініть браузер.',
    'audio-capture': 'Мікрофон недоступний. Перевірте підключення й дозволи.',
    'no-speech': 'Не вдалося почути слова. Спробуйте ще раз.',
    'language-not-supported': 'Цей браузер не підтримує розпізнавання німецької.',
    network: 'Немає зв’язку зі службою розпізнавання. Перевірте підключення.'
  };

  function button(label, active = false) {
    mic.querySelector('span').textContent = label;
    mic.classList.toggle('listening', active);
    mic.disabled = false;
  }

  function endSession(message) {
    recognition = null;
    stopping = false;
    paint();
    listen.disabled = false;
    restart.hidden = done() || !pending.length;
    mic.hidden = failed || done();
    if (done()) {
      state.textContent = 'Читання завершено!';
      help.textContent = 'Далі впишіть слова з цього тексту без підказок.';
      course.finish(step, null, () => {
        saveCheckpoint();
        const due = topics.pending(exercises);
        const link = finished.querySelector('a');
        link.href = due.count ? due.url : course.url(step.level, step.index, 2);
        link.textContent = due.count ? 'Продовжити повторення' : 'Тест без підказок →';
        finished.hidden = false;
        finished.scrollIntoView?.({ block: 'nearest' });
      });
    } else if (failed) {
      state.textContent = 'Повтор ' + (passed.length + 1) + ' не зараховано. Спробуйте ще раз.';
      help.textContent = 'Потрібно щонайменше 50% збігів (' + requiredMatches + ' із ' + size + '). Попередні повтори збережено.';
    } else {
      const started = pending.length || passed.length;
      state.textContent = message || (started ? 'Пауза. Продовжуйте з виділеного слова.' : 'Послухайте зразок або почніть читати вголос.');
      button(started ? 'Продовжити читання' : 'Увімкнути мікрофон');
    }
  }

  function stop() {
    if (!recognition || stopping) return;
    stopping = true;
    mic.disabled = true;
    state.textContent = 'Завершую перевірку…';
    try {
      recognition.stop();
    } catch {
      endSession();
    }
  }

  function start() {
    let processed = 0;
    let heardSpeech = false;
    try {
      const session = new Recognition();
      recognition = session;
      session.lang = 'de-DE';
      session.interimResults = true;
      session.continuous = true;
      session.onstart = () => {
        if (recognition !== session || stopping) return;
        state.textContent = 'Слухаю…';
        button('Пауза', true);
        follow(cursor, true);
      };
      session.onresult = event => {
        if (recognition !== session || failed || done()) return;
        const partial = [];
        for (let i = processed; i < event.results.length; i++) {
          const result = event.results[i];
          const words = speechWords(result[0].transcript);
          if (result.isFinal) {
            processed = i + 1;
            heardSpeech ||= words.length > 0;
            accept(words);
            if (done() || failed) break;
          } else partial.push(...words);
        }
        paint(partial);
        if (done() || failed) stop();
      };
      session.onerror = event => {
        if (recognition !== session) return;
        endSession(errors[event.error] || 'Перевірка перервалася. Спробуйте ще раз.');
      };
      session.onend = () => {
        if (recognition !== session) return;
        // Mobile browsers may close recognition between phrases.
        if (!stopping && !failed && !done() && heardSpeech && !document.hidden) start();
        else endSession();
      };
      restart.hidden = true;
      listen.disabled = true;
      state.textContent = 'Очікую на мікрофон…';
      button('Скасувати', true);
      session.start();
    } catch {
      endSession('Не вдалося ввімкнути мікрофон. Перевірте доступ і повторіть спробу.');
    }
  }

  function cancel() {
    const session = recognition;
    if (!session) return;
    endSession('Читання призупинено.');
    session.abort();
  }
  restart.onclick = () => {
    pending = [];
    failed = false;
    mic.hidden = false;
    help.textContent = instruction;
    paint();
    start();
  };
  mic.onclick = () => {
    if (done()) return;
    if (recognition) stop();
    else start();
  };
  window.addEventListener('pagehide', cancel);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel();
  });
  endSession();
  if (passed.length) follow(cursor, true);
})();
