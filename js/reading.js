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
  const refs = course.readingRefs(step.level, step.step);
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
function alignReading(expected, heard) {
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
  while (i && j) {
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
  return { matches, end, count: matches.filter(Boolean).length };
}

(async () => {
  const byId = id => document.getElementById(id);
  let step, exercises, repeat;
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
    repeat = !due.words.size && step.level === 'A1' && due.readings.includes(step.index);
    if (due.count && !repeat) return location.replace(due.url);
    if (step.level === 'A1') {
      if (!topics.done(step.step - 1)) return location.replace('./test.html?level=A1&step=' + (step.step - 1));
      byId('back-route').href = './index.html?topic=' + (topics.lessons[step.index].group + 1);
    }
    lesson = await readingLesson(step);
  } catch {
    state.textContent = 'Не вдалося завантажити заняття. Оновіть сторінку.';
    return;
  }
  byId('reader-level').textContent = (repeat ? 'Повторення · ' : 'Рівень ') + step.level;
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
  // Use one span per speech token, keeping punctuation outside (e.g. E-Mail).
  const tokens = [];
  const expected = [];
  for (const { de, target } of lesson.parts) {
    if (tokens.length && step.level !== 'A1') passage.append(' ');
    for (const piece of de.normalize('NFC').split(/([\p{L}\p{M}\p{N}]+)/u)) {
      if (!piece) continue;
      const [word] = speechWords(piece);
      if (!word) {
        passage.append(piece);
        continue;
      }
      const token = document.createElement('span');
      token.textContent = piece;
      if (target) token.dataset.target = '';
      passage.append(token);
      tokens.push(token);
      expected.push(word);
    }
  }
  const hideTargets = byId('hide-targets');
  byId('recall-tools').hidden = !lesson.personal;
  let recall = false;
  let rounds = 0;
  hideTargets.onclick = () => {
    recall = !recall;
    passage.classList.toggle('recall', recall);
    hideTargets.setAttribute('aria-pressed', String(recall));
    hideTargets.textContent = recall ? 'Показати слова з тесту' : 'Приховати слова з тесту';
    if (completed) resetReading();
  };
  meter.max = expected.length;
  let recognition = null;
  let committed = [];
  let completed = false;
  let stopping = false;

  function paint(words) {
    const alignment = alignReading(expected, words);
    for (const [index, token] of tokens.entries()) {
      let style = '';
      if (alignment.matches[index]) style = 'heard';
      else if (index < alignment.end) style = 'missed';
      else if (index === alignment.end) style = 'upcoming';
      token.className = style;
    }
    meter.value = alignment.count;
    byId('read-count').textContent = alignment.count + ' / ' + expected.length;
    return alignment;
  }

  if (repeat) hideTargets.click();
  paint([]);
  const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Recognition || !window.isSecureContext) {
    mic.hidden = true;
    state.textContent = 'Перевірка голосу тут недоступна.';
    help.textContent = 'Відкрийте сайт через HTTPS у браузері з підтримкою розпізнавання мовлення, наприклад Chrome. Можна прочитати текст самостійно або повернутися до тестів.';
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
    const result = paint(committed);
    const atEnd = result.end === expected.length;
    restart.hidden = !committed.length;
    if (atEnd && result.count / expected.length >= 0.8) {
      completed = true;
      rounds++;
      byId('rounds').textContent = 'Успішних читань — ' + rounds;
      state.textContent = 'Заняття завершено!';
      help.textContent = result.count === expected.length
        ? 'Усі слова збіглися з текстом.'
        : 'Червоним підкреслено слова, які варто повторити.';
      if (lesson.personal) {
        help.textContent += rounds === 1 && !recall && !repeat
          ? ' Спробуйте ще раз із прихованими словами. Згадайте їх і вимовте вголос.'
          : repeat ? ' Повторення зараховано.' : ' Завтра поверніться до цього читання й спробуйте згадати слова без підказок.';
      }
      mic.hidden = true;
      course.finish(step, true, () => {
        const due = topics.pending(exercises);
        const link = byId('finished').querySelector('a');
        link.href = due.count ? due.url : byId('back-route').href;
        link.textContent = due.count ? 'Продовжити повторення' : 'До маршруту';
        byId('finished').hidden = false;
      }, repeat);
    } else if (atEnd) {
      state.textContent = 'Спробуйте прочитати текст ще раз.';
      help.textContent = 'Підкреслені слова не збіглися. Для завершення потрібно щонайменше 80% збігів.';
      mic.hidden = true;
    } else {
      state.textContent = message || (committed.length ? 'Пауза. Продовжуйте з виділеного слова.' : 'Увімкніть мікрофон і почніть читати.');
      button(committed.length ? 'Продовжити читання' : 'Увімкнути мікрофон');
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
    let session;
    const previous = committed;
    try {
      session = new Recognition();
      recognition = session;
      session.lang = 'de-DE';
      session.interimResults = true;
      session.continuous = true;
      session.onstart = () => {
        if (recognition !== session || stopping) return;
        state.textContent = 'Слухаю…';
        button('Зупинити', true);
        passage.querySelector('.upcoming')?.scrollIntoView?.({ block: 'nearest' });
      };
      session.onresult = event => {
        if (recognition !== session) return;
        // Interim results can be rewritten or removed. Rebuild them from this session.
        const final = [];
        const partial = [];
        for (const result of Array.from(event.results)) {
          const words = speechWords(result[0].transcript);
          if (result.isFinal) final.push(...words);
          else partial.push(...words);
        }
        committed = previous.concat(final);
        const live = paint(committed.concat(partial));
        if (live.end < expected.length) tokens[live.end].scrollIntoView?.({ block: 'nearest' });
        if (live.end === expected.length && !partial.length && live.matches.at(-1)) stop();
      };
      session.onerror = event => {
        if (recognition !== session) return;
        endSession(errors[event.error] || 'Перевірка перервалася. Спробуйте ще раз.');
      };
      session.onend = () => {
        if (recognition === session) endSession();
      };
      restart.hidden = true;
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
    endSession('Прослуховування зупинено.');
    session.abort();
  }
  const instruction = help.textContent;
  function resetReading() {
    committed = [];
    completed = false;
    mic.hidden = false;
    help.textContent = instruction;
    endSession();
  }
  restart.onclick = () => {
    resetReading();
    start();
  };
  mic.onclick = () => {
    if (completed) return;
    if (recognition) stop();
    else start();
  };
  window.addEventListener('pagehide', cancel);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) cancel();
  });
  endSession();
})();
