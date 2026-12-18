'use strict';

(() => {
  const byId = id => document.getElementById(id);
  const screens = ['welcome', 'placement', 'result', 'journey'];
  const picker = byId('level');
  const advance = byId('continue');
  let materials;
  let level;
  let selected;
  let page = 0;
  let answers = [];



  function show(screen, focus = true) {
    for (const id of screens) byId(id).hidden = id !== screen;
    course.notice('');
    if (focus) {
      byId(screen).querySelector('h1').focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  function levelLabel(value) {
    if (value === 'drive') return 'Водіння · Категорія B';
    return value + ' · ' + course.levelNames[levels.indexOf(value)];
  }

  function questionPage() {
    const questions = materials.placement;
    const question = questions[page];
    byId('question-number').textContent = 'Запитання ' + (page + 1) + ' з ' + questions.length;
    byId('quiz-progress').max = questions.length;
    byId('quiz-progress').value = page + 1;
    byId('prompt').textContent = question.prompt || 'Оберіть пропущене слово або вираз.';
    byId('question').textContent = question.text;
    advance.disabled = !answers[page];
    advance.textContent = page === questions.length - 1 ? 'Результат' : 'Далі';
    const options = byId('options');
    options.replaceChildren();
    for (const value of question.options) {
      const button = document.createElement('button');
      button.textContent = value;
      button.setAttribute('aria-pressed', String(answers[page] === value));
      button.onclick = () => {
        answers[page] = value;
        for (const item of options.children) item.setAttribute('aria-pressed', String(item === button));
        advance.disabled = false;
      };
      options.append(button);
    }
    show('placement');
  }

  function selectLevel(value) {
    selected = value;
    for (const option of byId('level-options').children) {
      option.setAttribute('aria-pressed', String(option.value === value));
    }
  }

  function displayResult() {
    const scores = levels.map(() => 0);
    materials.placement.forEach((question, index) => {
      if (answers[index] === question.answer) scores[Math.floor(index / 3)]++;
    });
    // Move up after a perfect block or two solid blocks in a row.
    let block = 0;
    while (block < levels.length - 1) {
      const ready = scores[block] === 3 || (scores[block] === 2 && scores[block + 1] >= 2);
      if (!ready) break;
      block++;
    }
    const recommended = levels[block];
    const count = scores.reduce((sum, score) => sum + score, 0);
    byId('score').textContent = 'Правильних відповідей — ' + count + ' з ' + answers.length;
    byId('result').querySelector('h1').textContent = 'Радимо почати з ' + recommended;
    selectLevel(recommended);
    show('result');
  }

  function nextQuestion() {
    page++;
    if (page === materials.placement.length) displayResult();
    else questionPage();
  }

  byId('start-placement').onclick = () => {
    answers = [];
    page = 0;
    questionPage();
  };
  byId('skip').onclick = () => {
    answers[page] = null;
    nextQuestion();
  };
  advance.onclick = nextQuestion;
  byId('back').onclick = () => {
    if (page > 0) {
      page--;
      questionPage();
    } else if (courseIds.includes(level)) dashboard();
    else show('welcome');
  };
  byId('cancel').onclick = () => {
    page = materials.placement.length - 1;
    questionPage();
  };
  byId('retake').onclick = () => byId('start-placement').click();

  async function changeLevel(value) {
    if (picker.disabled) return;
    picker.disabled = true;
    for (const card of levelGrid.children) card.disabled = true;
    for (const button of byId('result').querySelectorAll('button')) button.disabled = true;
    try {
      await course.save('course_level', value);
      if (levelDialog.open) levelDialog.close();
      level = value;
      group = defaultGroup();
      rememberGroup();
      dashboard();
    } catch {
      const error = 'Не вдалося зберегти вибір. Перевірте з’єднання та повторіть спробу.';
      if (levelDialog.open) byId('level-error').textContent = error;
      else course.notice(error);
    } finally {
      picker.disabled = false;
      for (const card of levelGrid.children) card.disabled = false;
      for (const button of byId('result').querySelectorAll('button')) button.disabled = false;
    }
  }
  byId('accept').onclick = () => changeLevel(selected);
  const levelDialog = byId('level-dialog');
  const levelGrid = byId('level-grid');
  const levelImages = {A1: 'lesson0', A2: 'lesson36', B1: 'lesson66', B2: 'lesson61', drive: 'exam'};

  function levelCard(value) {
    const card = document.createElement('button');
    card.type = 'button';
    card.value = value;
    const caption = document.createElement('span');
    const title = document.createElement('strong');
    title.textContent = value === 'drive' ? 'Практичний іспит з водіння' : value;
    const detail = document.createElement('span');
    detail.textContent = value === 'drive' ? 'Німеччина · Категорія B' : course.levelNames[levels.indexOf(value)];
    const count = document.createElement('small');
    count.textContent = 'Тем — ' + topics.path(value).themes.length;
    caption.append(title, detail, count);
    card.append(illustration(levelImages[value]), caption);
    return card;
  }

  function openLevels() {
    levelGrid.replaceChildren();
    byId('level-error').textContent = '';
    for (const value of courseIds) {
      const card = levelCard(value);
      if (value === level) card.setAttribute('aria-current', 'true');
      card.onclick = () => {
        if (value === level && course.read('course_level') === level) levelDialog.close();
        else changeLevel(value);
      };
      levelGrid.append(card);
    }
    levelDialog.showModal();
  }
  picker.onclick = openLevels;
  byId('manual').onclick = openLevels;
  byId('close-levels').onclick = () => levelDialog.close();


  const topicPicker = byId('topic-picker');
  let group = 0;
  let due;
  let exercises;

  const dialog = byId('topic-dialog');
  const grid = byId('topic-grid');
  function defaultGroup(requested = -1) {
    const data = topics.state();
    const path = topics.path(level, data);
    if (path.themes[requested]) return requested;
    const next = path.lessons.find((lesson, i) =>
      lesson && !data[level][i]?.[4] && topics.completed(level, i, data) < 3);
    return next?.group ?? 0;
  }
  function rememberGroup() {
    window.history?.replaceState(null, '', '?level=' + level + '&topic=' + (group + 1));
  }
  function selectTopic(index) {
    group = index;
    if (typeof syncCourse !== 'undefined' && syncCourse.current) {
      const selected = level;
      syncCourse.commit(doc=>{ doc.progress.groups[selected]=selected+'-'+index; });
    } else if (!accountUser) {
      const groups = readSaved('guest-groups',{});
      groups[level] = level+'-'+index;
      localStorage.setItem(progressKey+'guest-groups',JSON.stringify(groups));
    }
    rememberGroup();
    if (dialog.open) dialog.close();
    dashboard(false);
    topicPicker.focus({preventScroll: true});
    byId('topic-nav').scrollIntoView?.({block: 'start'});
  }
  function illustration(id) {
    const image = document.createElement('img');
    image.src = './assets/journey.svg?v=drive1#' + id;
    image.alt = '';
    image.width = 120;
    image.height = 108;
    return image;
  }
  topicPicker.onclick = () => {
    const data = topics.state();
    grid.replaceChildren();
    const path = topics.path(level, data);
    byId('topic-heading').textContent = level === 'drive' ? 'Теми курсу водіння' : 'Оберіть тему ' + level;
    path.themes.forEach((theme, i) => {
      const button = document.createElement('button');
      button.type = 'button';
      if (i === group) button.setAttribute('aria-current', 'true');
      const name = document.createElement('strong');
      name.textContent = (i + 1) + '. ' + theme.title;
      const progress = document.createElement('small');
      const done = path.lessons.filter((lesson, j) => lesson?.group === i && topics.completed(level, j, data) === 3);
      progress.textContent = 'Пройдено ' + done.length + ' з ' + theme.lessons.length;
      button.append(illustration(level === 'A1' ? 'theme' + i : (level === 'drive' ? 'drive' : 'lesson') + theme.art), name, progress);
      button.onclick = () => selectTopic(i);
      grid.append(button);
    });
    dialog.showModal();
    grid.children[group].scrollIntoView?.({block: 'nearest'});
  };
  byId('close-topics').onclick = () => dialog.close();
  levelDialog.onclick = dialog.onclick = event => {
    const modal = event.currentTarget;
    if (event.target !== modal) return;
    const rect = modal.getBoundingClientRect();
    if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) modal.close();
  };
  byId('prev-topic').onclick = () => selectTopic(group - 1);
  byId('next-topic').onclick = () => selectTopic(group + 1);

  let activeAudio;
  function stopAudio() {
    if (!activeAudio) return;
    activeAudio.button.textContent = '▶';
    activeAudio = null;
    window.speechSynthesis.cancel();
  }
  window.addEventListener('pagehide', stopAudio);

  function phraseList(cards) {
    const list = document.createElement('details');
    list.className = 'drive-lines';
    const summary = document.createElement('summary');
    summary.textContent = 'Слова й речення';
    list.append(summary);
    const synth = window.speechSynthesis;
    const message = document.createElement('small');
    message.setAttribute('role', 'status');
    list.ontoggle = () => {
      if (!list.open && activeAudio?.list === list) stopAudio();
    };
    for (const card of cards) {
      const row = document.createElement('div');
      const copy = document.createElement('div');
      const phrase = document.createElement('b');
      phrase.lang = 'de';
      phrase.textContent = card.sentence;
      const meaning = document.createElement('span');
      meaning.textContent = card.translation;
      const term = document.createElement('small');
      term.textContent = card.answer + ' — ' + card.words.find(word => !word.de).uk;
      copy.append(term, phrase, meaning);
      row.append(copy);
      if (synth && window.SpeechSynthesisUtterance) {
        const button = document.createElement('button');
        button.type = 'button';
        button.setAttribute('aria-label', 'Послухати або зупинити · ' + card.sentence);
        button.textContent = '▶';
        button.onclick = () => {
          const playing = activeAudio?.button === button;
          stopAudio();
          if (playing) return;
          const saved = readSaved('voice:' + (accountUser?.id || 'guest'), {});
          const voices = germanVoices(synth.getVoices());
          const voice = voices.find(v => (v.voiceURI || v.name) === saved.voice) || voices[0];
          const line = new window.SpeechSynthesisUtterance(card.sentence);
          line.lang = voice?.lang || 'de-DE';
          if (voice) line.voice = voice;
          line.rate = Number(saved.rate) || .96;
          message.textContent = '';
          activeAudio = { button, list, line };
          button.textContent = '■';
          line.onend = line.onerror = event => {
            if (activeAudio?.line !== line) return;
            activeAudio = null;
            button.textContent = '▶';
            if (event.error) message.textContent = 'Не вдалося озвучити речення. Перевірте німецький голос на пристрої.';
          };
          synth.speak(line);
        };
        row.append(button);
      }
      list.append(row);
    }
    list.append(message);
    return list;
  }

  function renderSteps(path, blocked, data) {
    stopAudio();
    const steps = byId('steps');
    steps.replaceChildren();
    const labels = ['Тест із підказками', 'Читання вголос', 'Тест без підказок'];
    let completed = 0;
    let current = false;
    const total = path.lessons.filter(Boolean).length;
    for (const [index, lesson] of path.lessons.entries()) {
      if (!lesson) continue;
      const done = topics.completed(level, index, data);
      completed += done;
      if (lesson.group !== group) continue;
      const item = document.createElement('li');
      const title = document.createElement('h3');
      title.textContent = lesson.title;
      const size = document.createElement('small');
      size.textContent = 'Слів і виразів — ' + lesson.ids.length;
      const intro = document.createElement('div');
      intro.className = 'lesson-art';
      if (lesson.label) {
        const scene = document.createElement('span');
        scene.className = 'word-scene';
        scene.setAttribute('aria-hidden', 'true');
        const bubble = document.createElement('span');
        bubble.textContent = lesson.label;
        bubble.lang = 'de';
        scene.append(illustration((level === 'drive' ? 'drive' : 'scene') + lesson.art), bubble);
        intro.append(scene);
      } else {
        intro.append(illustration('lesson' + (lesson.art ?? index)));
      }
      const info = document.createElement('div');
      info.append(title, size);
      intro.append(info);
      item.append(intro);
      const actions = document.createElement('div');
      actions.className = 'lesson-actions';
      for (const [phase, label] of labels.entries()) {
        const locked = !blocked && phase > done;
        const link = document.createElement(locked ? 'span' : 'a');
        link.className = phase < done ? 'passed' : phase === done && !blocked ? 'available' : 'waiting';
        if (!locked) link.href = blocked ? due.url : course.url(level, index, phase);
        else link.setAttribute('aria-disabled', 'true');
        link.setAttribute('aria-label', title.textContent + ' · ' + label +
          (blocked ? ' · Спершу повторення' : phase < done ? ' · Виконано' : locked ? ' · Після попереднього кроку' : ''));
        const badge = document.createElement('span');
        badge.textContent = phase < done ? '✓' : String(phase + 1);
        const text = document.createElement('span');
        text.textContent = label;
        link.append(badge, text);
        if (!blocked && phase === done && !current) {
          current = true;
          link.setAttribute('aria-current', 'step');
        }
        actions.append(link);
      }
      item.append(actions);
      if (lesson.cards && !blocked) item.append(phraseList(lesson.cards));
      steps.append(item);
    }
    byId('route-count').textContent = completed === total * 3 ? 'Маршрут пройдено!' :
      'Виконано ' + completed + ' з ' + total * 3 + ' кроків';
  }

  function dashboard(focus = true) {
    const driving = level === 'drive';
    picker.textContent = courseLabel(level);
    picker.setAttribute('aria-label', courseLabel(level) + ' · Змінити рівень або курс');
    byId('route-picture').src = driving ? './assets/journey.svg?v=drive1#exam' : './assets/berlin.svg';
    byId('stats-title').textContent = driving ? 'Прогрес курсу' : 'Прогрес рівня';
    byId('exam-note').hidden = !driving;
    const data = topics.state();
    const path = topics.path(level, data);
    const blocked = due.count > 0;
    byId('route-title').textContent = levelLabel(level);
    byId('practice-link').href = blocked ? due.url : './test.html?level=' + level;
    byId('practice-link').hidden = blocked;
    byId('review-alert').hidden = !blocked;
    byId('review-now').href = byId('review-link').href = due.url;
    byId('review-link').textContent = 'Повторити слова';
    byId('review-link').hidden = !blocked;
    byId('due').textContent = due.label;
    const words = new Set(exercises[level].map(item => item.wordId));
    const known = [...words].filter(id => readWord(id).stage === 'learned').length;
    const percent = Math.round(100 * known / words.size);
    byId('percent').textContent = percent + '%';
    byId('percent').parentElement.style.setProperty('--progress', percent);
    byId('vocabulary').textContent = 'Вивчено слів і виразів — ' + known + ' з ' + words.size;
    byId('topic-nav').hidden = byId('topic-pages').hidden = false;
    const theme = path.themes[group];
    byId('topic-title').textContent = theme.title;
    const size = theme.lessons.reduce((sum, lesson) => sum + (lesson.ids || lesson.refs).length, 0);
    byId('topic-info').textContent = 'Тема ' + (group + 1) + ' з ' + path.themes.length + ' · Слів і виразів — ' + size;
    byId('prev-topic').disabled = group === 0;
    byId('next-topic').disabled = group === path.themes.length - 1;
    renderSteps(path, blocked, data);
    show('journey', focus);
  }

  async function init() {
    try {
      [materials, exercises] = await Promise.all([course.load(), fetchExercises(), course.refresh(), topics.load(), accountReady]);
      due = topics.pending(exercises);
      for (const value of courseIds) {
        const button = levelCard(value);
        button.onclick = () => selectLevel(value);
        byId('level-options').append(button);
      }
      const params = new URLSearchParams(location.search);
      const requested = params.get('level');
      level = courseIds.includes(requested) ? requested : course.read('course_level');
      if (courseIds.includes(level)) {
        const stored = accountUser ? syncCourse.current?.progress.groups[level] : readSaved('guest-groups',{})[level];
        group = defaultGroup(params.has('topic') ? Number(params.get('topic')) - 1 : Number(stored?.split('-')[1]));
        dashboard(false);
      } else show('welcome', false);
      window.addEventListener?.('movastep-progress',()=>{
        due = topics.pending(exercises);
        if (!byId('journey').hidden && !dialog.open && !picker.disabled) dashboard(false);
      });
    } catch {
      course.notice('Не вдалося завантажити маршрут. Оновіть сторінку або відкрийте «Мої заняття».');
    }
  }
  init();
})();
