'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {analyze}=require('../play.js');
const cfg={actuation:.25,press:.12,release:.12,on:true};
const opts={wasd:true,game:'cs2',travel:3.2,top:.1,step:.005,actMin:.1,rtMin:.01,rtStep:.005,
  a:cfg,d:cfg,w:cfg,s:cfg};
function windowAt(keys,step=4,start=-648){
  const samples=[],t=2000;
  for(let x=start;x<=280;x+=step){
    const point={t:t+x,a:0,d:0,w:0,s:0};
    for(const [k,get] of Object.entries(keys))point[k]=get(x);
    samples.push(point);
  }
  return {t,samples};
}
const lift=(up=-130)=>x=>Math.max(0,Math.min(3.2,(up+40-x)*.08));
const full=()=>3.2;
test('forward motion survives lateral release, one click is enough for movement but not RT',()=>{
  const r=analyze([windowAt({a:lift(-260),w:full})],opts);
  assert.equal(r.pairs,1);
  assert.equal(r.motion.before.outside,1);
  assert.equal(r.points[0].active,'W');
  assert.equal(r.motion.after,null);
  assert.equal(r.ad.recommended,null);
  assert.equal(r.ws.recommended,null);
});
test('stationary clicks stay visible but are excluded from the recent movement count',()=>{
  const r=analyze([windowAt({}),windowAt({w:full,s:full}),windowAt({s:full})],opts);
  assert.equal(r.motion.before.inside,2);
  assert.equal(r.motion.moving,2);
  assert.equal(r.motion.recent.before.inside,1);
  assert.equal(r.points[1].active,'WS');
  assert.equal(r.points[2].active,'S');
});
test('vertical-only play recommends W/S without manufacturing A/D metrics',()=>{
  const data=Array.from({length:16},(_,i)=>windowAt({[i%2?'w':'s']:lift()}));
  const r=analyze(data,opts);
  assert.ok(r.ws.ok,r.ws.reason);assert.ok(!r.ad.ok);
  assert.equal(r.ws.pairs,16);
  assert.equal(r.points[1].releases[0].key,'w');
  assert.equal(r.points[2].releases[0].key,'s');
  assert.ok(r.points.every(x=>x.proposed.curve.length>100));
  assert.deepEqual(JSON.parse(JSON.stringify(r)),r);
});
test('each axis is tuned separately and recombined at the click',()=>{
  const data=Array.from({length:20},(_,i)=>windowAt({[i%2?'w':'s']:lift(-100),[i%2?'a':'d']:lift(-120)}));
  const r=analyze(data,{...opts,game:'valorant',model:{threshold:32,maxSpeed:5.6}});
  assert.ok(r.ws.ok&&r.ad.ok);
  assert.equal(r.motion.threshold,32);
  assert.equal(r.motion.maxSpeed,5.6);
  assert.equal(r.motion.unit,'m/s');
  assert.equal(Object.values(r.motion.after).reduce((a,b)=>a+b),20);
  assert.equal(r.points[3].baseline.curve.find(p=>p.t===0).pct,r.points[3].baseline.pct);
});
test('generic keyboard uses discrete states and never recommends travel',()=>{
  const data=Array.from({length:16},(_,i)=>windowAt({[i%2?'a':'d']:x=>Number(x< -180),w:()=>1}));
  const r=analyze(data,{game:'valorant',digital:true});
  assert.equal(r.motion.before.outside,16);
  assert.equal(r.motion.after,null);assert.equal(r.ad,null);assert.equal(r.ws,null);
  assert.ok(!analyze([windowAt({a:()=>.4})],{digital:true}).ok);
});
test('missing W/S, interrupted channels and short prehistory are not called stable',()=>{
  const bad=windowAt({});delete bad.samples[0].s;
  const gap=windowAt({});gap.samples.splice(130,20);
  const r=analyze([bad,gap,windowAt({},4,-120)],opts);
  assert.equal(r.motion.before.unknown,1);assert.equal(r.motion.before.inside,0);
  assert.equal(r.points[0].index,2);
  assert.equal(analyze([bad],opts).ok,false);
});
test('distinct W and S settings change the simulated direction without changing horizontal config',()=>{
  const r=analyze([windowAt({s:()=>.2,w:()=>.2})],{...opts,w:{...cfg,actuation:.15}});
  assert.equal(r.points[0].active,'W');
  assert.equal(r.motion.before.outside,1);
});
