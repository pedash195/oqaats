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
  let testing = false;


  function show(screen, focus = true) {
    for (const id of screens) byId(id).hidden = id !== screen;
    course.notice('');
    if (focus) {
      byId(screen).querySelector('h1').focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  function levelLabel(value) {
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
    let recommended = level || 'A1';
    if (testing) {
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
      recommended = levels[block];
      const count = scores.reduce((sum, score) => sum + score, 0);
      byId('score').textContent = 'Правильних відповідей — ' + count + ' з ' + answers.length;
    }
    byId('score').hidden = !testing;
    byId('result').querySelector('h1').textContent = testing ? 'Радимо почати з ' + recommended : 'Оберіть рівень';
    byId('result').querySelector('h1 + p').hidden = !testing;
    selectLevel(recommended);
    show('result');
  }

  function nextQuestion() {
    page++;
    if (page === materials.placement.length) displayResult();
    else questionPage();
  }

  byId('start-placement').onclick = () => {
    testing = true;
    answers = [];
    page = 0;
    questionPage();
  };
  byId('manual').onclick = () => {
    testing = false;
    displayResult();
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
    } else if (levels.includes(level)) dashboard();
    else show('welcome');
  };
  byId('cancel').onclick = () => {
    if (!testing) return show('welcome');
    page = materials.placement.length - 1;
    questionPage();
  };
  byId('retake').onclick = () => byId('start-placement').click();

  async function changeLevel(value) {
    picker.disabled = true;
    for (const button of byId('result').querySelectorAll('button')) button.disabled = true;
    try {
      await course.save('course_level', value);
      level = value;
      dashboard();
    } catch {
      if (level) picker.value = level;
      course.notice('Не вдалося зберегти рівень. Перевірте з’єднання та повторіть спробу.');
    } finally {
      picker.disabled = false;
      for (const button of byId('result').querySelectorAll('button')) button.disabled = false;
    }
  }
  byId('accept').onclick = () => changeLevel(selected);
  picker.onchange = () => changeLevel(picker.value);

  const topicPicker = byId('topic-picker');
  let group = 0;
  let due;
  let exercises;

  function selectTopic(index) {
    group = index;
    dashboard();
  }
  topicPicker.onchange = () => selectTopic(Number(topicPicker.value));
  byId('prev-topic').onclick = () => selectTopic(group - 1);
  byId('next-topic').onclick = () => selectTopic(group + 1);

  function dashboard(focus = true) {
    picker.value = level;
    const a1 = level === 'A1';
    const blocked = due.count > 0;
    byId('route-title').textContent = levelLabel(level);
    byId('practice-link').href = blocked ? due.url : './test.html?level=' + level;
    byId('practice-link').hidden = blocked;
    byId('review-alert').hidden = !blocked;
    byId('review-now').href = byId('review-link').href = due.url;
    byId('review-link').textContent = due.words.size ? 'Повторити слова' : 'Повторити читання';
    byId('review-link').hidden = !blocked;
    byId('due').textContent = due.label;
    const words = new Set(exercises[level].map(item => item.wordId));
    const known = [...words].filter(id => readWord(id).stage === 'learned').length;
    const percent = Math.round(100 * known / words.size);
    byId('percent').textContent = percent + '%';
    byId('percent').parentElement.style.setProperty('--progress', percent);
    byId('vocabulary').textContent = 'Вивчено слів і виразів — ' + known + ' з ' + words.size;
    byId('topic-nav').hidden = byId('topic-pages').hidden = !a1;
    if (a1) {
      topicPicker.value = group;
      const theme = topics.themes[group];
      const size = theme.lessons.reduce((sum, lesson) => sum + lesson.ids.length, 0);
      byId('topic-info').textContent = 'Тема ' + (group + 1) + ' з ' + topics.themes.length + ' · Слів і виразів — ' + size;
      byId('prev-topic').disabled = group === 0;
      byId('next-topic').disabled = group === topics.themes.length - 1;
    }
    const steps = byId('steps');
    steps.replaceChildren();
    const total = (a1 ? topics.lessons.length : course.goals.length) * 2;
    let completed = 0;
    let current = null;
    for (let step = 1; step <= total; step++) {
      const index = Math.floor((step - 1) / 2);
      const reading = step % 2 === 0;
      const lesson = a1 && topics.lessons[index];
      const refs = !a1 && course.readingRefs(level, reading ? step : step + 1);
      const done = a1 ? topics.done(step) : course.read(course.stepKey(level, step)) === true || (!reading && refs.length > 0);
      if (done) completed++;
      if (a1 && lesson.group !== group) continue;
      const item = document.createElement('li');
      const link = document.createElement('a');
      const needsQuiz = a1 && reading && !topics.done(step - 1);
      link.href = blocked ? due.url : './' + (reading && !needsQuiz ? 'reading' : 'test') +
        '.html?level=' + level + '&step=' + (needsQuiz ? step - 1 : step);
      const icon = document.createElement('span');
      icon.className = 'scene';
      icon.setAttribute('aria-hidden', 'true');
      const image = document.createElement('img');
      const scene = a1 ? [0,2,1,3,4,1,5,6,7,2,3,8,4,6,7,0,3][group] : index;
      image.src = './assets/scenes.svg#' + (reading ? 'read' : 'quiz') + scene;
      image.alt = '';
      icon.append(image);
      const label = document.createElement('span');
      const name = document.createElement('strong');
      name.textContent = lesson ? lesson.title : reading ? 'Читання вголос' : 'Тест на слова';
      const subtitle = document.createElement('small');
      subtitle.textContent = lesson
        ? (reading ? 'Читання вголос' : 'Тест на слова · ' + lesson.ids.length)
        : reading ? (refs.length ? 'Слова з тесту · ' + refs.length : 'Після тесту — з вашими словами')
          : course.goals[index] + ' правильних відповідей';
      label.append(name, subtitle);
      if (done) {
        item.className = 'done';
        subtitle.append(' · Виконано');
      } else if (blocked || needsQuiz) {
        item.className = 'waiting';
        subtitle.append(blocked ? ' · Після повторення' : ' · Після тесту');
      } else if (!current) {
        current = link;
        item.className = 'current';
        link.setAttribute('aria-current', 'step');
        const go = document.createElement('span');
        go.textContent = 'Почати';
        go.className = 'go';
        label.append(go);
      }
      link.append(icon, label);
      item.append(link);
      steps.append(item);
    }
    byId('route-count').textContent = completed === total ? 'Маршрут пройдено!' : 'Виконано ' + completed + ' з ' + total + ' занять';
    show('journey', focus);
  }

  async function init() {
    try {
      [materials, exercises] = await Promise.all([course.load(), fetchExercises(), course.refresh(), topics.load(), accountReady]);
      due = topics.pending(exercises);
      topics.themes.forEach((theme, i) => topicPicker.add(new Option((i + 1) + '. ' + theme.title, i)));
      const next = topics.lessons.findIndex((lesson, i) => !topics.done(2 * i + 2));
      const requested = Number(new URLSearchParams(location.search).get('topic')) - 1;
      group = topics.themes[requested] ? requested : (topics.lessons[next]?.group ?? 0);
      for (const value of levels) {
        picker.add(new Option(value, value));
        const button = document.createElement('button');
        button.value = value;
        button.textContent = levelLabel(value);
        button.onclick = () => selectLevel(value);
        byId('level-options').append(button);
      }
      level = course.read('course_level');
      if (levels.includes(level)) dashboard(false);
      else show('welcome', false);
    } catch {
      course.notice('Не вдалося завантажити маршрут. Оновіть сторінку або відкрийте «Мої заняття».');
    }
  }
  init();
})();
