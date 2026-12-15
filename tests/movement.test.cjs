'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const {simulate,defaults} = require('../movement.js');
const press = (down=-650,up=Infinity) => [{down,up}];
const simulate4 = (keys,options={}) => simulate({a:[],d:[],w:[],s:[],...keys},options);

test('reference speeds and thresholds are game-specific and can be overridden', () => {
  assert.equal(defaults('cs2').threshold,34);
  assert.equal(defaults('valorant').threshold,27.5);
  const cs = simulate4({w:press()},{game:'cs2',maxSpeed:225});
  assert.equal(cs.speed,225);
  assert.equal(cs.unit,'u/s');
  const val = simulate4({w:press(-650,-100)},{game:'valorant',threshold:10});
  assert.equal(val.state,'outside');
  assert.equal(val.speed,1.701);
  assert.equal(val.unit,'m/s');
});

test('CS2 counter direction brakes faster than coasting and a sustained reversal exits the interval', () => {
  const a = press(-650,-100);
  const coast = simulate4({a});
  const counter = simulate4({a,d:press(-100)});
  assert.equal(coast.state,'outside');
  assert.equal(coast.stable,false);
  assert.ok(coast.enter > 0);
  assert.equal(counter.state,'inside');
  assert.equal(counter.stable,true);
  assert.ok(counter.enter < 0 && counter.exit > 0);
  assert.ok(counter.pct < coast.pct);
  const long = simulate4({a:press(-650,-270),d:press(-270)});
  assert.equal(long.state,'outside');
  assert.ok(long.exit < 0 && long.enter < long.exit);
});

test('VALORANT release alone can enter the low-speed range, with an uncertainty band', () => {
  const game = 'valorant';
  const release = up => simulate4({d:press(-650,up)},{game});
  const now = release(-120);
  assert.equal(now.state,'inside');
  assert.equal(now.enter,-14.15);
  assert.equal(now.exit,null);
  const boundary = release(-105.85);
  assert.equal(boundary.state,'edge');
  assert.equal(boundary.stable,null);
  assert.equal(release(-60).state,'outside');
  const slower = simulate4({d:press(-650,-100)},{game,stopMs:200});
  assert.equal(slower.state,'outside');
});

test('W/S, diagonal movement, opposite inputs and bilateral symmetry in both models', () => {
  for (const game of ['cs2','valorant']) {
    const options = {game};
    const side = simulate4({a:press(-650,-100),d:press(-100)},options);
    assert.deepEqual(side,simulate4({w:press(-650,-100),s:press(-100)},options));
    assert.deepEqual(side,simulate4({d:press(-650,-100),a:press(-100)},options));
    assert.equal(simulate4({a:press(),w:press()},options).pct,100);
    assert.equal(simulate4({w:press(),s:press()},options).pct,0);
    assert.equal(simulate4({a:press(-650,-230),w:press()},options).stable,false);
    assert.equal(simulate4({a:press(-650,-230)},options).stable,true);
    assert.equal(simulate4({w:press(),s:press(),a:press()},options).pct,100);
  }
});

test('legacy lateral-only data is visibly marked and incomplete input stays unclassified', () => {
  assert.equal(simulate({a:[],d:[]}).axes,'ad');
  assert.equal(simulate4({}).axes,'wasd');
  assert.equal(simulate({a:[],d:[],w:[]}).state,'unknown');
  assert.equal(simulate4({a:press(40,20)}).state,'unknown');
  assert.equal(simulate4({a:press(NaN,20)}).state,'unknown');
  assert.equal(simulate4({a:press()},{start:1}).speed,null);
  const short = simulate4({a:press()},{start:-80});
  assert.equal(short.state,'unknown');
  assert.equal(short.stable,null);
  assert.equal(short.pct,100);
});

test('curves use click-relative time, include fractional input edges and agree with the fast path', () => {
  const keys = {a:press(-350.831,-86.873),w:press(-500,-200),d:press(-80.21,34),s:press(6,105)};
  for (const game of ['cs2','valorant']) {
    const options = {game,start:-642.15,end:271.4};
    const result = simulate4(keys,options);
    const quick = simulate4(keys,{...options,curve:false});
    for (const field of ['speed','pct','state','stable']) assert.equal(quick[field],result[field]);
    assert.deepEqual(quick.curve,[]);
    assert.equal(result.curve[0].t,options.start);
    assert.equal(result.curve.at(-1).t,options.end);
    assert.equal(result.curve.find(p=>p.t===0).pct,result.pct);
    assert.ok(result.curve.some(p=>p.t===-86.873));
    assert.ok(result.curve.every((p,i)=>p.pct>=0 && p.pct<=100 && (!i || p.t>result.curve[i-1].t)));
    assert.deepEqual(JSON.parse(JSON.stringify(result)),result);
  }
});

test('click speed is causal and independent of future inputs and plotting horizon', () => {
  const recent = {a:press(-650,-65)};
  for (const game of ['cs2','valorant']) {
    const before = simulate4(recent,{game,end:0});
    const future = simulate4({...recent,d:press(1),w:press(16)},{game});
    assert.equal(before.pct,future.pct);
    assert.equal(before.state,future.state);
  }
});

// Integration with analog RT replay and the Windows digital fallback.
const play = require('../play.js');
const profile = {actuation:.3,release:.1,press:.1,on:true};
const settings = {game:'valorant',wasd:true,travel:3.2,top:.1,a:profile,d:profile,w:profile,s:profile};
function window4(i,mode) {
  const t = 5000 + i*1000,samples=[];
  for (let x=-650;x<=280;x+=2) {
    const main=3.2*Math.max(0,Math.min(1,(x+500)/30,(-x-90)/30));
    const p={t:t+x,a:0,d:0,w:0,s:0};
    if (mode==='vertical'||mode==='diagonal') p[i%2?'w':'s']=main;
    if (mode==='horizontal'||mode==='diagonal') p[i%2?'a':'d']=main;
    if (mode==='walk') p.w=1;
    samples.push(p);
  }
  return {t,samples};
}

test('analog recommendations require evidence on each axis, including release-only W/S', () => {
  for (const mode of ['vertical','horizontal','diagonal']) {
    const events = Array.from({length:16},(_,i)=>window4(i,mode));
    const r = play.analyze(events,settings);
    assert.equal(r.ok,true);
    assert.equal(r.ad.ok,mode!=='vertical');
    assert.equal(r.ws.ok,mode!=='horizontal');
    assert.equal(r.motion.before.inside,16);
    assert.equal(r.motion.after.inside,16);
    assert.ok(r.points.every(p=>p.proposed.curve.length && p.baseline.axes==='wasd'));
  }
});

test('digital held and stationary clicks still have a speed estimate without millimetre suggestions', () => {
  const r=play.analyze([window4(0,'walk'),window4(1,'idle')],{digital:true,game:'cs2'});
  assert.equal(r.ok,true);
  assert.equal(r.ad,null);
  assert.equal(r.ws,null);
  assert.equal(r.motion.after,null);
  assert.deepEqual(r.motion.before,{inside:1,edge:0,outside:1,unknown:0});
  assert.equal(r.points[0].active,'W');
  assert.equal(r.points[0].baseline.speed,215);
  assert.equal(r.points[1].baseline.speed,0);
});

test('four-key reports skip missing channels and broken samples, retaining the click index', () => {
  const missing=window4(0,'walk'),gap=window4(1,'walk'),ok=window4(2,'walk');
  delete missing.samples[0].s;
  gap.samples.splice(90,40);
  const r=play.analyze([missing,gap,ok],{digital:true,game:'cs2'});
  assert.equal(r.pairs,1);
  assert.equal(r.points[0].index,2);
  assert.equal(r.points[0].t,ok.t);
});
