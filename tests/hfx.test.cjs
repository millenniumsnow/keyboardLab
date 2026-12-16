// SPDX-License-Identifier: GPL-3.0-only
'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {analyze}=require('../play.js');
const practice=require('../analysis.js');
const p={actuation:1,press:.2,release:.2,on:true};
const cfg={hfx:true,wasd:true,travel:4,step:.1,rtStep:.1,actMin:.1,actMax:4,rtMin:.1,rtMax:2.5,
  top:.2,bottom:.2,w:p,a:p,s:p,d:p};
function valid(r){
  assert.ok(r.ok,r.reason);
  for(const [k,x] of Object.entries(r.recommended)){
    if(k==='on')continue;
    assert.ok(x>=.1&&x<=(k==='actuation'?4:2.5)&&Math.abs(x*10-Math.round(x*10))<1e-6);
  }
}
test('M605 at 200 Hz keeps simultaneous axes and Gear Link 0.1 mm steps',()=>{
  const events=Array.from({length:16},(_,n)=>{
    const samples=[],t=n*1000+650;
    for(let x=-650;x<=280;x+=5) {
      const depth=Math.max(0,Math.min(4,(-50-x)/10));
      samples.push({t:t+x,a:0,d:0,w:0,s:0,[n%2?'w':'s']:depth,[n%2?'a':'d']:depth});
    }
    return {t,samples};
  });
  for(const game of ['cs2','valorant']){
    const r=analyze(events,{...cfg,game});
    assert.equal(r.hz,200);assert.equal(r.pairs,16);
    valid(r.ad);valid(r.ws);assert.ok(r.motion.after);
    assert.equal(r.rog,null);
  }
});
test('M605 A/D practice accepts complete depth traces',()=>{
  const samples=[];
  for(let t=0;t<6000;t+=5){
    const val=x=>Math.max(0,Math.min(4,x/10,(190-x)/10));
    samples.push({t,a:val(t%400),d:val(t%400-200)});
  }
  valid(practice.analyze(samples,cfg));
});
