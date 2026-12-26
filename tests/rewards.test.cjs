const {test}=require('node:test');
const assert=require('node:assert/strict');
const L=require('../js/learning.js'),R=require('../js/rewards.js');
const at=date=>new Date(date+'T12:00:00').getTime();
function state(){const s=L.fresh();s.rewards=R.fresh();return s;}
function answers(id,ms=2000){return R.questions(R.course(id),()=>.5).map(q=>({...q,ok:true,ms}));}
test('correct answers earn points, speed and consecutive correctness add bounded bonuses',()=>{
 assert.equal(R.points(false,10,10).total,0);
 assert.equal(R.points(true,5000,1).total,1000);
 assert.equal(R.points(true,1000,1).total,1030);
 assert.equal(R.points(true,1000,9).total,1050);
 assert.ok(R.points(true,2000,3).total>R.points(true,4000,3).total);
 for(const c of R.courses)assert.ok(c.count*R.points(true,5000,1,c.count).total>(c.count-1)*R.points(true,1000,9,c.count).total);
});
test('challenge courses use their declared rows and the same unique questions on every run',()=>{
 for(const c of R.courses){
  const a=R.questions(c,()=>0),b=R.questions(c,()=>.999);
  assert.equal(a.length,c.count);assert.equal(new Set(a.map(q=>L.key(q.a,q.b))).size,c.count);
  assert.ok(a.every(q=>c.dans.includes(q.a)&&q.b>=1&&q.b<=9));
  assert.deepEqual(a.map(q=>L.key(q.a,q.b)).sort(),b.map(q=>L.key(q.a,q.b)).sort());
  assert.notDeepEqual(a,b);
 }
});
test('チャレンジは、コースの すべての段で くだりを終えると開く',()=>{
 const s=state();assert.equal(R.available(s,R.course('dan-2')),false);s.ordered=[2];s.descended=[2];
 assert.equal(R.available(s,R.course('dan-2')),true);assert.equal(R.available(s,R.course('pair-2')),false);
 s.ordered.push(3);s.descended.push(3);assert.equal(R.available(s,R.course('pair-2')),true);
});
test('high scores are separated by course and only complete exact courses can be recorded',()=>{
 const s=state();assert.equal(R.recordRun(s,'dan-2',answers('dan-2').slice(1)),null);
 const duplicate=answers('dan-2');duplicate[0]=duplicate[1];assert.equal(R.recordRun(s,'dan-2',duplicate),null);
 assert.equal(R.recordRun(s,'dan-3',answers('dan-2')),null);
 const first=R.recordRun(s,'dan-2',answers('dan-2',4000),'2026-09-29');assert.equal(first.first,true);
 const faster=R.recordRun(s,'dan-2',answers('dan-2',1000),'2026-09-30');assert.equal(faster.improved,true);
 const slower=R.recordRun(s,'dan-2',answers('dan-2',4500),'2026-10-01');assert.equal(slower.improved,false);
 assert.equal(s.rewards.bests['dan-2'].score,faster.current.score);assert.equal(s.rewards.bests['dan-2'].runs,3);
 assert.equal(s.rewards.bests['dan-3'],undefined);assert.deepEqual(s.problems,{});
});
test('a mistake resets the chain without taking previously earned score away',()=>{
 const s=state(),run=answers('dan-2',1000);run[3].ok=false;
 const r=R.recordRun(s,'dan-2',run,'2026-09-29');
 let expected=0,combo=0;for(const q of run){combo=q.ok?combo+1:0;expected+=R.points(q.ok,q.ms,combo).total;}
 assert.equal(r.current.score,expected);assert.equal(r.current.correct,8);
});
test('daily mission selection stays fixed across learning changes and reloads',()=>{
 const s=state(),date='2026-09-29';R.ensureDay(s,date);assert.deepEqual(s.rewards.days[date].missions,['play','play-three','round-correct']);
 s.problems['2x3']={lastAt:at('2026-09-28'),due:date};
 assert.deepEqual(R.ensureDay(s,date).missions,['play','play-three','round-correct']);
 s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);assert.deepEqual(R.ensureDay(s,date).missions,['play','play-three','round-correct']);
 assert.deepEqual(R.ensureDay(s,'2026-09-30').missions,['play','play-three','round-correct','review']);
});
test('daily flower is awarded once and survives the following day and reload',()=>{
 const s=state(),date='2026-09-29';R.ensureDay(s,date);
 for(let i=0;i<5;i++)R.event(s,date,{type:'answer',ok:true,roundCorrect:i+1});
 for(let i=0;i<2;i++)R.event(s,date,{type:'finish'});
 assert.equal(s.rewards.days[date].seal,false);
 const result=R.event(s,date,{type:'finish'});assert.equal(result.sealed,true);assert.equal(result.earned[0].id,'play-three');
 assert.equal(R.event(s,date,{type:'finish'}).sealed,false);
 R.ensureDay(s,'2026-10-01');s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);
 assert.equal(s.rewards.days[date].seal,true);assert.equal(s.rewards.days['2026-10-01'].seal,false);
});
test('review mission remembers its eligible questions after interruption or a wrong answer',()=>{
 const s=state(),date='2026-09-29';s.problems['2x3']={lastAt:at('2026-09-28'),due:date};
 const d=R.ensureDay(s,date);assert.deepEqual(d.reviewKeys,['2x3']);
 s.problems['2x3'].lastAt=at(date);s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);
 assert.deepEqual(R.ensureDay(s,date).reviewKeys,['2x3']);
 R.event(s,date,{type:'answer',ok:false});assert.equal(R.missions(s,date).find(m=>m.id==='review').done,false);
 R.event(s,date,{type:'recite',review:true});assert.equal(R.missions(s,date).find(m=>m.id==='review').done,true);
});
test('old learning days migrate to the calendar without inventing mission seals',()=>{
 const s=state();s.days['2026-08-12']={ms:123456,games:2,answers:18};s.rewards=R.restore(undefined,s);
 const d=R.calendar(s,2026,7).find(d=>d.number===12);assert.equal(d.played,true);assert.equal(d.games,2);assert.equal(d.seal,false);
 delete s.days['2026-08-12'];assert.equal(R.calendar(s,2026,7).find(d=>d.number===12).played,true);
});
test('opening the home or calendar does not count as playing and leap months are correct',()=>{
 const s=state();R.ensureDay(s,'2028-02-29');const month=R.calendar(s,2028,1);
 assert.equal(month.length,29);assert.equal(month[28].date,'2028-02-29');assert.ok(month.every(d=>!d.played));
 assert.equal(R.calendar(s,2026,1).length,28);
});
test('restoration rejects invalid record fields and keeps calendar retention bounded',()=>{
 const s=state();const raw={version:1,bests:{'dan-2':{date:'2026-09-29',count:9,score:Infinity,correct:100,answerMs:-1}},days:{'2026-02-31':{},'invalid':{seal:true}}};
 const r=R.restore(raw,s);assert.equal(r.bests['dan-2'].score,0);assert.equal(r.bests['dan-2'].correct,0);assert.equal(Object.keys(r.days).length,0);
 for(let i=0;i<800;i++)s.days[L.plusDays('2024-01-01',i)]={ms:1000,games:1,answers:1};R.syncCalendar(s);assert.equal(Object.keys(s.rewards.days).length,730);
});

test('the route preserves earned stars while showing the need for review',()=>{
 const s=state();s.problems['2x3']={mastered:true,repair:true,everReady:true};
 const r=R.route(s,2);assert.equal(r.mastered,1);assert.equal(r.repair,1);assert.equal(r.ready,1);
});

test('preferred rows start independently and a perfect scrambled row unlocks mixing without granting mastery',()=>{
 const s=state();s.tutorial=true;s.focusDan=7;
 assert.equal(R.plan(s).dan,7);s.introduced=[7];assert.equal(R.plan(s).kind,'ordered');s.ordered=[7];assert.equal(R.plan(s).kind,'descending');s.descended=[7];assert.equal(R.plan(s).courseId,'dan-7');
 const run=answers('dan-7');run[0].ok=false;R.recordRun(s,'dan-7',run);assert.deepEqual(R.cleared(s),[]);
 R.recordRun(s,'dan-7',answers('dan-7'));assert.deepEqual(R.cleared(s),[7]);assert.deepEqual([R.plan(s).kind,R.plan(s).dan,R.plan(s).next],['intro',8,true]);assert.deepEqual(s.problems,{});
 R.recordRun(s,'dan-3',answers('dan-3'));s.ordered.push(3);assert.equal(R.plan(s).kind,'mix');
});
test('arbitrary cleared rows produce ten unique balanced questions and preserve the selected set',()=>{
 const s=state();s.rewards.trail.cleared=[2,5,9];s.rewards.trail.selected=[5,9];
 const p=R.mixPlan(s,undefined,at('2026-09-29'),()=>.5);
 assert.deepEqual(p.dans,[5,9]);assert.equal(p.queue.length,10);assert.equal(new Set(p.queue.map(q=>L.key(q.a,q.b))).size,10);
 assert.equal(p.queue.filter(q=>q.a===5).length,5);assert.equal(R.mixPlan(s,[2,3]),null);
 s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);assert.deepEqual(R.selected(s),[5,9]);
});
test('mix progression requires a completed round and covers unseen questions before repeats',()=>{
 const s=state();s.rewards.trail.cleared=[2,7];let p=R.mixPlan(s);
 const run=p.queue.map(q=>({...q,ok:true,ms:1000}));
 assert.equal(R.finishMix(s,p,run.slice(1)),false);assert.equal(s.rewards.trail.rounds,0);
 run[0].ok=false;assert.equal(R.finishMix(s,p,run),true);assert.equal(s.rewards.trail.mixed.length,9);assert.equal(s.rewards.trail.rounds,1);
 const next=R.mixPlan(s);assert.ok(next.queue.some(q=>q.a===run[0].a&&q.b===run[0].b));
 R.finishMix(s,next,next.queue.map(q=>({...q,ok:true,ms:1000})));assert.equal(s.rewards.trail.mixed.length,18);
 assert.equal(R.finalReady(s),false);
});
test('all mixed coverage opens the final, with 45 correct required and no automatic mastery stars',()=>{
 const s=state();s.ordered=[2,3,4,5,6,7,8,9];s.rewards.trail.cleared=[...s.ordered];
 assert.equal(R.available(s,R.course('final')),false);
 s.rewards.trail.mixed=s.ordered.flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));
 assert.equal(R.available(s,R.course('final')),true);
 const run=answers('final');for(let i=0;i<6;i++)run[i].ok=false;R.recordRun(s,'final',run);assert.equal(s.rewards.trail.passed,false);
 run[5].ok=true;R.recordRun(s,'final',run);assert.equal(s.rewards.trail.passed,true);assert.deepEqual(s.problems,{});
 s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);assert.equal(s.rewards.trail.passed,true);assert.equal(R.finalReady(s),true);assert.equal(s.rewards.bests.final.correct,45);
});
test('existing daily-ready rows and perfect records carry into the new route',()=>{
 const s=state();for(let b=1;b<=9;b++)L.record(s,{a:8,b}).everReady=true;
 s.rewards=R.restore({version:1,bests:{'dan-3':{date:'2026-09-29',count:9,score:9300,correct:9,answerMs:12000}},days:{}},s);
 assert.deepEqual(R.cleared(s),[3,8]);assert.deepEqual(s.rewards.trail.mixed,[]);
});

test('eight-row mixing stays balanced and legacy cleared rows can unlock the final without ordered flags',()=>{
 const s=state();for(let a=2;a<=9;a++)for(let b=1;b<=9;b++)L.record(s,{a,b}).everReady=true;
 const p=R.mixPlan(s);assert.equal(new Set(p.queue.map(q=>q.a)).size,8);
 const sizes=p.dans.map(a=>p.queue.filter(q=>q.a===a).length);assert.ok(Math.max(...sizes)-Math.min(...sizes)<=1);
 s.rewards.trail.mixed=p.dans.flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));
 assert.equal(R.available(s,R.course('final')),true);
});


test('one and three finished rounds have independent milestones',()=>{
 const s=state(),date='2026-10-06';
 R.event(s,date,{type:'finish'});
 assert.equal(R.missions(s,date).find(m=>m.id==='play').done,true);
 assert.equal(R.missions(s,date).find(m=>m.id==='play-three').done,false);
 R.event(s,date,{type:'finish'});
 assert.equal(R.missions(s,date).find(m=>m.id==='play-three').done,false);
 R.event(s,date,{type:'finish'});
 assert.equal(R.missions(s,date).find(m=>m.id==='play-three').done,true);
});
test('three correct answers must come from one round, without requiring a streak',()=>{
 const s=state(),date='2026-10-06';
 for(let round=0;round<3;round++) {
  R.event(s,date,{type:'answer',ok:true,roundCorrect:1});
  R.event(s,date,{type:'answer',ok:false,roundCorrect:1});
  R.event(s,date,{type:'answer',ok:true,roundCorrect:2});
 }
 assert.equal(s.rewards.days[date].correct,6);
 assert.equal(R.missions(s,date).find(m=>m.id==='round-correct').done,false);
 R.event(s,date,{type:'answer',ok:false,roundCorrect:2});
 R.event(s,date,{type:'answer',ok:true,roundCorrect:3});
 assert.equal(R.missions(s,date).find(m=>m.id==='round-correct').done,false,'accuracy goal needs five in one round');
 R.event(s,date,{type:'answer',ok:true,roundCorrect:4});R.event(s,date,{type:'answer',ok:true,roundCorrect:5});
 assert.equal(R.missions(s,date).find(m=>m.id==='round-correct').done,true);
 s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);
 assert.equal(R.missions(s,date).find(m=>m.id==='round-correct').done,true);
 assert.equal(R.missions(s,'2026-10-07').find(m=>m.id==='round-correct').done,false);
});
test('legacy mission days keep flowers and completed rounds without inventing a round record',()=>{
 const s=state(),date='2026-10-06';
 s.rewards=R.restore({version:1,days:{[date]:{finished:3,correct:12,missions:['play','recite','correct'],reviewKeys:[],seal:true}}},s);
 const list=R.missions(s,date);
 assert.deepEqual(list.map(m=>m.id),['play','play-three','round-correct']);
 assert.equal(list[0].done,true);assert.equal(list[1].done,true);assert.equal(list[2].done,false);
 assert.equal(s.rewards.days[date].seal,true);
});
test('review is an additional fourth mission and is required for the daily flower',()=>{
 const s=state(),date='2026-10-06';s.problems['2x3']={lastAt:at('2026-10-05'),due:date};
 assert.equal(R.missions(s,date).length,4);
 for(let i=0;i<3;i++) R.event(s,date,{type:'finish'});
 R.event(s,date,{type:'answer',ok:true,roundCorrect:5});
 assert.equal(s.rewards.days[date].seal,false);
 const result=R.event(s,date,{type:'recite',review:true});assert.equal(result.sealed,true);
});
test('slow correct answers still clear a row and preserve their time after reload',()=>{
 const s=state();const run=R.recordRun(s,'dan-2',answers('dan-2',60000),'2026-10-06');
 assert.equal(run.current.correct,9);assert.equal(run.current.answerMs,540000);
 assert.deepEqual(R.cleared(s),[2]);
 s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);
 assert.equal(s.rewards.bests['dan-2'].answerMs,540000);
 assert.equal(s.rewards.bests['dan-2'].last.answerMs,540000);
 assert.equal(R.points(true,60000,1).speed,0);
});

test('81-question test covers all facts and requires all 81 correct in one complete run',()=>{
 const s=state(),c=R.course('all-81');
 assert.equal(c.pass,81);assert.equal(R.available(s,c),false);
 s.rewards.trail.cleared=[2,3,4,5,6,7,8,9];
 s.rewards.trail.mixed=s.rewards.trail.cleared.flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));
 assert.equal(R.available(s,c),true);
 const run=answers('all-81');
 assert.equal(new Set(run.map(q=>L.key(q.a,q.b))).size,81);
 for(let a=1;a<=9;a++)assert.equal(run.filter(q=>q.a===a).length,9);
 assert.equal(R.recordRun(s,c.id,run.slice(1)),null);assert.equal(s.rewards.trail.passedAll,false);
 run[0].ok=false;R.recordRun(s,c.id,run);assert.equal(s.rewards.trail.passedAll,false);
 run[0].ok=true;R.recordRun(s,c.id,run);assert.equal(s.rewards.trail.passedAll,true);
 assert.equal(s.rewards.trail.passed,false);assert.equal(s.rewards.bests.final,undefined);
 s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);
 assert.equal(s.rewards.trail.passedAll,true);assert.equal(s.rewards.bests[c.id].correct,81);
 assert.equal(s.rewards.bests[c.id].score,run.reduce((n,q,i)=>n+R.points(true,q.ms,i+1,81).total,0));
});
test('two-row courses contain ten balanced facts and retain old eighteen-question records separately',()=>{
 const s=state();
 for(const c of R.courses.filter(c=>c.id.startsWith('pair-'))){
  const run=R.questions(c);assert.equal(run.length,10);
  for(const a of c.dans)assert.equal(run.filter(q=>q.a===a).length,5);
 }
 s.rewards=R.restore({version:1,bests:{'pair-2':{date:'2026-10-06',count:18,score:18000,correct:18,answerMs:36000,runs:2}}},s);
 assert.equal(s.rewards.bests['pair-2'],undefined);assert.equal(s.rewards.legacyBests['pair-2'].score,18000);
 R.recordRun(s,'pair-2',answers('pair-2'));
 s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);
 assert.equal(s.rewards.bests['pair-2'].count,10);assert.equal(s.rewards.legacyBests['pair-2'].count,18);
});

test('records retain the selected answer time for the best and most recent run',()=>{
 const s=state();R.recordRun(s,'all-81',answers('all-81',1000),'2026-10-07','normal');
 R.recordRun(s,'all-81',answers('all-81',8000),'2026-10-07','easy');
 s.rewards=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);
 assert.equal(s.rewards.bests['all-81'].pace,'normal');assert.equal(s.rewards.bests['all-81'].last.pace,'easy');
});

test('after one finished mix a day, home moves on to the next uncleared row unless a row was cleared today',()=>{
 const s=state();s.tutorial=true;s.focusDan=4;s.introduced=[2,3,4];s.ordered=[2,3,4];s.rewards.trail.cleared=[2,3,4];s.rewards.trail.selected=[2,3,4];
 const today=at('2026-11-16'),date='2026-11-16';
 const first=R.plan(s,today);assert.equal(first.kind,'mix');
 assert.equal(R.finishMix(s,first,first.queue.map(q=>({...q,ok:true,ms:3000})),date),true);
 assert.equal(s.rewards.days[date].mixRounds,1);
 const next=R.plan(s,today);assert.deepEqual([next.kind,next.dan,next.next],['intro',5,true]);
 s.introduced.push(5);s.ordered.push(5);s.focusDan=5;
 R.recordRun(s,'dan-5',answers('dan-5'),date);
 assert.equal(s.rewards.days[date].danClears,1);assert.deepEqual(R.selected(s),[2,3,4,5]);
 assert.equal(R.plan(s,today).kind,'mix');
 assert.equal(R.plan(s,at('2026-11-17')).kind,'mix');
 const restored=R.restore(JSON.parse(JSON.stringify(s.rewards)),s);
 assert.equal(restored.days[date].mixRounds,1);assert.equal(restored.days[date].danClears,1);
 assert.equal(R.nextDan(s,9),6);
 for(let a=2;a<=9;a++)if(!s.rewards.trail.cleared.includes(a))s.rewards.trail.cleared.push(a);
 assert.equal(R.nextDan(s,5),null);assert.equal(R.plan(s,today).kind,'mix');
});
test('round length estimates come from recent real play and wait for enough history',()=>{
 const s=state(),now=at('2026-11-16');
 assert.equal(R.estimate(s,{count:10},now),null);
 s.days['2026-11-15']={ms:660000,games:3,answers:30};
 assert.deepEqual(R.estimate(s,{count:10},now),[3,4]);
 s.days['2026-10-01']={ms:6000000,games:3,answers:30};
 assert.deepEqual(R.estimate(s,{count:10},now),[3,4]);
 s.days['2026-11-14']={ms:180000,games:3,answers:30};
 assert.deepEqual(R.estimate(s,{count:10},now),[2,3]);
});
test('まちがえて練習中に戻った問題は、期限の来たほかの問題より先に次の混合10問に入る',()=>{
 const s=state();s.rewards.trail.cleared=[2,3,4,5,7];s.rewards.trail.selected=[2,3,4,5,7];
 const now=at('2026-11-27'),past=at('2026-11-20');
 for(const a of [2,3,4,5,7])for(let b=1;b<=9;b++){
  const id=L.key(a,b);s.rewards.trail.mixed.push(id);
  Object.assign(L.record(s,{a,b}),{attempts:5,correct:5,stage:2,everReady:true,due:'2026-11-23',lastAt:past,lastSerial:0,gap:5,history:[{at:past,ok:true,ms:5000,kind:'random'}]});
 }
 s.serial=100;
 Object.assign(L.record(s,{a:3,b:7}),{stage:0,hits:0,due:'2026-11-27',lastAt:now-600000,lastSerial:90,gap:3,history:[{at:now-600000,ok:false,ms:5000,kind:'random'}]});
 for(let i=0;i<5;i++)assert.ok(R.mixPlan(s,undefined,now,Math.random).queue.some(q=>q.a===3&&q.b===7));
});
test('ヒントで答えた★の問題は、期限の来たほかの問題より先に次の混合10問に入る',()=>{
 const s=state();s.rewards.trail.cleared=[2,3,4,5,7];s.rewards.trail.selected=[2,3,4,5,7];
 const now=at('2026-11-27'),past=at('2026-11-20');
 for(const a of [2,3,4,5,7])for(let b=1;b<=9;b++){
  const id=L.key(a,b);s.rewards.trail.mixed.push(id);
  Object.assign(L.record(s,{a,b}),{attempts:5,correct:5,stage:2,everReady:true,due:'2026-11-23',lastAt:past,lastSerial:0,gap:5,history:[{at:past,ok:true,ms:5000,kind:'random'}]});
 }
 s.serial=100;
 Object.assign(L.record(s,{a:3,b:8}),{due:'2026-11-30',lastAt:now-600000,lastSerial:90,history:[{at:past,ok:true,ms:5000,kind:'random'},{at:now-600000,ok:true,ms:9000,kind:'hint'}]});
 for(let i=0;i<5;i++)assert.ok(R.mixPlan(s,undefined,now,Math.random).queue.some(q=>q.a===3&&q.b===8));
});
test('ヒントの あとに じぶんで答えた問題は、ヒントの問題として先に出さない',()=>{
 const s=state();s.rewards.trail.cleared=[2,3];
 const now=at('2026-11-27'),past=at('2026-11-20');
 for(const a of [2,3])for(let b=1;b<=9;b++){
  s.rewards.trail.mixed.push(L.key(a,b));
  Object.assign(L.record(s,{a,b}),{attempts:5,correct:5,stage:2,everReady:true,due:'2026-11-23',lastAt:past,lastSerial:0,gap:5,history:[{at:past,ok:true,ms:5000,kind:'random'}]});
 }
 s.serial=100;
 Object.assign(L.record(s,{a:3,b:8}),{due:'2026-11-30',lastAt:now-600000,lastSerial:90,history:[{at:past,ok:true,ms:9000,kind:'hint'},{at:now-600000,ok:true,ms:5000,kind:'random'}]});
 const p=R.mixPlan(s,undefined,now,()=>.5);
 assert.equal(p.queue.filter(q=>q.a===3&&q.b===8).length,0);
});
test('のぼりを終えて まだクリアしていない段は、つぎに くだりを出す',()=>{
 const s=state();s.tutorial=true;s.focusDan=4;s.introduced=[4];s.ordered=[4];
 assert.deepEqual([R.plan(s).kind,R.plan(s).dan],['descending',4]);
});
test('くだりより前にクリアした段は クリアのまま残り、ホームは くだりを求めない',()=>{
 const s=state();s.tutorial=true;s.focusDan=2;s.introduced=[2,3];s.ordered=[2,3];s.rewards.trail.cleared=[2,3];
 assert.deepEqual(R.cleared(s),[2,3]);assert.equal(R.plan(s).kind,'mix');
});
test('くだりより前にクリアした段を カードから選ぶと、くだりを出す',()=>{
 const s=state();s.tutorial=true;s.introduced=[2];s.ordered=[2];s.rewards.trail.cleared=[2];
 assert.equal(R.rowPlan(s,2).kind,'descending');
});
test('段の記録は、くだりを終えたかを返す',()=>{
 const s=state();s.descended=[5];
 assert.deepEqual([R.route(s,5).descended,R.route(s,6).descended],[true,false]);
});
test('のぼりだけを終えた段の チャレンジは開かず、くだりを飛ばして段のクリアにならない',()=>{
 const s=state();s.tutorial=true;s.introduced=[4];s.ordered=[4];
 assert.equal(R.available(s,R.course('dan-4')),false);
});
test('くだりより前にクリアした段の チャレンジは、くだりをしていなくても開いたまま',()=>{
 const s=state();s.introduced=[4];s.ordered=[4];s.rewards.trail.cleared=[4];
 assert.equal(R.available(s,R.course('dan-4')),true);
});
function testReady(){const s=state();s.tutorial=true;s.focusDan=9;s.introduced=[2,3,4,5,6,7,8,9];s.ordered=[...s.introduced];s.descended=[...s.introduced];s.rewards.trail.cleared=[...s.introduced];s.rewards.trail.mixed=s.introduced.flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));return s;}
test('テストが開いた日でも、その日の はじめは まぜてで おさらいする',()=>{
 const s=testReady();
 assert.equal(R.plan(s,at('2026-10-01')).kind,'mix');
});
test('テストが開いていて その日に まぜてを1回したら、50問テストを おすすめにする',()=>{
 const s=testReady();R.ensureDay(s,'2026-10-01').mixRounds=1;
 const p=R.plan(s,at('2026-10-01'));
 assert.deepEqual([p.courseId,p.count,p.test,p.queue.length],['final',50,true,50]);
});
test('50問テストを その日に受けたら、その日は もう テストを おすすめにしない',()=>{
 const s=testReady();R.ensureDay(s,'2026-10-01').mixRounds=1;s.rewards.bests.final={score:1,correct:40,count:50,last:{date:'2026-10-01'}};
 assert.equal(R.plan(s,at('2026-10-01')).kind,'mix');
});
test('50問テストに合格したら、つぎは81問テストを おすすめにする',()=>{
 const s=testReady();R.ensureDay(s,'2026-10-02').mixRounds=1;s.rewards.trail.passed=true;s.rewards.bests.final={score:1,correct:46,count:50,last:{date:'2026-10-01'}};
 assert.equal(R.plan(s,at('2026-10-02')).courseId,'all-81');
});
test('50問と81問の両方に合格したら、テストを おすすめにしない',()=>{
 const s=testReady();R.ensureDay(s,'2026-10-02').mixRounds=1;s.rewards.trail.passed=true;s.rewards.trail.passedAll=true;
 assert.equal(R.plan(s,at('2026-10-02')).kind,'mix');
});
test('50問テストに合格した日は、続けて81問テストを おすすめにしない',()=>{
 const s=testReady();R.ensureDay(s,'2026-10-01').mixRounds=1;s.rewards.trail.passed=true;s.rewards.bests.final={score:1,correct:46,count:50,last:{date:'2026-10-01'}};
 assert.equal(R.plan(s,at('2026-10-01')).kind,'mix');
});
function reviewedToday(s,date){for(const a of s.introduced)for(let b=1;b<=9;b++){const r=L.record(s,{a,b});Object.assign(r,{attempts:2,correct:2,stage:2,hits:2,everReady:true,lastReview:date,due:L.plusDays(date,3)});}}
test('まぜてで きょう進められる問題が無ければ、チャレンジを すすめる',()=>{
 const s=testReady();s.rewards.trail.passed=true;s.rewards.trail.passedAll=true;reviewedToday(s,'2026-10-01');
 const p=R.plan(s,at('2026-10-01'));
 assert.deepEqual([p.kind,p.rest,p.courseId.startsWith('dan-')||p.courseId.startsWith('pair-')],['challenge',true,true]);
});
test('期限の来た確かめが1問でもあれば、まぜてを すすめる',()=>{
 const s=testReady();s.rewards.trail.passed=true;s.rewards.trail.passedAll=true;reviewedToday(s,'2026-10-01');L.record(s,{a:7,b:8}).due='2026-10-01';L.record(s,{a:7,b:8}).lastReview='2026-09-28';
 assert.equal(R.plan(s,at('2026-10-01')).kind,'mix');
});
test('まぜてで まだ正解していない種類があれば、まぜてを すすめる',()=>{
 const s=testReady();reviewedToday(s,'2026-10-01');s.rewards.trail.mixed=s.rewards.trail.mixed.filter(id=>id!=='9x9');
 assert.equal(R.plan(s,at('2026-10-01')).kind,'mix');
});
test('きょうの確かめが終わった日の チャレンジは、きょう遊んだコースを選ばない',()=>{
 const s=testReady();s.rewards.trail.passed=true;s.rewards.trail.passedAll=true;reviewedToday(s,'2026-10-01');
 s.rewards.bests['dan-2']={score:1,correct:9,count:9,last:{date:'2026-10-01'}};
 assert.notEqual(R.plan(s,at('2026-10-01')).courseId,'dan-2');
});
test('きょうの確かめが終わり、チャレンジも ぜんぶ きょう遊んだら、まぜてを すすめる',()=>{
 const s=testReady();s.rewards.trail.passed=true;s.rewards.trail.passedAll=true;reviewedToday(s,'2026-10-01');
 for(const c of R.courses.filter(c=>!c.test))s.rewards.bests[c.id]={score:1,correct:1,count:c.count,last:{date:'2026-10-01'}};
 assert.equal(R.plan(s,at('2026-10-01')).kind,'mix');
});
test('きょうの確かめが終わっていて まだクリアしていない段があれば、チャレンジより先に その段を すすめる',()=>{
 const s=state();s.tutorial=true;s.focusDan=2;s.introduced=[2,3];s.ordered=[2,3];s.descended=[2,3];s.rewards.trail.cleared=[2,3];
 s.rewards.trail.mixed=[2,3].flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));reviewedToday(s,'2026-10-01');
 assert.deepEqual([R.plan(s,at('2026-10-01')).kind,R.plan(s,at('2026-10-01')).dan],['intro',4]);
});
test('きょう段をクリアし 確かめも済んだ日は、新しい段ではなく チャレンジを すすめる',()=>{
 const s=state();s.tutorial=true;s.focusDan=2;s.introduced=[2,3];s.ordered=[2,3];s.descended=[2,3];s.rewards.trail.cleared=[2,3];
 s.rewards.trail.mixed=[2,3].flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));reviewedToday(s,'2026-10-01');R.ensureDay(s,'2026-10-01').danClears=1;
 const p=R.plan(s,at('2026-10-01'));
 assert.deepEqual([p.kind,p.rest],['challenge',true]);
});
test('まぜてに選んだ段の確かめが終わり、選んでいない段に確かめが残っていたら、その段を加えた まぜてを すすめる',()=>{
 const s=testReady();s.rewards.trail.passed=true;s.rewards.trail.passedAll=true;reviewedToday(s,'2026-10-01');s.rewards.trail.selected=[2,3];
 Object.assign(L.record(s,{a:7,b:8}),{due:'2026-10-01',lastReview:'2026-09-28'});
 const p=R.plan(s,at('2026-10-01'));
 assert.deepEqual([p.kind,p.others,p.dans],['mix',true,[2,3,7]]);
 assert.deepEqual(s.rewards.trail.selected,[2,3]);
});
test('まぜてに選んだ段にも 選んでいない段にも確かめが無ければ、これまでどおり チャレンジを すすめる',()=>{
 const s=testReady();s.rewards.trail.passed=true;s.rewards.trail.passedAll=true;reviewedToday(s,'2026-10-01');s.rewards.trail.selected=[2,3];
 const p=R.plan(s,at('2026-10-01'));
 assert.deepEqual([p.kind,p.rest],['challenge',true]);
});
test('まぜてに選んだ段に確かめが残っていれば、選んだ段だけの まぜてを すすめる',()=>{
 const s=testReady();s.rewards.trail.passed=true;s.rewards.trail.passedAll=true;reviewedToday(s,'2026-10-01');s.rewards.trail.selected=[2,3];
 for(const id of ['2x4','7x8'])Object.assign(s.problems[id],{due:'2026-10-01',lastReview:'2026-09-28'});
 const p=R.plan(s,at('2026-10-01'));
 assert.deepEqual([p.kind,p.others,p.dans],['mix',undefined,[2,3]]);
});
test('段を加えた まぜては、そのまま まぜての記録になる',()=>{
 const s=testReady();reviewedToday(s,'2026-10-01');s.rewards.trail.selected=[2,3];
 Object.assign(L.record(s,{a:7,b:8}),{due:'2026-10-01',lastReview:'2026-09-28'});
 const p=R.plan(s,at('2026-10-01'));
 assert.equal(R.finishMix(s,p,p.queue.map(q=>({...q,ok:true,ms:2000})),'2026-10-01'),true);
});
function rowFailing(){const s=state();s.tutorial=true;s.focusDan=4;s.introduced=[2,3,4];s.ordered=[2,3,4];s.descended=[2,3,4];s.rewards.trail.cleared=[2,3];return s;}
const dan4=s=>R.rowPlan(s,4);
test('最後まで遊んだラウンドは、落とした ばらばらなら段の番号、それ以外は 0 として その日の記録に残る',()=>{
 const s=rowFailing();
 R.noteRound(s,dan4(s),8,'2026-10-01');R.noteRound(s,dan4(s),9,'2026-10-01');R.noteRound(s,{kind:'mix',dans:[2,3],count:10},3,'2026-10-01');
 assert.deepEqual(s.rewards.days['2026-10-01'].rowMisses,[4,0,0]);
});
test('同じ段の ばらばらを続けて2回 落とすと、ほかのラウンドを1回 するまで休む',()=>{
 const s=rowFailing(),now=at('2026-10-01');
 R.noteRound(s,dan4(s),8,'2026-10-01');
 assert.equal(R.rowRest(s,4,now),null);
 R.noteRound(s,dan4(s),7,'2026-10-01');
 assert.equal(R.rowRest(s,4,now),'later');
 R.noteRound(s,{kind:'mix',dans:[2,3],count:10},10,'2026-10-01');
 assert.equal(R.rowRest(s,4,now),null);
});
test('同じ段の ばらばらを1日に4回 落とすと、その日は もう すすめない',()=>{
 const s=rowFailing(),now=at('2026-10-01');
 for(let i=0;i<4;i++){R.noteRound(s,dan4(s),8,'2026-10-01');R.noteRound(s,{kind:'mix',dans:[2,3],count:10},10,'2026-10-01');}
 assert.equal(R.rowRest(s,4,now),'tomorrow');
 assert.equal(R.rowRest(s,4,at('2026-10-02')),null);
});
test('ばらばらを休む段の代わりに、まぜてを すすめ、終えたら また その段の ばらばらを すすめる',()=>{
 const s=rowFailing(),now=at('2026-10-01');
 R.noteRound(s,dan4(s),8,'2026-10-01');R.noteRound(s,dan4(s),8,'2026-10-01');
 const p=R.plan(s,now);
 assert.deepEqual([p.kind,p.detour,p.detourUntil],['mix',4,'later']);
 R.noteRound(s,p,10,'2026-10-01');
 assert.equal(R.plan(s,now).courseId,'dan-4');
});
test('その日は休む段の代わりの チャレンジには、その段を含むコースを選ばない',()=>{
 const s=rowFailing(),now=at('2026-10-01');s.rewards.trail.mixed=[2,3].flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));
 s.introduced=[2,3];reviewedToday(s,'2026-10-01');s.introduced=[2,3,4];
 for(let i=0;i<4;i++){R.noteRound(s,dan4(s),8,'2026-10-01');R.noteRound(s,{kind:'mix',dans:[2,3],count:10},10,'2026-10-01');}
 const p=R.plan(s,now);
 assert.deepEqual([p.kind,p.detour,p.detourUntil],['challenge',4,'tomorrow']);
 assert.ok(!p.dans.includes(4),p.courseId);
});
test('クリアした段が無いときは、その段の くだりを1回はさんでから ばらばらに もどる',()=>{
 const s=state(),now=at('2026-10-01');s.tutorial=true;s.introduced=[2];s.ordered=[2];s.descended=[2];
 const row=R.rowPlan(s,2);
 R.noteRound(s,row,8,'2026-10-01');R.noteRound(s,row,8,'2026-10-01');
 const p=R.plan(s,now);
 assert.deepEqual([p.kind,p.dan,p.detour],['descending',2,2]);
 R.noteRound(s,p,9,'2026-10-01');
 assert.equal(R.plan(s,now).courseId,'dan-2');
});
test('ばらばらの記録は、保存データから読み直すとき 段の番号と 0 だけを残す',()=>{
 const s=rowFailing();R.noteRound(s,dan4(s),8,'2026-10-01');
 const raw=JSON.parse(JSON.stringify(s.rewards));raw.days['2026-10-01'].rowMisses.push(1,10,'4',null,0);
 assert.deepEqual(R.restore(raw).days['2026-10-01'].rowMisses,[4,0]);
 delete raw.days['2026-10-01'].rowMisses;
 assert.deepEqual(R.restore(raw).days['2026-10-01'].rowMisses,[]);
});
test('まぜてで まちがえた問題は、同じラウンドの おわりの方で もういちど出す（3問以上あけ、10問のまま、2問まで）', () => {
 const queue = Array.from({ length: 10 }, (_, i) => ({ a: 2 + (i % 2), b: 1 + Math.floor(i / 2) }));
 const mix = { kind: 'mix', count: 10, queue };
 assert.equal(R.retrySlot(mix, 0, queue[0], []), 9);
 assert.equal(R.retrySlot(mix, 2, queue[2], [9]), 8);
 assert.equal(R.retrySlot(mix, 3, queue[3], [9, 8]), -1, 'at most two retries in a round');
 assert.equal(R.retrySlot(mix, 5, queue[5], []), 9);
 assert.equal(R.retrySlot(mix, 6, queue[6], []), -1, 'fewer than three questions left in between');
 assert.equal(R.retrySlot(mix, 1, queue[9], []), -1, 'already coming later');
 assert.equal(R.retrySlot({ kind: 'challenge', count: 9, queue: queue.slice(0, 9) }, 0, queue[0], []), -1, 'a row test and score courses keep their fixed questions');
});
test('まちがえた問題を同じ回に出し直した まぜても、1回として記録する',()=>{
 const s=state();Object.assign(s,{tutorial:true,introduced:[2,3],ordered:[2,3],descended:[2,3]});s.rewards.trail.cleared=[2,3];
 const date='2026-12-24',p=R.mixPlan(s,[2,3],at(date),()=>.5),missed=p.queue[2];
 const slot=R.retrySlot(p,2,missed,[]);p.queue[slot]={...missed};
 const run=p.queue.map((q,i)=>({...q,ok:i!==2,ms:2000}));
 assert.equal(R.finishMix(s,p,run,date),true);
 assert.equal(s.rewards.trail.rounds,1);assert.equal(s.rewards.days[date].mixRounds,1);
 assert.equal(s.rewards.trail.mixed.length,9);assert.ok(s.rewards.trail.mixed.includes(L.key(missed.a,missed.b)),'the retry was right');
 assert.equal(R.plan(s,at(date)).next,true,'the home card moves on to a new row');
});
test('出し直しでない同じ問題が まざった まぜては記録しない',()=>{
 const s=state();s.rewards.trail.cleared=[2,3];
 const p=R.mixPlan(s,[2,3],at('2026-12-24'),()=>.5);p.queue[9]={...p.queue[2]};
 assert.equal(R.finishMix(s,p,p.queue.map(q=>({...q,ok:true,ms:2000}))),false);
});
test('ばらばらの とちゅうで 9問とも ★1になっても、その日の 新しいクリアに数える',()=>{
 const s=state();Object.assign(s,{tutorial:true,introduced:[2,3,4],ordered:[2,3,4],descended:[2,3,4]});s.rewards.trail.cleared=[2,3];L.chooseDan(s,4);
 const date='2026-12-24';
 for(let b=1;b<=9;b++)L.submit(s,{a:4,b},true,at('2026-12-23')+b*5000,5000,'ordered');
 const run=answers('dan-4');run.forEach((q,i)=>L.submit(s,q,true,at(date)+i*5000,2000));
 assert.equal(R.route(s,4).ready,9);
 R.recordRun(s,'dan-4',run,date);assert.equal(s.rewards.days[date].danClears,1);
 const p=R.mixPlan(s,undefined,at(date));R.finishMix(s,p,p.queue.map(q=>({...q,ok:true,ms:2000})),date);
 assert.equal(R.plan(s,at(date)).kind,'mix','no second new row on the day a row was cleared');
});
test('9問とも ★1に なって クリアした段も、その日の 新しいクリアに数える',()=>{
 const s=state();Object.assign(s,{tutorial:true,introduced:[2],ordered:[2],descended:[2]});
 const date='2026-12-24',run=answers('dan-2');
 for(const q of run)Object.assign(L.record(s,q),{attempts:2,correct:2,stage:1,hits:2,everReady:true,lastReview:date,today:date});
 run[0].ok=false;R.recordRun(s,'dan-2',run,date);
 assert.deepEqual(R.cleared(s),[2]);assert.equal(s.rewards.days[date].danClears,1);
 const old=state();
 for(const q of run)Object.assign(L.record(old,q),{attempts:2,correct:2,stage:2,hits:2,everReady:true,lastReview:'2026-12-20',today:'2026-12-20'});
 R.recordRun(old,'dan-2',answers('dan-2'),date);assert.equal(old.rewards.days[date]?.danClears||0,0,'a row cleared on an earlier day is not new');
});

test('new-row wait is shown only when a clear today defers another row',()=>{
 const s=state(),date='2026-12-24',now=at(date);
 Object.assign(s,{tutorial:true,focusDan:3,introduced:[2,3],ordered:[2,3],descended:[2,3]});
 s.rewards.trail.cleared=[2,3];s.rewards.trail.mixed=[2,3].flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));
 assert.equal(R.plan(s,now).nextTomorrow,undefined,'a regular first mix does not say tomorrow');
 R.ensureDay(s,date).danClears=1;
 assert.deepEqual([R.plan(s,now).kind,R.plan(s,now).nextTomorrow],['mix',true]);
 reviewedToday(s,date);
 const rest=R.plan(s,now);
 assert.deepEqual([rest.kind,rest.rest,rest.nextTomorrow],['challenge',true,true]);
 assert.equal(R.plan(s,at('2026-12-25')).nextTomorrow,undefined,'the wait ends tomorrow');
 s.focusDan=4;
 assert.equal(R.plan(s,now).nextTomorrow,undefined,'a row chosen by the player is not blocked');
 s.focusDan=2;s.rewards.trail.cleared=[2];s.problems={};
 assert.deepEqual([R.plan(s,now).next,R.plan(s,now).nextTomorrow],[true,undefined],'first clear still recommends a row');
 const full=testReady();R.ensureDay(full,date).danClears=1;
 assert.equal(R.plan(full,now).nextTomorrow,undefined,'there is no further row when all are cleared');
 assert.equal(R.plan(state(),now).nextTomorrow,undefined,'tutorial is not subject to the wait');
});
test('mix result continuation uses the same next row, mix, test, and challenge as home',()=>{
 const s=state(),date='2026-12-24',now=at(date);
 Object.assign(s,{tutorial:true,focusDan:3,introduced:[2,3],ordered:[2,3],descended:[2,3]});
 s.rewards.trail.cleared=[2,3];const prior=R.mixPlan(s,[2,3],now);
 const shape=p=>[p.kind,p.dan,p.courseId,p.dans,p.next,p.detour,p.others,p.rest,p.test];
 const check=(x,label)=>{const c=R.continuation(x,prior,now);assert.equal(c.label,label);assert.deepEqual(shape(c.plan),shape(R.plan(x,now)));return c.plan;};
 assert.equal(check(s,'つぎの 10もん →').kind,'mix');
 R.ensureDay(s,date).mixRounds=1;
 assert.equal(check(s,'つぎの だんへ →').dan,4);
 R.ensureDay(s,date).danClears=1;
 s.rewards.trail.mixed=[2,3].flatMap(a=>Array.from({length:9},(_,i)=>L.key(a,i+1)));reviewedToday(s,date);
 assert.equal(check(s,'つぎの れんしゅう →').rest,true);
 s.focusDan=4;s.introduced.push(4);s.ordered.push(4);
 assert.equal(check(s,'つぎの れんしゅう →').kind,'descending');
 s.descended.push(4);R.ensureDay(s,date).rowMisses=[4,4];
 const restDetour=check(s,'つぎの れんしゅう →');assert.equal(restDetour.detour,4);
 Object.assign(L.record(s,{a:2,b:1}),{due:date,lastReview:'2026-12-21'});
 const detour=check(s,'つぎの 10もん →');assert.equal(detour.detour,4);
 const full=testReady();R.ensureDay(full,date).mixRounds=1;
 assert.equal(check(full,'つぎの れんしゅう →').courseId,'final');
 full.rewards.trail.passed=true;
 assert.equal(check(full,'つぎの れんしゅう →').courseId,'all-81');
 full.rewards.trail.passedAll=true;reviewedToday(full,date);full.rewards.trail.selected=[2,3];
 Object.assign(L.record(full,{a:7,b:8}),{due:date,lastReview:'2026-12-21'});
 assert.deepEqual(check(full,'つぎの 10もん →').dans,[2,3,7]);
 assert.deepEqual(full.rewards.trail.selected,[2,3],'temporary wider mix does not change the selection');
});
test('picked challenge and manual rounds retain their existing continuation',()=>{
 const s=state(),now=at('2026-12-24');
 assert.deepEqual(R.continuation(s,{kind:'challenge',picked:true},now),{label:'だんを えらぶ →',plan:{kind:'route'}});
 const manual={kind:'manual',dans:[8],count:10};
 assert.equal(R.continuation(s,manual,now).plan,manual);
 assert.equal(R.continuation(s,manual,now).label,'つぎの れんしゅう →');
});
