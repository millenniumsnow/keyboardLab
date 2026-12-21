// SPDX-License-Identifier: GPL-3.0-only
'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../rog-analysis.js');
const play=require('../play.js');
const fs=require('node:fs'),vm=require('node:vm');
const ui={};
vm.runInNewContext(fs.readFileSync(require.resolve('../rog-ui.js'),'utf8'),ui);
function event(n,key){
  const t=n*1200+1000, samples=[], depths=[];
  for(let x=-648;x<=280;x+=4)samples.push({t:t+x,a:0,d:0,w:0,s:0,[key]:Number(x>=-440&&x< -112)});
  for(let x=-460;x<=-60;x+=10)depths.push({t:t+x,key,mm:Math.min(3.5,(x+460)*.07,(-60-x)*.07)});
  return {t,samples,depths};
}
function group(n=12,keys='ad'){return Array.from({length:n},(_,i)=>event(i,keys[i%keys.length]));}
test('ROG coverage, two ramp directions, 12 total and 3 on each side',()=>{
  assert.equal(analyze(group(11)).ad.ok,false);
  assert.equal(analyze(group(12,'aaaaad')).ad.ok,false);
  const x=analyze(group(12,'aaad')).ad;
  assert.ok(x.ok);assert.equal(x.pairs,12);assert.equal(x.strokes.d,3);
  assert.ok(x.recommended.release<.20);
  assert.ok(analyze(group(12,'ws')).ws.ok);
  assert.ok(!analyze(group()).ws.ok);
  assert.ok(analyze(group(),{preference:'speed'}).ad.recommended.press<
    analyze(group(),{preference:'stable'}).ad.recommended.press);
});
test('ROG overlapping windows cannot count a single lift twice',()=>{
  const few=group(6);
  const later=few.map(e=>({...e,t:e.t+30}));
  assert.equal(analyze(few.concat(later)).ad.pairs,6);
});
test('ROG rejects missing, conflicting, sparse or switch-zero telemetry',()=>{
  for(const mutate of [
    e=>e.depths=[],
    e=>e.depths.splice(12,10),
    e=>e.depths.at(-2).mm=3.50,
    e=>e.depths[4].mm=3.51,
    e=>e.depths[4].key='s',
    e=>e.depths[11].mm=0,
    e=>e.samples.forEach(p=>p.w=1),
    e=>e.depths.reverse(),
    e=>e.samples.forEach(p=>p.a=p.d=0),
    e=>e.depths.forEach(p=>p.mm=p.mm?3.5:0)
  ]){
    const events=group();events.forEach(mutate);
    assert.equal(analyze(events).ad.recommended,null,String(mutate));
  }
});
test('ROG uses Windows for motion even with a switched or silent sensor',()=>{
  const events=group();
  for(const e of events){e.samples.forEach(p=>p.w=1);e.depths.push({t:e.t,key:'w',mm:0});}
  const r=play.analyze(events,{rog:true,game:'cs2',travel:3.5});
  assert.equal(r.motion.before.outside,12);assert.equal(r.motion.after,null);
  assert.equal(r.rog.ad.recommended,null);assert.equal(r.points[0].active,'W');
  for(const e of events)e.depths=[];
  assert.deepEqual(play.analyze(events,{rog:true,game:'cs2'}).motion,r.motion);
});
test('ROG UI decodes only WASD, hides switch-zero and preserves raw CSV',()=>{
  const samples=[{t:990,a:1,d:0,w:0,s:0}];
  const depths=ui.decodeDepths([-10000,65,1230,0,65,0,1,67,20,2,68,3501],1000);
  assert.equal(depths.length,2);assert.equal(depths[0].mm,1.23);
  assert.equal(ui.rogPlotPoints(depths,samples).length,1);
  const csv=ui.rogCsv({events:[{t:1000,samples,depths}],game:'cs2'},'M705');
  assert.match(csv,/,hid,,,,,A,0.00,M705,cs2/);assert.match(csv,/,windows,1,0,0,0,,,M705,cs2/);
  assert.ok(csv.split('\r\n').every(x=>x.split(',').length===12));
});

test('75 HE distinguishes absent reports, incomplete actions and a quiet device',()=>{
  const e=event(1,'a');
  const result=analyze([e,{...e,t:e.t+20}]);
  assert.deepEqual(result.ad.coverage,[39,0]);
  assert.match(result.ad.reason,/缺少 D/);
  assert.deepEqual(result.ws.coverage,[0,0]);
  assert.match(result.ws.reason,/缺少 W、S/);
  assert.match(analyze(group(2)).ad.reason,/12 次/);
  assert.equal(ui.rogStatus({seen:1,age:20,missing:0}),'键程 1/4');
  assert.equal(ui.rogStatus({seen:1,age:5000,missing:0}),'等待变化');
  assert.equal(ui.rogStatus({seen:1,age:5000,missing:10}),'DS 缺键程');
  assert.equal(ui.rogStatus({seen:15,age:10,missing:0}),'键程 4/4');
});
