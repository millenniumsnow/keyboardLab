'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../play.js');
const base={actuation:.4,press:.15,release:.2,on:true};
const options={a:base,d:base,game:'cs2',travel:3.2,top:.1,bottom:.1,step:.005,rtStep:.005,
  rtMin:.01,rtMax:3.4,actMin:.1,actMax:3.4};

// At 0.08 mm/ms the original key resets 2.5 ms after beginning to lift.
// A first opposing press takes 5 ms to cross the configured trigger.
function click(i,{key=i%2?'d':'a',up=-60,down=-300,reverse=null,until=250,dt=2,noise=0}={}) {
  const t=2000+i*1150,samples=[];
  const ramp=(x,start,end)=>3.2*Math.max(0,Math.min(1,(x-start)/40,(end+40-x)/40));
  for (let x=-650;x<=280;x+=dt) {
    const y=ramp(x,down,up),z=reverse===null?0:ramp(x,reverse,until);
    const clamp=v=>Math.min(3.2,Math.max(0,v));
    samples.push({t:t+x,a:clamp((key==='a'?y:z)+noise*Math.sin(x*.4)),
      d:clamp((key==='a'?z:y)+noise*Math.cos(x*.3))});
  }
  return {t,samples};
}
const series=(opts={},n=20)=>Array.from({length:n},(_,i)=>click(i,opts));
function expectOk(data,opts=options) {
  const r=F.analyze(data,opts);
  assert.ok(r.ok,r.reason);
  assert.equal(r.pairs,r.points.length);
  assert.equal(r.pairs,r.strokes.a+r.strokes.d);
  for (const m of [r.current,r.optimized]) {
    assert.equal(m.neutral+m.late+m.reverse+m.both,r.pairs);
    assert.ok(Number.isFinite(m.offset));
    assert.ok(Number.isFinite(m.delay));
  }
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
  return r;
}
test('release-only VALORANT clicks include an already held A or D',()=>{
  const r=expectOk(series({down:-1200}),{...options,game:'valorant'});
  assert.equal(r.pairs,20);
  assert.deepEqual(r.strokes,{a:10,d:10});
  assert.equal(r.hz,500);
  assert.equal(r.current.delay,2.5);
  assert.equal(r.current.offset,57.5);
  assert.equal(r.current.neutral,20);
  assert.equal(r.current.reverseAction,0);
  assert.equal(r.current.reverseGap,null);
});
test('CS2 includes counter taps released before click without reversing the original direction',()=>{
  const r=expectOk(series({up:-120,reverse:-100,until:-30}));
  assert.equal(r.pairs,20);
  assert.equal(r.current.neutral,20);
  assert.equal(r.current.reverseAction,20);
  assert.equal(r.current.reverseGap,22.5);
  assert.equal(r.current.offset,117.5);
  assert.ok(r.points.every((p,i)=>p.key===(i%2?'d':'a')));
});
test('classification distinguishes neutral, late, reverse and both with signed offsets',()=>{
  const events=Array.from({length:20},(_,i)=>click(i,[{}, {up:20}, {reverse:-32}, {up:16,reverse:-24}][i%4]));
  const r=expectOk(events);
  assert.equal(r.current.reverseAction,10);
  for (const state of ['neutral','late','reverse','both']) assert.equal(r.current[state],5);
  assert.equal(r.points[1].offset,-22.5);
  assert.equal(r.points[2].state,'reverse');
  assert.equal(r.points[3].state,'both');
  assert.equal(r.optimized.errors,0);
});
test('late reverse onset gives a positive gap and early onset a negative gap',()=>{
  for (const ms of [-34,0,34]) {
    const r=expectOk(series({reverse:-60+ms}));
    assert.equal(r.current.reverseAction,20);
    assert.equal(r.current.reverseGap,ms+2.5);
    assert.ok(Math.abs(r.optimized.reverseGap)<=Math.abs(r.current.reverseGap));
  }
});
test('different firmware profiles and disabled RT are replayed independently',()=>{
  const r=expectOk(series(),{...options,a:{...base,on:false},d:{...base,release:.4}});
  assert.equal(r.points[0].offset,25);
  assert.equal(r.points[1].offset,55);
  assert.equal(r.current.delay,20);
  assert.ok(r.optimized.delay<r.current.delay);
  assert.ok(r.points.every(x=>x.after>x.offset));
});
test('the same click can be early at baseline and neutral with faster RT',()=>{
  const r=expectOk(series({up:-2}),{...options,preference:'speed'});
  assert.equal(r.current.late,20);
  assert.equal(r.optimized.neutral,20);
  assert.equal(r.current.offset,-.5);
  assert.ok(r.optimized.offset>0);
});
test('preserves window indices after filtering unrelated clicks, invalid frames and interrupted readings',()=>{
  const events=series();
  events[2]=click(2,{up:-400,down:-600});
  events[4]=click(4,{up:200});
  events[6]=click(6,{up:Infinity});
  events[8].samples[340].a=NaN;
  events[10].samples.splice(288,28);
  events[12].samples.splice(271,1,events[12].samples[270]);
  const r=expectOk(events);
  assert.equal(r.pairs,14);
  assert.ok(r.points.every(p=>events[p.index].t===p.t));
  assert.ok(r.points.every(p=>![2,4,6,8,10,12].includes(p.index)));
  assert.ok(r.notes.some(n=>n.includes('中断')));
});
test('no recommendations on missing, slow, single-sided, binary, ambiguous, or insufficient data',()=>{
  const binary=series();
  for (const e of binary) for (const p of e.samples) {
    p.a=p.a>1?3.2:0;
    p.d=p.d>1?3.2:0;
  }
  for (const events of [[],null,[{}],series({dt:12}),series({key:'a'}),binary,
      series({up:Infinity}),series({reverse:-300}),series({},11)]) {
    const r=F.analyze(events,options);
    assert.equal(r.ok,false);
    assert.ok(r.reason);
    assert.equal(r.recommended,null);
  }
});
test('stability guard and steps are respected with nonzero grid origins',()=>{
  const opts={...options,actMin:.11,actMax:.49,step:.05,rtMin:.045,rtMax:.39,rtStep:.025};
  const noisy=series({noise:.07});
  const fast=expectOk(noisy,{...opts,preference:'speed'});
  const stable=expectOk(noisy,{...opts,preference:'stable'});
  for (const key of ['actuation','press','release']) {
    const a=key==='actuation';
    for (const settings of [fast.recommended,stable.recommended]) {
      const n=(settings[key]-(a?opts.actMin:opts.rtMin))/(a?opts.step:opts.rtStep);
      assert.ok(n>=0 && Math.abs(n-Math.round(n))<1e-6);
      assert.ok(settings[key]<=(a?opts.actMax:opts.rtMax));
    }
    assert.ok(stable.recommended[key]>=fast.recommended[key]);
  }
  assert.ok(stable.recommended.release>fast.recommended.release);
  assert.equal(F.analyze(noisy,{...opts,rtMin:.5}).ok,false);
  assert.equal(F.analyze(noisy,{...opts,actMin:.5}).ok,false);
});
test('subinterval changes alone do not replace a valid balanced profile',()=>{
  const cfg={...base,actuation:.1,press:.1,release:.1};
  const r=expectOk(series(),{...options,a:cfg,d:cfg});
  assert.deepEqual(r.recommended,{actuation:.1,press:.1,release:.1});
  assert.equal(r.current.offset,r.optimized.offset);
});
