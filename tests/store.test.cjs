const {test}=require('node:test');
const assert=require('node:assert/strict');
const vm=require('node:vm'),fs=require('node:fs');
const L=require('../js/learning.js'),R=require('../js/rewards.js');
function setup(idle=true){
 const pending=new Map();let serial=0,writes=0,saved=null,fail=false;
 const schedule=fn=>{const id=++serial;pending.set(id,fn);return id;};
 const window={matchMedia:()=>({matches:false})};
 if(idle){window.requestIdleCallback=schedule;window.cancelIdleCallback=id=>pending.delete(id);}
 const context={window,KukuLearning:L,KukuRewards:R,localStorage:{getItem:()=>saved,setItem(key,value){if(fail)throw Error('quota');writes++;saved=value;}},setTimeout:schedule,clearTimeout:id=>pending.delete(id)};
 vm.runInNewContext(fs.readFileSync(require.resolve('../js/store.js'),'utf8'),context);
 return {store:window.KukuStore,pending,flush(){for(const [id,fn] of [...pending]){pending.delete(id);fn();}},get writes(){return writes;},get saved(){return JSON.parse(saved);},fail(){fail=true;}};
}
test('answer saves are coalesced outside input handling and persist the latest state',()=>{
 const s=setup();let notified=0;s.store.queueSave(()=>notified++);s.store.state.focusDan=7;s.store.queueSave();
 assert.equal(s.writes,0);assert.equal(s.pending.size,1);s.flush();assert.equal(s.writes,1);assert.equal(s.saved.focusDan,7);assert.equal(notified,1);
});
test('explicit pause or page-exit save flushes current progress and cancels the pending save',()=>{
 const s=setup();s.store.queueSave();s.store.state.focusDan=8;s.store.save();
 assert.equal(s.saved.focusDan,8);assert.equal(s.pending.size,0);s.flush();assert.equal(s.writes,1);
});
test('the delayed-save fallback works without idle callbacks and reports storage failure',()=>{
 const s=setup(false);s.store.state.focusDan=7;let notified=false;s.store.queueSave(()=>notified=true);assert.equal(s.writes,0);s.fail();s.flush();
 assert.equal(s.store.available,false);assert.equal(notified,true);assert.equal(s.pending.size,0);assert.equal(s.store.state.version,1);
});
test('diagnostic sessions copy normal progress but never overwrite normal learning data',()=>{
 const initial=L.fresh();initial.focusDan=6;initial.settings.sound=true;
 const raw=JSON.stringify(initial),values=new Map([['kuku:learning:v1',raw],['kuku:diagnostics:learning:v1','{"focusDan":9}']]);
 const window={location:{hash:'#diagnostics'},matchMedia:()=>({matches:false})};
 vm.runInNewContext(fs.readFileSync(require.resolve('../js/store.js'),'utf8'),{window,KukuLearning:L,KukuRewards:R,
  localStorage:{getItem:key=>values.get(key),setItem:(key,value)=>values.set(key,value)},clearTimeout});
 const store=window.KukuStore;
 assert.equal(store.state.focusDan,6);assert.equal(store.state.settings.sound,true);
 store.state.focusDan=4;store.save();
 assert.equal(values.get('kuku:learning:v1'),raw);
 assert.equal(JSON.parse(values.get('kuku:diagnostics:learning:v1')).focusDan,4);
});
test('diagnostic instrumentation does not access browser APIs during ordinary play',()=>{
 vm.runInNewContext(fs.readFileSync(require.resolve('../js/diagnostics.js'),'utf8'),{location:{hash:''}});
});
test('reset erases learning data, leaves an empty generation marker and cancels a pending save',()=>{
 const values=new Map([['kuku:learning:v1','{"version":1,"focusDan":6}'],['kuku:diagnostics:learning:v1','{"version":1,"focusDan":9}']]);
 const window={matchMedia:()=>({matches:false})};
 vm.runInNewContext(fs.readFileSync(require.resolve('../js/store.js'),'utf8'),{window,KukuLearning:L,KukuRewards:R,
  localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)},setTimeout,clearTimeout});
 const store=window.KukuStore;
 store.state.focusDan=7;store.queueSave();store.reset();
 const marker=JSON.parse(values.get('kuku:learning:v1'));
 assert.deepEqual(Object.keys(marker).sort(),['reset','resetGeneration','version']);assert.equal(marker.reset,true);assert.equal(typeof marker.resetGeneration,'string');
 assert.equal(values.has('kuku:diagnostics:learning:v1'),false);
});
test('saving after reset does not revive the deleted record',()=>{
 const values=new Map([['kuku:learning:v1','{"version":1,"focusDan":6}']]);
 const window={matchMedia:()=>({matches:false})};
 vm.runInNewContext(fs.readFileSync(require.resolve('../js/store.js'),'utf8'),{window,KukuLearning:L,KukuRewards:R,
  localStorage:{getItem:key=>values.get(key)??null,setItem:(key,value)=>values.set(key,value),removeItem:key=>values.delete(key)},setTimeout,clearTimeout});
 const store=window.KukuStore;
 assert.equal(store.reset(),true);const marker=values.get('kuku:learning:v1');store.save();store.queueSave();
 assert.equal(values.get('kuku:learning:v1'),marker);assert.equal(JSON.parse(marker).reset,true);
});

const normalKey='kuku:learning:v1', diagnosticKey='kuku:diagnostics:learning:v1';
function shared(entries=[]) {
 const values=new Map(entries);let fail=false,writes=0;
 const storage={getItem:k=>values.get(k)??null,setItem(k,v){if(fail)throw Error('quota');writes++;values.set(k,v);},removeItem(k){if(fail)throw Error('quota');values.delete(k);}};
 return {values,get writes(){return writes;},fail(v){fail=v;},tab(hash=''){
  const pending=new Map();let n=0;
  const window={location:{hash},matchMedia:()=>({matches:false}),requestIdleCallback:cb=>{pending.set(++n,cb);return n;},cancelIdleCallback:id=>pending.delete(id)};
  vm.runInNewContext(fs.readFileSync(require.resolve('../js/store.js'),'utf8'),{window,KukuLearning:L,KukuRewards:R,localStorage:storage,clearTimeout});
  return {store:window.KukuStore,pending,flush(){for(const [id,fn] of [...pending]){pending.delete(id);fn();}}};
 }};
}
function progress(store,dan=6) {
 const t=new Date(2026,11,24,12).getTime(),u=new Date(2026,11,25,12).getTime();
 L.submit(store.state,{a:dan,b:1},true,t,1000);L.submit(store.state,{a:dan,b:1},true,u,1000);
 store.state.rewards.trail.cleared.push(dan);
}
test('an untouched tab does not replace the saved bytes on exit',()=>{
 const old=JSON.stringify(L.fresh(),null,2),db=shared([[normalKey,old]]),a=db.tab();
 assert.equal(a.store.save(),true);assert.equal(db.writes,0);assert.equal(db.values.get(normalKey),old);
});
test('a stale tab cannot overwrite another tab learning progress, even when it has unsaved answers',()=>{
 const db=shared([[normalKey,JSON.stringify(L.fresh())]]),a=db.tab(),b=db.tab();
 progress(a.store);assert.equal(a.store.save(),true);const saved=db.values.get(normalKey);
 progress(b.store,5);assert.equal(b.store.save(),false);assert.equal(b.store.conflicted,true);
 assert.equal(db.values.get(normalKey),saved);assert.equal(db.tab().store.state.serial,2);
 assert.equal(L.mapStars(db.tab().store.state.problems['6x1']),1);
 assert.equal(db.tab().store.state.rewards.trail.cleared.join(','),'6');
 assert.equal(b.store.state.serial,2,'dirty in-memory state not silently discarded');
});
test('external change check cancels an already queued save and remains conflicted',()=>{
 const db=shared(),a=db.tab(),b=db.tab();
 b.store.state.focusDan=8;b.store.queueSave();assert.equal(b.pending.size,1);
 a.store.state.focusDan=7;a.store.save();assert.equal(b.store.checkCurrent(),false);assert.equal(b.pending.size,0);
 b.flush();assert.equal(db.tab().store.state.focusDan,7);
 assert.equal(b.store.save(),false);
});
test('same tab can save successive updates and retry after quota failure',()=>{
 const db=shared(),a=db.tab();
 a.store.state.focusDan=5;assert.equal(a.store.save(),true);const saved=db.values.get(normalKey);
 a.store.state.focusDan=6;db.fail(true);assert.equal(a.store.save(),false);
 assert.equal(db.values.get(normalKey),saved);assert.equal(a.store.available,false);
 db.fail(false);assert.equal(a.store.save(),true);assert.equal(db.tab().store.state.focusDan,6);
 a.store.state.focusDan=9;assert.equal(a.store.save(),true);assert.equal(db.tab().store.state.focusDan,9);
});
test('reset invalidates old tabs and repeated blank resets have different generations',()=>{
 const db=shared(),old=db.tab(),resetter=db.tab();progress(old.store);
 assert.equal(resetter.store.reset(),true);const marker=db.values.get(normalKey);
 assert.equal(old.store.save(),false);assert.equal(db.values.get(normalKey),marker);
 const fresh=db.tab();assert.equal(fresh.store.state.serial,0);assert.equal(fresh.store.state.rewards.trail.cleared.length,0);
 const staleBlank=db.tab();assert.equal(fresh.store.reset(),true);const second=JSON.parse(db.values.get(normalKey));
 assert.notEqual(second.resetGeneration,JSON.parse(marker).resetGeneration);
 const next=db.tab();progress(next.store);assert.equal(next.store.save(),true);
 assert.equal(JSON.parse(db.values.get(normalKey)).resetGeneration,second.resetGeneration);
 assert.equal(staleBlank.store.save(),false);assert.equal(db.tab().store.state.serial,2);
});
test('a stale reset cannot erase newer normal or diagnostic data',()=>{
 const db=shared(),a=db.tab(),old=db.tab();progress(a.store);a.store.save();
 const diag=db.tab('#diagnostics');diag.store.state.focusDan=7;diag.store.save();
 const n=db.values.get(normalKey),d=db.values.get(diagnosticKey);
 assert.equal(old.store.reset(),false);assert.equal(db.values.get(normalKey),n);assert.equal(db.values.get(diagnosticKey),d);
});
test('diagnostic reset is denied; normal reset removes diagnostic copy and blocks stale diagnostic writer',()=>{
 const db=shared(),a=db.tab();progress(a.store);a.store.save();const diag=db.tab('#diagnostics');
 diag.store.state.focusDan=7;diag.store.save();const n=db.values.get(normalKey),d=db.values.get(diagnosticKey);
 assert.equal(diag.store.reset(),false);assert.equal(db.values.get(normalKey),n);assert.equal(db.values.get(diagnosticKey),d);
 assert.equal(a.store.reset(),true);assert.equal(db.values.has(diagnosticKey),false);
 diag.store.state.focusDan=8;assert.equal(diag.store.save(),false);assert.equal(db.values.has(diagnosticKey),false);
});
test('unreadable and unknown-version records cannot be overwritten automatically; explicit reset is possible',()=>{
 for(const value of ['{ broken','{"version":2}','null','[]','{"version":1,"reset":true}', '{"version":1,"reset":true,"resetGeneration":"x","focusDan":7}', '{"version":1,"problems":"broken","days":null}', '{"version":1,"ordered":{}}', '{"version":1,"settings":[]}', '{"version":1,"rewards":{"version":2}}', '{"version":1,"rewards":{"days":[]}}', '{"version":1,"resetGeneration":42}', '{"version":1,"reset":false}']) {
  const db=shared([[normalKey,value]]),a=db.tab();
  assert.equal(a.store.invalid,true);a.store.state.focusDan=8;
  assert.equal(a.store.save(),false);assert.equal(db.values.get(normalKey),value);
  assert.equal(a.store.reset(),true);assert.equal(db.tab().store.invalid,false);assert.equal(db.tab().store.state.serial,0);
 }
});
test('failed reset retains the original learning record and is not reported as success',()=>{
 const db=shared(),a=db.tab();progress(a.store);a.store.save();const n=db.values.get(normalKey);
 db.fail(true);assert.equal(a.store.reset(),false);assert.equal(a.store.available,false);assert.equal(db.values.get(normalKey),n);
});
test('normal save accepts version-one snapshots with unknown fields',()=>{
 const raw={...L.fresh(),unknown:'old metadata',focusDan:7};
 const db=shared([[normalKey,JSON.stringify(raw)]]),a=db.tab();
 assert.equal(a.store.state.focusDan,7);assert.equal(a.store.invalid,false);
 a.store.state.focusDan=8;assert.equal(a.store.save(),true);assert.equal(db.tab().store.state.focusDan,8);
});
