'use strict';

// On the wire dates are Unix milliseconds. No credentials, voice recordings
// or free-form student answers belong in a course document.
const syncCourse = (() => {
  const stages = ['guided','recall','learned'];
  const prefix = 'oqaats:v1:';
  const empty = () => ({
    version:1,
    preferences:{ui:'uk',pair:{target:'de',support:'uk'},onboarded:false,guided:10,recall:10,speed:0.96},
    progress:{groups:{},phases:{},words:{},readPasses:{}}
  });
  const copy = value => JSON.parse(JSON.stringify(value));
  const today = ms => {
    const d = new Date(ms);
    return Date.UTC(d.getFullYear(),d.getMonth(),d.getDate())/86400000;
  };
  // Postgres jsonb may reorder keys. Object order must not turn a reset
  // of a streak into a conflict with its own previous value.
  const same = (a,b) => a === b || Boolean(a && b && typeof a === 'object' &&
    typeof b === 'object' && Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(k=>Object.hasOwn(b,k) && same(a[k],b[k])));
  function merge(remote,local,base) {
    const result = copy(remote);
    const p = result.progress, q = local.progress, old = base?.progress;
    for (const [k,v] of Object.entries(local.preferences)) {
      if (base ? !same(base.preferences[k],v) : result.preferences[k] == null) result.preferences[k] = v;
    }
    if (q.level && (!p.level || (old && old.level !== q.level))) p.level = q.level;
    for (const [k,v] of Object.entries(q.groups)) {
      if (!p.groups[k] || (old && old.groups[k] !== v)) p.groups[k] = v;
    }
    for (const key of ['phases','readPasses']) {
      for (const [id,value] of Object.entries(q[key])) p[key][id] = Math.max(value,p[key][id] || 0);
    }
    for (const [id,phase] of Object.entries(p.phases)) if (phase >= 2) delete p.readPasses[id];
    for (const [id,word] of Object.entries(q.words)) {
      const current = p.words[id], previous = old?.words[id];
      if (!current) { p.words[id] = copy(word); continue; }
      if (same(previous,word)) continue;
      const wins = same(previous,current) || (current.stage !== word.stage ? word.stage > current.stage :
        word.stage === 2 ? (word.lastDay || 0) > (current.lastDay || 0) : word.streak > current.streak);
      const last = Math.max(current.lastDay || 0,word.lastDay || 0);
      if (wins) p.words[id] = copy(word);
      if (last) p.words[id].lastDay = last;
    }
    const before = new Set(old?.unfinishedReview), after = new Set(q.unfinishedReview);
    const remaining = new Set(p.unfinishedReview);
    for (const id of after) if (!before.has(id)) remaining.add(id);
    for (const id of before) if (!after.has(id)) remaining.delete(id);
    if (remaining.size) p.unfinishedReview = [...remaining];
    else delete p.unfinishedReview;
    return result;
  }

  function importRoute(progress,packed) {
    const state = topics.state(packed);
    for (const level of courseIds) {
      const list = topics.path(level,state).lessons;
      state[level].forEach((row,index) => {
        if (!row || !list[index] || row[4]) return; // legacy random lessons stay in metadata
        const key = level+'-'+index;
        progress.phases[key] = Math.max(progress.phases[key] || 0,topics.completed(level,index,state));
        if (progress.phases[key] >= 2) delete progress.readPasses[key];
        list[index].ids.forEach((id,i) => {
          if (!(row[1] & (1<<i))) return;
          const word = progress.words[id] ??= {stage:0,streak:0,interval:0};
          if (!word.lastDay || today(word.lastDay) < row[0]) {
            word.lastDay = row[0]*86400000 + 43200000;
          }
        });
      });
    }
  }

  function restoreRoute(data,progress) {
    const day = today(Date.now());
    for (const level of courseIds) {
      const list = topics.path(level,data).lessons;
      list.forEach((lesson,index) => {
        const phase = progress.phases[level+'-'+index];
        if (!lesson || !phase || data[level][index]?.[4]) return;
        let mask = 0;
        lesson.ids.forEach((id,i) => {
          if (today(progress.words[id]?.lastDay) === day) mask |= 1<<i;
        });
        data[level][index] = [day,mask,Number(phase>=2),Number(phase>=3)];
      });
    }
    if (Object.values(progress.words).some(w=>today(w.lastDay)===day)) data.reviewDay = day;
    return data;
  }

  function legacy(snapshot,metadata,reader) {
    const doc = empty();
    const p = doc.progress;
    if (metadata.course_level) p.level = metadata.course_level;
    if (typeof metadata.full_name === 'string') doc.preferences.displayName = metadata.full_name.slice(0,50);
    if (snapshot.targets) Object.assign(doc.preferences,snapshot.targets);
    for (const [id,w] of Object.entries(snapshot.words || {})) {
      const stage = stages.indexOf(w.stage);
      if (stage < 0) continue;
      p.words[id] = {stage,streak:w.streak || 0,interval:w.reviewStep || 0};
      if (w.reviewDueAt && Number.isFinite(Date.parse(w.reviewDueAt))) p.words[id].due = Date.parse(w.reviewDueAt);
    }
    if (metadata.a1_topics_v1) importRoute(p,metadata.a1_topics_v1);
    for (const [key,phase] of Object.entries(p.phases)) {
      if (phase !== 1) continue;
      const saved = readSaved('reader:'+reader+':'+key.replace('-',':'),null);
      if (saved?.passed?.length) p.readPasses[key] = saved.passed.length;
    }
    return doc;
  }

  function guest() {
    const entries = new Map(), words = Object.create(null);
    const get = k => {
      const raw = localStorage.getItem(prefix+k);
      if (raw != null) entries.set(prefix+k,raw);
      return readSaved(k,null);
    };
    for (let i=0;i<localStorage.length;i++) {
      const key = localStorage.key(i);
      if (key?.startsWith(prefix+'word:')) {
        const id = key.slice(prefix.length+5);
        const value = get('word:'+id);
        if (value) words[id] = value;
      } else if (key?.startsWith(prefix+'reader:guest:')) get(key.slice(prefix.length));
    }
    const doc = legacy({words,targets:get('targets')},{course_level:get('course_level'),a1_topics_v1:get('a1_topics_v1')},'guest');
    doc.progress.groups = get('guest-groups') || {};
    const pending = get('guest-review');
    if (Array.isArray(pending) && pending.length) doc.progress.unfinishedReview = pending;
    const voice = readSaved('voice:guest',null);
    if (voice && ['0.8','0.96','1.1'].includes(voice.rate)) doc.preferences.speed = Number(voice.rate);
    return {doc,entries};
  }

  let user, key, current, running;
  const status = text => {
    const el = document.getElementById('sync-status');
    if (el) el.textContent = text;
  };
  function install(doc) {
    current = doc;
    accountTargets = {guided:doc.preferences.guided,recall:doc.preferences.recall};
    accountWords = new Map(Object.entries(doc.progress.words).map(([id,w])=>[id,{
      stage:stages[w.stage],streak:w.streak,reviewStep:w.interval,
      reviewDueAt:w.due ? new Date(w.due).toISOString() : undefined
    }]));
    const label = document.querySelector('.profile-label');
    if (label && doc.preferences.displayName) label.textContent = doc.preferences.displayName;
  }
  function cache() { return JSON.parse(localStorage.getItem(key) || 'null'); }
  function store(data) {
    if (accountUser?.id !== user) throw Error('Account changed');
    localStorage.setItem(key,JSON.stringify(data));
    const updated = current && !same(current,data.current);
    install(data.current);
    if (updated) window.dispatchEvent?.(new Event('movastep-progress'));
  }
  async function rpc(params={}) {
    const response = await accountRpc('movastep_sync',{p_account:user,p_course:'de',...params});
    if (accountUser?.id !== user || (response.document && response.document.version !== 1)) throw Error('Invalid snapshot');
    return response;
  }
  const serial = fn => navigator.locks ? navigator.locks.request(key,fn) : fn();
  async function reconcile() {
    let reply = await rpc();
    for (let i=0;i<5;i++) {
      const local = cache();
      if (!reply.document && typeof accountClient !== 'undefined') {
        const {data,error} = await accountClient.auth.getUser();
        if (error || data.user?.id !== user) throw Error('Could not verify old profile');
        accountUser = data.user;
      }
      const cloud = reply.document || legacy(reply.legacy,accountUser.user_metadata || {},user);
      const merged = local ? merge(cloud,local.current,local.base) : cloud;
      if (!reply.document || !same(merged,cloud)) {
        reply = await rpc({p_revision:reply.revision,p_document:merged});
        if (!reply.accepted) continue;
      }
      const latest = cache();
      const next = latest && !same(latest.current,local?.current) ?
        merge(merged,latest.current,local?.current) : merged;
      store({base:merged,current:next,revision:reply.revision});
      if (same(merged,next)) { status('Синхронізовано'); return; }
    }
    throw Error('Retry sync');
  }
  async function flush() {
    if (!running) running = serial(reconcile).finally(()=>{running=null;});
    return running;
  }
  function commit(change) {
    const local = cache();
    if (!local) throw Error('No profile');
    change(local.current);
    store(local);
    status('Збережено на пристрої. Синхронізую…');
    flush().catch(()=>status('Збережено на пристрої. Повторимо синхронізацію після підключення.'));
  }
  async function migrate() {
    const {entries,doc} = guest();
    if (!entries.size) { localStorage.removeItem(prefix+'transfer'); return; }
    await commit(target=>{
      const emptyAccount = !target.progress.level && !Object.keys(target.progress.words).length && !Object.keys(target.progress.phases).length;
      const merged = merge(target,doc);
      if (emptyAccount && !target.preferences.onboarded) {
        if (entries.has(prefix+'targets')) Object.assign(merged.preferences,{guided:doc.preferences.guided,recall:doc.preferences.recall});
        merged.preferences.speed = doc.preferences.speed;
      }
      Object.assign(target,merged);
    });
    // A previous in-flight read may have begun before the import.
    await flush();
    if (!same(cache().base,cache().current)) await flush();
    if (!same(cache().base,cache().current)) throw Error('Pending guest import');
    for (const [k,v] of entries) if (localStorage.getItem(k) === v) localStorage.removeItem(k);
    localStorage.removeItem(prefix+'transfer');
  }

  async function open() {
    user = accountUser.id;
    key = prefix+'profile:'+user+':de';
    await topics.load();
    try { await flush(); }
    catch (error) {
      if (!cache()) throw error;
      install(cache().current);
      status('Без зв’язку. Зміни зберігаються на пристрої.');
    }
    const social = Number(sessionStorage.getItem(prefix+'social-transfer'));
    sessionStorage.removeItem(prefix+'social-transfer');
    if (social && Date.now()-social < 15*60000 && accountUser.email) {
      localStorage.setItem(prefix+'transfer',accountUser.email.toLowerCase());
    }
    const requested = localStorage.getItem(prefix+'transfer');
    if (requested && requested === accountUser.email?.toLowerCase()) {
      try { await migrate(); } catch { status('Перенесення ще не завершено. Дані гостя збережено.'); }
    }
    window.addEventListener('online',()=>flush().catch(()=>{}));
    window.addEventListener('focus',()=>flush().catch(()=>{}));
    window.setInterval?.(()=>{ if (!document.hidden) flush().catch(()=>{}); },45000);
  }
  return {open,flush,commit,migrate,guest,merge,legacy,importRoute,restoreRoute,empty,
          get current(){return current;}};
})();
