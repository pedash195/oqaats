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
    if (!levels.includes(level) || !Number.isInteger(step) || step < 1 || step > goals.length * 2) return null;
    if (reading !== (step % 2 === 0) || params.get('review') === '1') return null;
    return { level, step, index: Math.floor((step - 1) / 2) };
  }

  async function finish({ level, step }) {
    const key = stepKey(level, step);
    notice('Зберігаю результат…');
    try {
      await save(key, true);
      notice('');
    } catch {
      notice('Не вдалося зберегти завершення заняття. ');
      const retry = document.createElement('button');
      retry.type = 'button';
      retry.textContent = 'Спробувати ще раз';
      retry.addEventListener('click', () => finish({ level, step }), { once: true });
      status.append(retry);
    }
  }

  return { goals, levelNames, notice, load, read, save, refresh, stepKey, currentStep, finish };
})();
