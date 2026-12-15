'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const F = require('../analysis.js');

// Alternating 3.2 mm keystrokes. The opposing press can lead or lag the
// physical release onset. This fixture never writes to a device.
function drill({strokes=20, dt=2, offset=0, ramp=40, floor=0, peak=3.2, noise=0, jitter=0}={}) {
  const samples = [];
  function depth(x) {
    if (x<0 || x>160+ramp) return floor;
    return floor+(peak-floor)*Math.min(1,x/ramp,(160+ramp-x)/ramp);
  }
  const period=160+offset;
  for (let t=0; t<strokes*period+350; t+=dt) {
    const i=Math.floor((t-100)/period);
    const row={t:t+jitter*Math.sin(t),a:floor,d:floor};
    for (let j=i-1; j<=i; j++) if (j>=0 && j<strokes) {
      row[j%2?'d':'a']=depth(t-100-j*period);
    }
    if (noise) {
      row.a=Math.min(3.2,Math.max(0,row.a+noise*Math.sin(0.3*t)));
      row.d=Math.min(3.2,Math.max(0,row.d+noise*Math.sin(0.4*t)));
    }
    samples.push(row);
  }
  return samples;
}

test('counts and interpolates physical crossings including overlap and gap', () => {
  for (const offset of [-24,0,24]) {
    const s=drill({offset});
    const summary=F.count(s);
    assert.deepEqual(summary,{pairs:19,strokes:{a:10,d:10},hz:500});
    const r=F.analyze(s,{actuation:0.4,release:0.2,press:0.15});
    assert.equal(r.ok,true,r.reason);
    assert.equal(r.current.errors,0);
    assert.equal(r.current.pressDelay,5);
    assert.equal(r.current.delay,2.5);
    assert.equal(r.current.overlap,Math.max(0,-offset-2.5));
    assert.equal(r.current.gap,Math.max(0,offset+2.5));
    assert.ok(r.optimized.delay<r.current.delay);
  }
});

test('no settings from idle, short, one-way, digital, malformed, or slow data', () => {
  const s=drill();
  for (const rows of [[],drill({strokes:6}),drill({peak:0}),s.map(x=>({...x,d:0})),
    s.map(x=>({...x,a:x.a>1?3.2:0,d:x.d>1?3.2:0})),
    s.map(x=>({...x,t:NaN})), s.map(x=>({...x,t:-x.t})),
    s.map(x=>({...x,d:3200})),drill({dt:12})]) {
    const r=F.analyze(rows);
    assert.equal(r.ok,false);
    assert.equal(r.recommended,null);
    assert.ok(r.reason);
  }
});

test('interrupted streams exclude pairs across discontinuities', () => {
  const s=drill({strokes:6});
  const joined=s.concat(s.map(x=>({...x,t:x.t+4000})));
  const r=F.analyze(joined);
  assert.equal(r.pairs,10);
  assert.equal(r.ok,true,r.reason);
  assert.ok(r.notes.some(x=>x.includes('中断')));
});

test('noisier hold and rest require a wider guard band', () => {
  const clean=F.analyze(drill());
  const r=F.analyze(drill({noise:0.14,jitter:0.4}),{actuation:0.1,press:0.1,release:0.1});
  assert.equal(r.ok,true,r.reason);
  assert.ok(r.current.errors>r.optimized.errors);
  assert.equal(r.optimized.errors,0);
  for (const k of ['actuation','press','release']) assert.ok(r.recommended[k]>clean.recommended[k],k);
});

test('speed and stability preferences respect the firmware grid', () => {
  const s=drill({noise:0.035});
  const opt={actMin:0.1,actMax:0.5,step:0.05,rtMin:0.05,rtMax:0.5,rtStep:0.025,top:0.05};
  const speed=F.analyze(s,{...opt,preference:'speed'});
  const stable=F.analyze(s,{...opt,preference:'stable'});
  for (const r of [speed,stable]) {
    assert.equal(r.ok,true,r.reason);
    for (const k of ['actuation','press','release']) {
      const x=r.recommended[k], step=k==='actuation'?opt.step:opt.rtStep;
      assert.ok(x>=(k==='actuation'?0.1:0.05) && x<=0.5);
      assert.ok(Math.abs(x/step-Math.round(x/step))<1e-6);
    }
  }
  assert.ok(speed.recommended.actuation<stable.recommended.actuation);
  assert.ok(speed.recommended.release<stable.recommended.release);
});

test('RT reactivates on partial returns, using both current key profiles', () => {
  const s=drill({floor:0.6});
  const r=F.analyze(s,{a:{actuation:0.8,press:0.2,release:0.13},
                       d:{actuation:0.9,press:0.3,release:0.26}});
  assert.equal(r.ok,true,r.reason);
  assert.equal(r.current.rearmed,18);
  assert.ok(r.current.delay>2 && r.current.delay<4);
  assert.equal(r.optimized.errors,0);
});

test('disabled RT uses fixed release threshold, impossible baseline yields nulls', () => {
  const s=drill({peak:2});
  const current=F.analyze(s,{actuation:0.5,on:false}).current;
  assert.equal(current.delay,30);
  const missed=F.analyze(s,{actuation:2.2});
  assert.equal(missed.ok,true,missed.reason);
  assert.equal(missed.current.delay,null);
  assert.equal(missed.current.errors,20);
});

test('capture that starts and stops with a held key excludes partial strokes', () => {
  const s=drill().filter(p=>p.t>=180 && p.t<=3220);
  const r=F.analyze(s);
  assert.equal(r.ok,true,r.reason);
  assert.equal(r.pairs,17);
  assert.equal(r.strokes.a,9);
  assert.equal(r.strokes.d,9);
  assert.equal(r.current.errors,0);
  assert.equal(r.optimized.errors,0);
  assert.equal(r.optimized.validPairs,17);
  assert.deepEqual(F.progress(s),F.count(s));
});

test('one digital-only channel, even with quantization noise, cannot drive optimization', () => {
  const s=drill().map(p=>({...p,d:(p.d>1?3.16:0.02)+0.01*Math.cos(p.t)}));
  assert.ok(F.count(s).pairs>6);
  const r=F.analyze(s);
  assert.equal(r.ok,false);
  assert.equal(r.recommended,null);
});

test('manufacturer steps are offset from their own minima', () => {
  const s=drill({noise:0.04});
  const opt={actMin:0.11,actMax:0.49,step:0.05,rtMin:0.045,rtMax:0.39,rtStep:0.025,top:0.09};
  const r=F.analyze(s,opt);
  assert.equal(r.ok,true,r.reason);
  for (const [k,value,step] of [['actuation',opt.actMin,opt.step],['press',opt.rtMin,opt.rtStep],['release',opt.rtMin,opt.rtStep]]) {
    const n=(r.recommended[k]-value)/step;
    assert.ok(n>=0 && Math.abs(n-Math.round(n))<1e-6);
  }
  assert.equal(F.analyze(s,{...opt,actMin:0.8}).ok,false);
  assert.equal(F.analyze(s,{...opt,rtMin:0.8}).ok,false);
});

test('rejects scattered taps even when a handful of pairs are present', () => {
  const s=drill({strokes:10});
  for(let i=0;i<20;i++){
    const base=s.at(-1).t+2;
    for(let j=0;j<500;j+=2)s.push({t:base+j,a:Math.max(0,Math.min(3,j/10,(110-j)/10)),d:0});
  }
  const result=F.analyze(s);
  assert.ok(result.pairs>=6);
  assert.equal(result.ok,false);
});
