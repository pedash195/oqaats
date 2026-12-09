'use strict';

const menu = document.querySelector('.menu-toggle');
const nav = document.querySelector('#site-nav');
menu.hidden = false;
menu.addEventListener('click', () => {
  const expanded = menu.getAttribute('aria-expanded') === 'true';
  menu.setAttribute('aria-expanded', String(!expanded));
});
document.addEventListener('keydown', (event) => {
  if (
    event.key === 'Escape' && menu.offsetWidth > 0 &&
    menu.getAttribute('aria-expanded') === 'true' &&
    (document.activeElement === menu || nav.contains(document.activeElement))
  ) {
    menu.setAttribute('aria-expanded', 'false');
    menu.focus();
  }
});

const login = document.querySelector('#login-form');
if (login) {
  login.addEventListener('submit', (event) => {
    event.preventDefault();
    document.querySelector('#login-feedback').textContent =
      'Вхід буде доступний після підключення авторизації.';
  });
}

const settings = document.querySelector('#progress-settings');
if (settings) {
  const guided = document.querySelector('#guided-target');
  const recall = document.querySelector('#recall-target');
  const feedback = document.querySelector('#settings-feedback');
  const targets = readTargets();
  guided.value = targets.guided;
  recall.value = targets.recall;
  settings.addEventListener('submit', event => {
    event.preventDefault();
    try {
      localStorage.setItem(progressKey + 'targets', JSON.stringify({
        guided: guided.valueAsNumber,
        recall: recall.valueAsNumber
      }));
      feedback.textContent = 'Налаштування збережено.';
    } catch {
      feedback.textContent = 'Браузер заблокував збереження налаштувань.';
    }
  });
}

const levelCards = document.querySelectorAll('[data-level]');
if (levelCards.length) {
  const catalog = fetchExercises();
  const refresh = () => updateLevelCards(catalog, levelCards);
  refresh();
  window.addEventListener('pageshow', refresh);
  window.addEventListener('storage', refresh);
}

async function updateLevelCards(catalog, cards) {
  try {
    const exercises = await catalog;
    for (const card of cards) {
      const words = [...new Set(exercises[card.dataset.level].map(question => question.wordId))];
      const learned = words.filter(word => readWord(word).stage === 'learned').length;
      const percent = words.length ? Math.round(learned / words.length * 100) : 0;
      const ring = card.querySelector('.ring');
      if (ring) {
        ring.style.setProperty('--progress', percent);
        card.querySelector('.level-progress strong').textContent = percent + '%';
      } else {
        const meter = card.querySelector('progress');
        meter.value = percent;
        meter.hidden = false;
        card.querySelector('small').textContent = `Вивчено ${learned} з ${words.length}`;
      }
    }
  } catch {
    for (const label of document.querySelectorAll('.lesson-list small')) {
      label.textContent = 'Не вдалося завантажити прогрес.';
    }
  }
}

const exercise = document.querySelector('#exercise');
if (exercise) loadExercise();

async function loadExercise() {
  const requestedLevel = new URLSearchParams(location.search).get('level');
  const level = levels.includes(requestedLevel) ? requestedLevel : 'A1';
  const loading = document.querySelector('#loading');
  const levelLink = document.querySelector('#test-level');

  levelLink.textContent = level;
  levelLink.setAttribute('aria-label', `Рівень ${level}. До всіх рівнів`);
  document.querySelector('#compact-level').textContent = level;
  document.title = `Тест ${level} · Німецька онлайн`;

  try {
    const exercises = await fetchExercises();
    startPractice(exercises[level], loading);
  } catch {
    loading.textContent = 'Не вдалося завантажити завдання. Оновіть сторінку.';
  }
}

function startPractice(questions, loading) {
  const sentence = document.querySelector('#sentence');
  const hintList = document.querySelector('#hints');
  const feedback = document.querySelector('#exercise-feedback');
  const checkButton = document.querySelector('#check-answer');
  const nextButton = document.querySelector('#next-question');
  const progress = document.querySelector('#test-progress');
  const sourceNote = document.querySelector('#exercise-source');
  const sourceLink = sourceNote.querySelector('a');
  const answer = document.createElement('input');
  let queue = [];
  let nextIndex = 0;
  let question;
  let stage;
  let submitted = false;

  answer.className = 'answer';
  answer.lang = 'de';
  answer.type = 'text';
  answer.required = true;
  answer.autocomplete = 'off';
  answer.autocapitalize = 'none';
  answer.spellcheck = false;
  answer.enterKeyHint = 'done';
  answer.placeholder = 'Впишіть відповідь німецькою';
  answer.setAttribute('aria-label', 'Пропущене слово або вираз німецькою');
  answer.setAttribute('aria-describedby', 'blank-gloss instructions');

  function showNext() {
    while (nextIndex < queue.length && readWord(queue[nextIndex].wordId).stage === 'learned') {
      nextIndex++;
    }
    if (nextIndex === queue.length) {
      const activeWords = new Set(questions.map(candidate => candidate.wordId));
      for (const wordId of activeWords) {
        if (readWord(wordId).stage === 'learned') activeWords.delete(wordId);
      }
      queue = shuffle(questions.filter(candidate => activeWords.has(candidate.wordId)));
      nextIndex = 0;
      // Avoid showing the same sentence twice at the boundary between rounds.
      if (queue.length > 1 && queue[0] === question) {
        [queue[0], queue[1]] = [queue[1], queue[0]];
      }
    }
    question = queue[nextIndex++];
    if (!question) {
      exercise.hidden = true;
      progress.hidden = true;
      loading.textContent = 'Усі слова цього рівня вивчено.';
      loading.hidden = false;
      loading.tabIndex = -1;
      loading.focus();
      return;
    }

    const current = readWord(question.wordId);
    stage = current.stage;
    updateStreak(stage, current.streak);
    const guided = stage === 'guided';
    document.querySelector('.guided-instructions').hidden = !guided;
    document.querySelector('.recall-instructions').hidden = guided;
    hintList.hidden = !guided;

    answer.value = '';
    delete answer.dataset.result;
    answer.removeAttribute('aria-invalid');
    answer.classList.toggle('phrase-answer', question.answer.includes(' '));
    answer.disabled = false;
    answer.readOnly = false;
    renderSentence(sentence, question.words, answer);
    sourceNote.hidden = !question.source;
    if (question.source) {
      sourceLink.textContent = question.source.author + ' · Tatoeba';
      sourceLink.href = 'https://tatoeba.org/sentences/show/' + question.source.sentenceId;
    }
    hintList.replaceChildren();
    if (guided) renderHints(hintList, question.hints);

    submitted = false;
    feedback.textContent = '';
    nextButton.hidden = true;
    checkButton.hidden = false;
    checkButton.disabled = false;
    exercise.hidden = false;
    progress.hidden = false;
    loading.hidden = true;
  }

  exercise.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitted) return;
    if (!answer.value.trim()) {
      answer.value = '';
      answer.reportValidity();
      return;
    }

    const correct = scoreAnswer(question, answer.value);
    submitted = true;
    checkButton.disabled = true;
    answer.readOnly = true;

    let result;
    try {
      result = await saveAttempt(question.wordId, stage, correct);
    } catch {
      feedback.textContent = 'Не вдалося зберегти прогрес. Перевірте доступ браузера до сховища й спробуйте ще раз.';
      submitted = false;
      checkButton.disabled = false;
      answer.readOnly = false;
      return;
    }

    answer.dataset.result = correct ? 'correct' : 'incorrect';
    answer.setAttribute('aria-invalid', String(!correct));
    if (!result) {
      feedback.textContent = 'Прогрес змінився в іншій вкладці. Перейдіть до наступного завдання.';
    } else if (!correct) {
      updateStreak(stage, 0);
      feedback.textContent = `Правильна відповідь — ${question.answer}. Серію на цьому етапі скинуто.`;
    } else if (result.stage !== stage) {
      updateStreak(stage, readTargets()[stage]);
      feedback.textContent = result.stage === 'learned'
        ? `Слово ${question.answer} вивчено!`
        : 'Перший етап завершено. Наступного разу це слово буде без варіантів.';
    } else {
      updateStreak(stage, result.streak);
      feedback.textContent = 'Правильно!';
    }

    answer.disabled = true;
    checkButton.hidden = true;
    nextButton.hidden = false;
    nextButton.focus();
  });

  sentence.tabIndex = -1;
  nextButton.addEventListener('click', () => {
    showNext();
    if (question) sentence.focus();
  });

  watchKeyboard(answer, sentence, hintList);
  showNext();
}

function updateStreak(stage, streak) {
  const target = readTargets()[stage];
  const meter = document.querySelector('#test-meter');
  document.querySelector('#word-stage').textContent =
    stage === 'guided' ? 'Етап слова 1/2 · З варіантами' : 'Етап слова 2/2 · Без варіантів';
  document.querySelector('#test-streak').textContent = `${Math.min(streak, target)} з ${target}`;
  meter.max = target;
  meter.value = streak;
}

function renderSentence(sentence, words, answer) {
  sentence.replaceChildren();
  for (const word of words) {
    const token = document.createElement('span');
    const line = document.createElement('span');
    const gloss = document.createElement('span');
    const german = document.createElement(word.emphasis ? 'strong' : 'span');

    token.className = 'word';
    line.className = 'word-line';
    gloss.className = 'gloss';
    gloss.textContent = word.uk;
    german.lang = 'de';

    if (word.de) {
      german.textContent = word.de;
      line.append(german);
    } else {
      const blank = document.createElement('span');
      blank.className = 'blank-marker';
      blank.setAttribute('aria-hidden', 'true');
      gloss.id = 'blank-gloss';
      german.textContent = word.after || '';
      line.append(blank, answer, german);
    }

    token.append(line, gloss);
    sentence.append(token);
  }

}

function renderHints(hintList, hints) {
  for (const hint of shuffle(hints)) {
    const item = document.createElement('li');
    item.textContent = hint;
    hintList.append(item);
  }
}

function watchKeyboard(answer, sentence, hints) {
  const viewport = window.visualViewport;
  const touchScreen = window.matchMedia('(any-pointer: coarse)');
  const visibleHeight = () => viewport?.height ?? window.innerHeight;
  const placeholder = answer.placeholder;
  let restingHeight = visibleHeight();
  let keyboardWasVisible = false;

  function updateLayout() {
    const height = visibleHeight();
    const focused = document.activeElement === answer;
    const reduced = restingHeight - height > 90;

    if (!focused) {
      if (!reduced || window.innerWidth > window.innerHeight) {
        restingHeight = height;
      }
      keyboardWasVisible = false;
    } else if (reduced) {
      keyboardWasVisible = true;
    }

    const compact = focused && (reduced || (touchScreen.matches && !keyboardWasVisible));
    document.body.classList.toggle('keyboard-open', compact);
    document.body.classList.toggle('keyboard-short', compact && height < 290);
    answer.placeholder = compact ? '' : placeholder;

    if (compact) {
      const viewportTop = viewport?.offsetTop ?? 0;
      const taskTop = sentence.getBoundingClientRect().top;
      const taskBottom = hints.hidden ? sentence.getBoundingClientRect().bottom : hints.getBoundingClientRect().bottom;

      // Keep the entire prompt and hints visible whenever they fit in the viewport.
      if (taskBottom - taskTop <= height && (taskTop < viewportTop || taskBottom > viewportTop + height)) {
        sentence.scrollIntoView({ block: 'start' });
      }
    }
  }

  answer.addEventListener('focus', updateLayout);
  answer.addEventListener('blur', () => requestAnimationFrame(updateLayout));
  window.addEventListener('resize', updateLayout);
  viewport?.addEventListener('resize', updateLayout);
}
