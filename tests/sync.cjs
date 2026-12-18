'use strict';
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');

function storage() {
  const values = new Map();
  return {get length(){return values.size;},key:i=>[...values.keys()][i],
    setItem:(k,v)=>values.set(k,v),getItem:k=>values.get(k)??null,removeItem:k=>values.delete(k)};
}
const localStorage=storage(), prefix='oqaats:v1:';
const cloud=new Map();
let offline=false, conflict=false;
function browser(id) {
  const ctx=vm.createContext({
    accountUser:{id,email:id+'@example.com',user_metadata:{}},accountWords:new Map(),accountTargets:null,
    navigator:{},localStorage,sessionStorage:storage(),authReady:Promise.resolve(),accountReady:Promise.resolve(),
    window:{addEventListener(){},setTimeout(){}},document:{getElementById(){},querySelector(){},addEventListener(){}},
    fetch:async path=>({ok:true,json:async()=>JSON.parse(fs.readFileSync(path.split('?')[0],'utf8'))}),
    accountRpc:async(name,params)=>{
      assert.equal(name,'movastep_sync');
      assert.equal(params.p_account,id);
      assert.equal(params.p_course,'de');
      if(offline) throw Error('offline');
      const current=cloud.get(id) || {revision:0,legacy:{words:{}}};
      let accepted=false;
      if(params.p_document) {
        if(conflict) {
          current.document.progress.phases['B1-3']=3;
          current.document.preferences.displayName='Mia';
          current.revision++;
          conflict=false;
        }
        if(params.p_revision===current.revision) {
          current.revision++;
          current.document=structuredClone(params.p_document);
          cloud.set(id,current);
          accepted=true;
        }
      }
      return structuredClone({...current,accepted});
    }
  });
  for (const file of ['sync','progress','course','topics']) vm.runInContext(fs.readFileSync('js/'+file+'.js','utf8'),ctx);
  return vm.runInContext('({syncCourse,topics,course,saveAttempt,readWord,saveTargets})',ctx);
}
(async()=>{
  const put=(k,v)=>localStorage.setItem(prefix+k,JSON.stringify(v));
  put('targets',{guided:4,recall:5});
  put('course_level','A2');
  put('guest-groups',{A2:'A2-3'});
  put('a1_topics_v1',{version:2,A1:[[20001,31,0,0]],tracks:{A2:{steps:'6',day:20001,partial:{}}}});
  put('reader:guest:A1:0',{passed:['101','111']});
  put('word:hallo',{stage:'learned',streak:0,reviewStep:2,reviewDueAt:'2026-12-19T12:00:00+00:00'});
  const a=browser('ada');
  await a.syncCourse.open();
  const path = '../iOS/App/Resources/de-uk.json';
  const course = fs.existsSync(__dirname+'/'+path) ? require(path) : {levels:[]};
  for(const level of course.levels) {
    const lessons=a.topics.path(level.id).lessons;
    for(const group of level.groups) for(const lesson of group.lessons) {
      const row=lessons[Number(lesson.id.split('-')[1])];
      assert.deepEqual([...row.ids],lesson.cards.map(card=>card.id),lesson.id);
    }
  }
  offline=true;
  await assert.rejects(a.syncCourse.migrate());
  assert.ok(localStorage.getItem(prefix+'word:hallo'));
  assert.equal(a.syncCourse.current.progress.phases['A2-3'],3);
  assert.equal(a.syncCourse.current.progress.readPasses['A1-0'],2);
  assert.equal(a.syncCourse.current.preferences.guided,4);
  offline=false;
  await a.syncCourse.migrate();
  assert.equal(localStorage.getItem(prefix+'word:hallo'),null);
  const remote=()=>cloud.get('ada').document;
  assert.equal(remote().progress.groups.A2,'A2-3');
  assert.equal(remote().progress.words.hallo.interval,2);
  assert.equal(remote().progress.words.hallo.due,Date.parse('2026-12-19T12:00:00Z'));
  assert.equal(a.topics.completed('A2',3),3);
  conflict=true;
  await a.topics.complete({level:'A1',index:0,phase:1});
  await a.syncCourse.flush();
  assert.equal(remote().progress.phases['A1-0'],2);
  assert.equal(remote().progress.readPasses['A1-0'],undefined);
  assert.equal(remote().progress.phases['B1-3'],3);
  assert.equal(remote().preferences.displayName,'Mia');
  offline=true;
  await a.saveAttempt('ich-heisse','guided',true);
  await a.saveTargets({guided:5,recall:6});
  assert.equal(a.readWord('ich-heisse').streak,1);
  const restarted=browser('ada');
  await restarted.syncCourse.open();
  offline=false;
  await restarted.syncCourse.flush();
  assert.equal(remote().progress.words['ich-heisse'].streak,1);
  assert.equal(remote().preferences.recall,6);
  const b=browser('bob');
  await b.syncCourse.open();
  assert.equal(b.readWord('ich-heisse').streak,0);
  assert.equal(b.topics.completed('A1',0),0);
  put('course_level','A1');
  put('word:test',{stage:'guided',streak:3});
  localStorage.setItem(prefix+'transfer','bob@example.com');
  await browser('bob').syncCourse.open();
  assert.equal(cloud.get('bob').document.progress.words.test.streak,3);
  assert.equal(remote().progress.words.test,undefined);
  assert.equal(localStorage.getItem(prefix+'transfer'),null);
  console.log('Sync passed: course IDs, guest, retry, conflicts, offline, isolation, signup');
})().catch(err=>{console.error(err);process.exitCode=1;});
