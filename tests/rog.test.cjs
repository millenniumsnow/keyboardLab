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
    e=>e.samples.forEach(p=>p.w=Number(p.t>=e.t-320)),
    e=>e.depths.reverse(),
    e=>e.samples.forEach(p=>p.a=p.d=0),
    e=>e.depths.forEach(p=>p.mm=p.mm?3.5:0)
  ]){
    const events=group();events.forEach(mutate);
    const axis=analyze(events).ad;
    assert.equal(axis.recommended,null,String(mutate));
    assert.equal(axis.pairs,0,String(mutate));
  }
});
test('ROG uses Windows for motion even with a switched or silent sensor',()=>{
  const events=group();
  for(const e of events){e.samples.forEach(p=>p.w=1);e.depths.push({t:e.t,key:'w',mm:0});}
  const r=play.analyze(events,{rog:true,game:'cs2',travel:3.5});
  assert.equal(r.motion.before.outside,12);assert.equal(r.motion.after,null);
  assert.ok(r.rog.ad.recommended);assert.equal(r.points[0].active,'W');
  assert.equal(r.rog.ad.pairs,12);
  assert.match(r.points[0].rogDecision,/A · 完整动作/);
  for(const e of events)e.depths=[];
  const silent=play.analyze(events,{rog:true,game:'cs2'});
  assert.deepEqual(silent.motion,r.motion);
  assert.equal(silent.rog.ad.recommended,null);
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

test('ROG accepts a held background key while keeping new overlap rejected',()=>{
  const e=event(0,'a');
  for(const p of e.samples)p.d=1;
  const held=analyze([e],{}).ad;
  assert.equal(held.pairs,1);
  assert.equal(held.strokes.a,1);
  assert.equal(held.strokes.d,0);
  const overlap=event(0,'a');
  for(const p of overlap.samples)if(p.t>=overlap.t-80)p.d=1;
  assert.equal(analyze([overlap],{}).ad.pairs,0);
});

test('75 HE handles background switch-zero but rejects actual channel conflicts on both axes',()=>{
  const events=group(24,'adws');
  for(const e of events){
    const k='ad'.includes(e.depths[1].key)?'w':'a';
    for(const p of e.samples)p[k]=1;
    e.depths.splice(4,0,{t:e.depths[4].t-1,key:k,mm:0});
  }
  const r=analyze(events);
  for(const axis of [r.ad,r.ws]){
    assert.ok(axis.ok);
    assert.deepEqual(axis.coverage,[234,234]);
    assert.deepEqual(axis.tuning,[6,6]);
  }
  for(const e of events)e.depths[4].mm=.01;
  const conflict=analyze(events);
  for(const axis of [conflict.ad,conflict.ws]){
    assert.equal(axis.pairs,0);
    assert.equal(axis.rejected['键程切换到其他键'],12);
  }
});

test('75 HE short D counter-strafe after A can count without qualifying for tuning',()=>{
  const events=group();
  for(const e of events){
    const key=e.depths[1].key,other=key==='d'?'a':'d';
    for(const p of e.samples){
      const x=p.t-e.t;
      p[other]=Number(x>=-340&&x< -84);
      p[key]=Number(x< -352||x>=-104&&x< -4);
    }
    e.depths=[{t:e.t-116,key:other,mm:0},...[0,.9,3.5,3.5,3.5,3.5,3.5,3.5,3.5,3.5,3.5,.9,0]
      .map((mm,i)=>({t:e.t-114+i*10,key,mm}))];
  }
  const r=analyze(events);
  assert.equal(r.ad.pairs,12);
  assert.deepEqual(r.ad.tuning,[0,0]);
  assert.equal(r.ad.recommended,null);
  assert.equal(r.ad.rejected['按键交叠或复按'],12);
  assert.match(r.decisions[1],/D · 完整动作（仅计数）/);
  for(const e of events)e.depths.at(-2).mm=3.5;
  assert.equal(analyze(events).ad.pairs,0);
});

test('75 HE reports exclusions once per release, preserves clipped-window recovery',()=>{
  const events=group(6);
  events[0].depths.splice(10,8);
  events[1].depths.at(-2).mm=3.5;
  events[2].depths.forEach(p=>p.mm*=.1);
  events[3].samples.forEach(p=>p.w=Number(p.t>=events[3].t-200));
  events[4].samples.forEach(p=>p.a=0);
  const clipped={...events[5],samples:events[5].samples.slice(60)};
  const r=analyze([clipped,...events,events[0],events[5]]);
  assert.deepEqual(r.ad.rejected,{'采样不足或断流':1,'回弹未确认':1,'峰值不足':1,'按键交叠或复按':1});
  assert.equal(r.ad.pairs,1);
  assert.match(r.decisions[0],/重复松键/);
  assert.match(r.decisions[5],/无有效松键/);
  assert.match(r.decisions.at(-1),/重复松键/);
});

test('75 HE rejects same-key retriggers, ambiguous clicks and early switch-zero',()=>{
  const a=event(0,'a');
  for(const p of a.samples)if(p.t>=a.t-96)p.a=1;
  assert.equal(analyze([a]).ad.pairs,0);
  const b=event(0,'d');
  b.depths[11].mm=0;
  assert.equal(analyze([b]).ad.pairs,0);
  const e=event(0,'a');
  for(const p of e.samples){
    const x=p.t-e.t;
    p.a=Number(x>=-440&&x< -220);
    p.d=Number(x>=-120&&x<60);
  }
  e.depths=[];
  for(const [key,start,end] of [['a',-460,-170],['d',-140,110]]){
    for(let x=start;x<=end;x+=10)e.depths.push({t:e.t+x,key,mm:Math.min(3.5,(x-start)*.07,(end-x)*.07)});
  }
  assert.equal(analyze([e]).ad.rejected['同次点击匹配多个动作'],2);
});
