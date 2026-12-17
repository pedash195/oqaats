'use strict';

const course = (() => {
  const goals = [5, 7, 10];
  const levelNames = ['Початковий', 'Базовий', 'Середній', 'Вище середнього'];
  const status = document.querySelector('#course-status');

  function notice(message) {
    status.textContent = message;
    status.hidden = !message;
  }

  async function load() {
    const response = await fetch('./data/course.json');
    if (!response.ok) throw new Error('Course unavailable');
    return response.json();
  }

  function read(key) {
    return accountUser ? accountUser.user_metadata?.[key] : readSaved(key, null);
  }

  async function save(key, value) {
    if (read(key) === value) return;
    if (accountUser) {
      const { data, error } = await accountClient.auth.updateUser({ data: { [key]: value } });
      if (error || data.user?.id !== accountUser.id) throw new Error('Account changed');
      accountUser = data.user;
    } else {
      localStorage.setItem(progressKey + key, JSON.stringify(value));
    }
  }

  async function refresh() {
    await authReady;
    if (!accountUser) return;
    const { data, error } = await accountClient.auth.getUser();
    if (error || data.user?.id !== accountUser.id) throw new Error('Account unavailable');
    accountUser = data.user;
  }

  function stepKey(level, step) {
    return 'course_' + level + '_' + step;
  }

  function currentStep(reading) {
    const params = new URLSearchParams(location.search);
    const level = params.get('level');
    const step = Number(params.get('step'));
    if (!levels.includes(level) || !Number.isInteger(step) || step < 1 || step > (level === 'A1' ? topics.lessons.length : goals.length) * 2) return null;
    if (reading !== (step % 2 === 0) || params.get('review') === '1') return null;
    // Retain bookmarked quiz/reading URLs. The recall quiz shares its original quiz number.
    const phase = reading ? 1 : params.get('recall') === '1' ? 2 : 0;
    return { level, step, phase, index: Math.floor((step - 1) / 2) };
  }

  function url(level, index, phase) {
    const page = phase === 1 ? 'reading' : 'test';
    return './' + page + '.html?level=' + level + '&step=' + (2 * index + (phase === 1 ? 2 : 1))
      + (phase === 2 ? '&recall=1' : '');
  }

  function prerequisite({level, index, phase}) {
    const completed = topics.completed(level, index);
    return phase > completed ? url(level, index, completed) : null;
  }

  // Completed quizzes used to store just true. Keep each word and its sentence
  // variant together in the same write as completion, without saving user input.
  function readingRefs(level, step) {
    const saved = read(stepKey(level, step - 1));
    if (!Array.isArray(saved)) return [];
    return saved.filter(ref => typeof ref === 'string' && /^[a-z0-9_-]+:\d+$/i.test(ref))
      .slice(0, goals[step / 2 - 1]);
  }

  function quizRefs(questions, accepted) {
    const distinct = new Map(accepted.map(question => [question.wordId, question]));
    return Array.from(distinct, ([id, question]) => {
      const variants = questions.filter(item => item.wordId === id);
      return id + ':' + variants.indexOf(question);
    });
  }

  function finish(route, refs, onSaved) {
    return persist(() => topics.complete(route, refs), onSaved);
  }

  async function persist(write, onSaved) {
    notice('Зберігаю результат…');
    try {
      await write();
      notice('');
    } catch {
      notice('Не вдалося зберегти завершення заняття. ');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Спробувати ще раз';
      retry.addEventListener('click', () => persist(write, onSaved), { once: true });
      status.append(retry);
      return;
    }
    onSaved();
  }

  return { goals, levelNames, notice, load, read, save, refresh, stepKey, currentStep, url, prerequisite, finish, persist, readingRefs, quizRefs };
})();
