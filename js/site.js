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

const profileLabel = nav.querySelector('.profile-label');
if (profileLabel && typeof authReady !== 'undefined') {
  authReady.then(() => {
    const metadata = accountUser?.user_metadata;
    const name = [metadata?.full_name, metadata?.name, metadata?.given_name]
      .find(value => typeof value === 'string' && value.trim());
    if (name) profileLabel.textContent = name.trim();
  }, () => {
    // Keep the default label when the session cannot be restored.
  });
}

const googleLogin = document.querySelector('#google-login');
if (googleLogin && accountConfigured) {
  fetch(supabaseConfig.url+'/auth/v1/settings',{headers:{apikey:supabaseConfig.publishableKey}})
    .then(r=>r.ok ? r.json() : null)
    .then(settings=>{
      if (!settings?.external) return;
      document.querySelector('#apple-login').hidden = !settings.external.apple;
      googleLogin.hidden = !settings.external.google;
    }).catch(()=>{ /* Email and the configured Google login remain available. */ });
}
for (const provider of ['google','apple']) {
  if (!googleLogin) break;
  const social = document.querySelector('#'+provider+'-login');
  social.addEventListener('click', async () => {
    const feedback = document.querySelector('#google-feedback');
    social.disabled = true;
    feedback.textContent = 'Відкриваю вхід…';
    try {
      await authReady;
      if (document.getElementById('guest-transfer').checked)
        sessionStorage.setItem('oqaats:v1:social-transfer',String(Date.now()));
      else sessionStorage.removeItem('oqaats:v1:social-transfer');
      const { error } = await accountClient.auth.signInWithOAuth({
        provider,
        options: { redirectTo: new URL('./profile.html', location.href).href }
      });
      if (error) throw error;
    } catch {
      sessionStorage.removeItem('oqaats:v1:social-transfer');
      feedback.textContent = 'Не вдалося відкрити вхід. Спробуйте ще раз.';
      social.disabled = false;
    }
  });
}

const login = document.querySelector('#login-form');
if (login) {
  login.addEventListener('submit', async event => {
    event.preventDefault();
    const feedback = document.querySelector('#login-feedback');
    if (!accountConfigured) {
      feedback.textContent = 'Вхід стане доступним після налаштування сервера.';
      return;
    }
    const buttons = login.querySelectorAll('button[type="submit"]');
    for (const button of buttons) button.disabled = true;
    const register = event.submitter?.value === 'register';
    try {
      await authReady;
      const email = document.querySelector('#email').value.trim();
      const password = document.querySelector('#password').value;
      if (register && password.length < 6) {
        feedback.textContent = 'Для реєстрації пароль має містити щонайменше 6 символів.';
        return;
      }
      changingAccount = true;
      sessionStorage.removeItem('oqaats:v1:social-transfer');
      if (document.getElementById('guest-transfer').checked)
        localStorage.setItem('oqaats:v1:transfer',email.toLowerCase());
      else localStorage.removeItem('oqaats:v1:transfer');
      const { data, error } = register
        ? await accountClient.auth.signUp({ email, password, options: {
          emailRedirectTo: new URL('./profile.html', location.href).href
        }})
        : await accountClient.auth.signInWithPassword({ email, password });
      if (error) throw error;
      if (data.session) {
        location.assign('./profile.html');
      } else {
        feedback.textContent = 'Перевірте пошту та підтвердьте адресу за посиланням у листі.';
        document.querySelector('#password').value = '';
      }
    } catch (error) {
      if (changingAccount) localStorage.removeItem('oqaats:v1:transfer');
      feedback.textContent = error.code === 'invalid_credentials'
        ? 'Неправильна електронна пошта або пароль.'
        : error.code === 'email_not_confirmed'
          ? 'Підтвердьте електронну пошту за посиланням у листі.'
          : 'Не вдалося виконати запит. Спробуйте ще раз.';
    } finally {
      changingAccount = false;
      for (const button of buttons) button.disabled = false;
    }
  });
}

const settings = document.querySelector('#progress-settings');
if (settings) initializeProfile();

async function initializeProfile() {
  const guided = document.querySelector('#guided-target');
  const recall = document.querySelector('#recall-target');
  const save = settings.querySelector('button');
  const feedback = document.querySelector('#settings-feedback');
  const status = document.querySelector('#profile-status');
  const logout = document.querySelector('#profile-logout');
  const identity = document.querySelector('#profile-account');
  const loginLink = document.querySelector('#profile-login');
  save.disabled = true;
  try {
    await authReady;
    identity.textContent = accountUser ? 'Обліковий запис' : 'Гість';
    loginLink.hidden = Boolean(accountUser);
    if (accountUser) {
      document.querySelector('#profile-email').textContent = accountUser.email;
      logout.hidden = false;
    }
  } catch {
    identity.textContent = 'Не вдалося перевірити вхід';
    loginLink.hidden = false;
    status.textContent = 'Оновіть сторінку, щоб повторити перевірку сеансу.';
    return;
  }
  logout.addEventListener('click', async () => {
    logout.disabled = true;
    changingAccount = true;
    try {
      const { error } = await accountClient.auth.signOut({ scope: 'local' });
      if (error) throw error;
      location.reload();
    } catch {
      status.textContent = 'Не вдалося вийти. Спробуйте ще раз.';
    } finally {
      changingAccount = false;
      logout.disabled = false;
    }
  });
  try {
    await accountReady;
    if (accountUser && syncCourse.current) {
      const form = document.getElementById('cloud-profile');
      const prefs = syncCourse.current.preferences;
      form.hidden = false;
      const name = document.getElementById('cloud-name');
      name.value = prefs.displayName || '';
      const avatar = document.getElementById('cloud-avatar');
      for (const emoji of ['🦊','🐼','🐨','🦉','🐳','🌿','☀️','🚀']) avatar.add(new Option(emoji,emoji));
      avatar.value = prefs.avatar || '';
      form.onsubmit = async event=>{
        event.preventDefault();
        await syncCourse.commit(doc=>Object.assign(doc.preferences,{displayName:name.value.trim(),avatar:avatar.value}));
      };
      const transfer = document.getElementById('import-guest');
      transfer.hidden = !syncCourse.guest().entries.size;
      transfer.onclick = async ()=>{
        transfer.disabled = true;
        try { await syncCourse.migrate(); location.reload(); }
        catch { status.textContent='Дані гостя збережено. Спробуйте ще раз.'; transfer.disabled=false; }
      };
    }
    const targets = readTargets();
    guided.value = targets.guided;
    recall.value = targets.recall;
    save.disabled = false;
  } catch {
    status.textContent = 'Не вдалося завантажити прогрес облікового запису. Оновіть сторінку.';
  }
  settings.addEventListener('submit', async event => {
    event.preventDefault();
    if (save.disabled) return;
    save.disabled = true;
    try {
      await saveTargets({ guided: guided.valueAsNumber, recall: recall.valueAsNumber });
      feedback.textContent = 'Налаштування збережено.';
    } catch {
      feedback.textContent = 'Не вдалося зберегти налаштування. Спробуйте ще раз.';
    } finally {
      save.disabled = false;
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
  const reviewCount = document.querySelector('#review-count');
  const reviewStart = document.querySelector('#review-start');
  try {
    const [exercises] = await Promise.all([catalog, accountReady, topics.load(), course.refresh()]);
    const due = topics.pending(exercises);
    if (reviewCount) {
      reviewCount.textContent = due.label;
      reviewStart.hidden = !due.count;
      reviewStart.href = due.url;
    }
    for (const card of cards) {
      const continueLink = card.querySelector('a');
      continueLink.href = due.count ? due.url : './test.html?level=' + card.dataset.level;
      continueLink.textContent = due.count ? 'Спочатку повторення' : 'Тренувати ' + card.dataset.level;
      if (!due.count && card.dataset.level === 'drive') {
        continueLink.href = './index.html?level=drive';
        continueLink.textContent = 'До курсу';
      }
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
    if (reviewCount) {
      reviewCount.textContent = 'Не вдалося завантажити чергу повторень.';
      reviewStart.hidden = true;
    }
    for (const label of document.querySelectorAll('.lesson-list small')) {
      label.textContent = 'Не вдалося завантажити прогрес.';
    }
  }
}

const exercise = document.querySelector('#exercise');
if (exercise) loadExercise();

async function loadExercise() {
  const params = new URLSearchParams(location.search);
  const review = params.get('review') === '1';
  const requestedLevel = params.get('level');
  const level = courseIds.includes(requestedLevel) ? requestedLevel : 'A1';
  const loading = document.querySelector('#loading');
  const levelLink = document.querySelector('#test-level');

  levelLink.textContent = courseLabel(level);
  if (!review) levelLink.href = './index.html?level=' + level;
  levelLink.setAttribute('aria-label', `${courseLabel(level)}. До маршруту`);
  document.title = review ? 'Повторення · Німецька онлайн' : `Тест ${courseLabel(level)} · Німецька онлайн`;
  if (review) {
    levelLink.textContent = '‹';
    levelLink.setAttribute('aria-label', 'До всіх рівнів');
    document.querySelector('#exercise-title').textContent = 'Повторення слів';
  }

  try {
    const [exercises, translations] = await Promise.all([fetchExercises(), fetchTranslations(), accountReady, topics.load(), course.refresh()]);
    const due = topics.pending(exercises);
    if (due.count && (!review || !due.words.size)) {
      location.replace(due.url);
      return;
    }
    const route = course.currentStep(false);
    if (!review && params.has('step') && !route) return location.replace('./index.html');
    if (route) {
      const prerequisite = course.prerequisite(route);
      if (prerequisite) return location.replace(prerequisite);
    }
    let questions = exercises[level];
    if (review) {
      if (accountUser && syncCourse.current && due.words.size) {
        syncCourse.commit(doc=>{ doc.progress.unfinishedReview = [...due.words.keys()]; });
      } else if (!accountUser && typeof localStorage !== 'undefined' && due.words.size) {
        localStorage.setItem(progressKey+'guest-review',JSON.stringify([...due.words.keys()]));
      }
      questions = shuffle([...due.words.values()]).slice(0, reviewSessionSize)
        .map(variants => variants[Math.floor(Math.random() * variants.length)]);
    } else if (route) {
      questions = shuffle(topics.questions(route.index, exercises, level));
    }
    startPractice(questions, translations, loading, review, exercises);
  } catch {
    loading.textContent = 'Не вдалося завантажити завдання або прогрес. Оновіть сторінку.';
  }
}

async function fetchTranslations() {
  try {
    const response = await fetch('./data/translations-uk.json');
    if (response.ok) return await response.json();
  } catch {
    // The test can still display its interlinear glosses.
  }
  return {};
}

const activeWordLimit = 50;

function createPracticeQueue(questions) {
  const variants = new Map();
  for (const question of questions) {
    if (!variants.has(question.wordId)) variants.set(question.wordId, []);
    variants.get(question.wordId).push(question);
  }

  let activeWords = new Set();
  let pending = [];
  let previousWord;
  const previousQuestions = new Map();

  return function nextQuestion() {
    const currentWords = new Set();
    for (const wordId of variants.keys()) {
      if (readWord(wordId).stage !== 'learned') currentWords.add(wordId);
      if (currentWords.size === activeWordLimit) break;
    }

    pending = pending.filter(wordId => currentWords.has(wordId));
    if (!pending.length) {
      pending = shuffle([...currentWords]);
    } else {
      const newcomers = [...currentWords].filter(wordId => !activeWords.has(wordId));
      if (newcomers.length) pending = shuffle([...pending, ...newcomers]);
    }
    activeWords = currentWords;

    if (pending.length > 1 && pending[0] === previousWord) {
      [pending[0], pending[1]] = [pending[1], pending[0]];
    }
    const wordId = pending.shift();
    if (wordId === undefined) return undefined;

    const previous = previousQuestions.get(wordId);
    const sentences = variants.get(wordId);
    const choices = sentences.length > 1 ? sentences.filter(item => item !== previous) : sentences;
    const question = choices[Math.floor(Math.random() * choices.length)];
    previousWord = wordId;
    previousQuestions.set(wordId, question);
    return question;
  };
}

// Draw every illustration once per round, including across a reshuffle.
function illustrationDeck(ids) {
  let queue = [];
  let previous;
  return () => {
    if (!queue.length) {
      queue = shuffle(ids);
      if (queue[0] === previous && queue.length > 1) {
        [queue[0], queue[1]] = [queue[1], queue[0]];
      }
    }
    previous = queue.shift();
    return previous;
  };
}

function dialoguePlaces(theme) {
  if (/транспорт|дорог|рух,/i.test(theme)) return ['traffic', 'tram', 'highway', 'night'];
  if (/подорож|країни|погода|природа|пори року/i.test(theme)) return ['lake', 'alps', 'garden', 'tram', 'park'];
  if (/освіта|робота|наука|документи/i.test(theme)) return ['books', 'cafe', 'park', 'tram'];
  if (/їжа|покупки|дозвілля/i.test(theme)) return ['cafe', 'garden', 'park', 'night'];
  return ['park', 'books', 'cafe', 'garden', 'lake', 'tram', 'night', 'alps'];
}

function startPractice(questions, translations, loading, review, exercises) {
  const routeStep = typeof course === 'undefined' ? null : course.currentStep(false);
  const path = routeStep && topics.path(routeStep.level);
  const topic = path && path.lessons[routeStep.index];
  const speaker = illustrationDeck(['max', 'anna', 'leo', 'mira', 'felix', 'otto',
    'lina', 'jonas', 'ella', 'paul', 'sam', 'sara']);
  const place = illustrationDeck(dialoguePlaces(topic ? path.themes[topic.group].title : ''));
  const drivingPlace = illustrationDeck(['traffic', 'highway', 'tram', 'night']);
  const artwork = './assets/dialogue-scenes.svg#';
  const goal = questions.length;
  const pending = routeStep ? questions.slice() : [];
  const daily = new Set();
  if (topic) {
    document.querySelector('#exercise-title').textContent = topic.title;
    const back = './index.html?level=' + routeStep.level + '&topic=' + (topic.group + 1);
    document.querySelector('#review-home').href = back;
    document.querySelector('#test-level').href = back;
  }
  const accepted = [];
  const sentence = document.querySelector('#sentence');
  const translation = document.querySelector('#sentence-translation');
  const hintList = document.querySelector('#hints');
  const hintBlock = document.querySelector('#hints-block');
  const hintToggle = document.querySelector('#toggle-hints');
  let hintsOpen = true;
  hintToggle.addEventListener('click', () => {
    hintsOpen = !hintsOpen;
    hintList.hidden = !hintsOpen;
    hintToggle.textContent = hintsOpen ? 'Сховати' : 'Показати';
    hintToggle.setAttribute('aria-expanded', String(hintsOpen));
  });
  const feedback = document.querySelector('#exercise-feedback');
  const checkButton = document.querySelector('#check-answer');
  const nextButton = document.querySelector('#next-question');
  const progress = document.querySelector('#test-progress');
  const meter = document.querySelector('#test-meter');
  const segments = document.querySelector('#test-segments');
  if (routeStep || review) {
    meter.max = goal;
    meter.setAttribute('aria-label', review ? 'Прогрес повторення' : 'Прогрес тесту');
    meter.className = 'visually-hidden';
    segments.hidden = false;
    for (let i = 0; i < goal; i++) segments.append(document.createElement('span'));
    document.querySelector('#word-stage').textContent = review ? 'Без підказок'
      : routeStep.phase === 0 ? 'Крок 1 з 3 · З підказками' : 'Крок 3 з 3 · Без підказок';
  }
  function showProgress(done, current) {
    meter.value = done;
    document.querySelector('#test-streak').textContent = `${current} з ${goal}`;
    for (let i = 0; i < goal; i++) {
      segments.children[i].className = i < done ? 'done' : i === current - 1 ? 'current' : '';
    }
  }
  const sourceNote = document.querySelector('#exercise-source');
  const sourceLink = sourceNote.querySelector('a');
  const answer = document.querySelector('#answer');
  const spelling = document.createElement('p');
  spelling.className = 'answer answer-spelling';
  spelling.lang = answer.lang;
  spelling.dataset.result = 'correct';
  spelling.hidden = true;
  answer.after(spelling);
  const nextPracticeQuestion = review || routeStep ? null : createPracticeQueue(questions);
  let reviewIndex = 0;
  let question;
  let stage;
  let submitted = false;
  let reviewMissed = false;
  let reviewCorrect = 0;

  function showNext(previousFeedback = '') {
    const finished = routeStep && accepted.length >= goal;
    if (review) question = questions[reviewIndex++];
    else if (routeStep) question = pending.shift();
    else question = finished ? null : nextPracticeQuestion();
    if (!question) {
      exercise.hidden = true;
      progress.hidden = true;
      loading.textContent = review
        ? (questions.length ? `Повторення завершено. З першої спроби — ${reviewCorrect} з ${questions.length}.` : 'Зараз немає слів до повторення.')
        : 'Усі слова цього рівня вивчено.';
      if (routeStep) {
        if (finished) loading.textContent = `Заняття завершено! Правильних відповідей — ${accepted.length}.`;
        const { level, index, phase } = routeStep;
        course.finish(routeStep, () => {
          const next = document.querySelector('#next-reading');
          if (phase === 0) {
            next.href = course.url(level, index, 1);
            next.hidden = false;
          } else {
            loading.textContent = 'Підтему завершено! Правильних відповідей — ' + goal + '.';
            document.querySelector('#review-home').classList.add('primary');
          }
          document.querySelector('#review-home').hidden = false;
        });
      }
      if (review) {
        const afterBatch = () => {
          const due = topics.pending(exercises);
          const link = document.querySelector('#review-home');
          if (due.count) {
            loading.textContent = 'Залишилося повторити. ' + due.label;
            link.textContent = 'Продовжити повторення →';
            link.href = due.url;
          }
          link.classList.add('primary');
          link.hidden = false;
        };
        if (daily.size) course.persist(() => topics.reviewed(daily), afterBatch);
        else afterBatch();
      }
      loading.hidden = false;
      loading.tabIndex = -1;
      loading.focus();
      return;
    }

    // Choose once per new card. Reviewing a mistake keeps the same speaker.
    const scene = question.wordId.startsWith('drive_') ? drivingPlace() : place();
    document.querySelector('#dialogue-place').setAttribute('href', artwork + scene);
    document.querySelector('#dialogue-speaker').setAttribute('href', artwork + speaker());
    const current = readWord(question.wordId);
    stage = current.stage;
    if (review) {
      reviewMissed = false;
      showProgress(reviewIndex - 1, reviewIndex);
    } else if (routeStep) {
      showProgress(accepted.length, accepted.length + 1);
    } else {
      updateStreak(stage, current.streak);
    }
    const guided = !review && (routeStep ? routeStep.phase === 0 : stage === 'guided');
    hintBlock.hidden = !guided;
    hintList.hidden = !guided || !hintsOpen;

    answer.value = '';
    delete answer.dataset.result;
    answer.removeAttribute('aria-invalid');
    answer.disabled = false;
    answer.readOnly = false;
    answer.hidden = false;
    spelling.hidden = true;
    const wholePhrase = question.words.length === 1;
    sentence.hidden = wholePhrase;
    if (wholePhrase) sentence.replaceChildren();
    else renderSentence(sentence, question.words);
    const completeSentence = question.words.map(word =>
      word.de || question.answer + (word.after || '')
    ).join(' ');
    const translated = question.translation || (Object.hasOwn(translations, completeSentence) ? translations[completeSentence] : '');
    const gap = question.words.find(word => !word.de);
    document.querySelector('#instruction').textContent = wholePhrase
      ? 'Як сказати німецькою?' : 'Доповни речення';
    const prompt = wholePhrase && gap.uk
      ? gap.uk.replace(/[.!?]+$/, '') + (gap.after || '')
      : (translated || gap.uk || '').replace(/^—\s*/, '');
    translation.textContent = prompt.charAt(0).toUpperCase() + prompt.slice(1);
    if (prompt.length > 36) translation.setAttribute('data-long', '');
    else translation.removeAttribute('data-long');
    sourceNote.hidden = !question.source;
    if (question.source) {
      sourceLink.textContent = question.source.author + ' · Tatoeba';
      sourceLink.href = 'https://tatoeba.org/sentences/show/' + question.source.sentenceId;
    }
    hintList.replaceChildren();
    if (guided) renderHints(hintList, question.hints);

    submitted = false;
    feedback.textContent = previousFeedback;
    feedback.className = previousFeedback === 'Правильно!' ? 'feedback visually-hidden' : 'feedback';
    nextButton.textContent = 'Наступне завдання';
    nextButton.hidden = true;
    checkButton.hidden = false;
    checkButton.disabled = false;
    exercise.hidden = false;
    progress.hidden = false;
    loading.hidden = true;
    answer.focus();
  }

  answer.addEventListener('input', () => {
    if (!review || answer.dataset.result !== 'incorrect') return;
    delete answer.dataset.result;
    answer.removeAttribute('aria-invalid');
    feedback.textContent = '';
  });

  answer.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    if (!submitted && !event.repeat) exercise.requestSubmit(checkButton);
  });

  exercise.addEventListener('submit', async event => {
    event.preventDefault();
    if (submitted) return;
    if (!answer.value.trim()) {
      answer.value = '';
      answer.reportValidity();
      return;
    }

    // The full phrase is shown without a separate punctuation marker.
    const written = question.words.length === 1 && /^[.!?]$/.test(question.words[0].after)
      && answer.value.trimEnd().endsWith(question.words[0].after)
      ? answer.value.trimEnd().slice(0, -1) : answer.value;
    const match = scoreAnswer(question, written);
    feedback.className = 'feedback';
    feedback.textContent = '';
    const correct = Boolean(match);
    const autoAdvance = correct && (match.typoIndex ?? -1) === -1;
    if (review && !autoAdvance) {
      // Keep the word due even if the learner leaves before correcting it.
      reviewMissed = true;
      answer.dataset.result = 'incorrect';
      answer.setAttribute('aria-invalid', 'true');
      feedback.textContent = `Правильна відповідь — ${question.answer}. Впишіть її ще раз.`;
      answer.focus();
      answer.select();
      return;
    }

    // A correction completes the card, but only unaided recall earns a longer interval.
    const firstTry = correct && !reviewMissed;
    submitted = true;
    if (autoAdvance) {
      answer.dataset.result = 'correct';
      // Retain the same editable field while saving so the mobile keyboard can stay open.
      answer.focus();
    } else {
      answer.readOnly = true;
    }
    checkButton.disabled = true;

    let result;
    try {
      if (stage === 'learned') {
        result = review && reviewIsDue(readStoredWord(question.wordId), Date.now())
          ? await saveReview(question.wordId, firstTry) : { stage, streak: 0 };
      } else if (routeStep?.phase === 0 && stage === 'recall') {
        // A guided replay cannot earn or reset an independent recall streak.
        result = { stage };
      } else {
        result = await saveAttempt(question.wordId, stage, firstTry);
      }
      if (result && review) {
        daily.add(question.wordId);
        if (!accountUser) {
          const left = readSaved('guest-review',[]).filter(id=>id!==question.wordId);
          if (left.length) localStorage.setItem(progressKey+'guest-review',JSON.stringify(left));
          else localStorage.removeItem(progressKey+'guest-review');
          await topics.reviewed(new Set([question.wordId]));
        }
        if (accountUser && syncCourse.current) syncCourse.commit(({progress:p})=>{
          const word = p.words[question.wordId];
          if (word) word.lastDay = Date.now();
          if (p.unfinishedReview) p.unfinishedReview = p.unfinishedReview.filter(id=>id!==question.wordId);
        });
      }
    } catch {
      feedback.textContent = 'Не вдалося зберегти прогрес. Спробуйте ще раз.';
      submitted = false;
      checkButton.disabled = false;
      answer.readOnly = false;
      delete answer.dataset.result;
      return;
    }

    if (routeStep && (!correct || !result)) pending.push(question);
    if (review && result) {
      if (firstTry) reviewCorrect++;
      showProgress(reviewIndex, reviewIndex);
    }

    if (correct) {
      if (routeStep && result) {
        accepted.push(question);
        showProgress(accepted.length, accepted.length);
        if (accepted.length === goal) nextButton.textContent = 'Завершити заняття';
      }
      let detail = '';
      if (!result) {
        detail = 'Прогрес уже оновлено.';
      } else if (review && result.reviewDueAt) {
        const date = new Intl.DateTimeFormat('uk-UA', { day: 'numeric', month: 'long' })
          .format(new Date(result.reviewDueAt));
        detail = `Наступне повторення: ${date}.`;
      } else if (!routeStep && result.stage !== stage) {
        detail = result.stage === 'learned'
          ? `Слово ${question.answer} вивчено!`
          : 'Перший етап завершено. Наступного разу це слово буде без варіантів.';
      }
      if (autoAdvance) {
        showNext(detail || 'Правильно!');
        return;
      }

      if (!routeStep && !review && result && stage !== 'learned') {
        updateStreak(stage, result.stage === stage ? result.streak : readTargets()[stage]);
      }
      const { characters, typoIndex } = match;
      const wrongLetter = document.createElement('u');
      wrongLetter.textContent = characters[typoIndex];
      spelling.replaceChildren(
        characters.slice(0, typoIndex).join(''),
        wrongLetter,
        characters.slice(typoIndex + 1).join('')
      );
      answer.hidden = true;
      spelling.hidden = false;
      feedback.textContent = [`Зараховано з опискою. Правильно: ${question.answer}.`, detail]
        .join(' ').trimEnd();
    } else {
      answer.dataset.result = 'incorrect';
      answer.setAttribute('aria-invalid', 'true');
      if (!result) {
        feedback.textContent = `Правильна відповідь — ${question.answer}. Прогрес уже оновлено.`;
      } else if (routeStep) {
        for (const hint of hintList.children) {
          if (hint.textContent === question.answer) hint.classList.add('hint-correct');
        }
        feedback.textContent = 'Правильна відповідь — ' + question.answer + '. Картка повернеться в кінці тесту.';
      } else {
        updateStreak(stage, 0);
        for (const hint of hintList.children) {
          if (hint.textContent === question.answer) hint.classList.add('hint-correct');
        }
        feedback.textContent = `Правильна відповідь — ${question.answer}. Серію на цьому етапі скинуто.`;
      }
    }

    answer.disabled = true;
    checkButton.hidden = true;
    nextButton.hidden = false;
    nextButton.focus();
  });

  if (!review) nextButton.addEventListener('click', () => showNext());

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

function renderSentence(sentence, words) {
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
      blank.textContent = '_____';
      blank.setAttribute('aria-hidden', 'true');
      gloss.id = 'blank-gloss';
      german.textContent = word.after || '';
      line.append(blank, german);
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
