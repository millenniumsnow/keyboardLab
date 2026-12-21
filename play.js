// SPDX-License-Identifier: GPL-3.0-only
// Offline analysis of A/D depth windows around independent left clicks (mm, ms).
// No game state is available. All times below describe input, not velocity.
(function (root, factory) {
  const node=typeof module==='object' && module.exports;
  const api = factory(node ? require('./movement.js') : root.FuzzyMovement,
    node ? require('./rog-analysis.js') : root.RogAnalysis);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FuzzyPlay = api;
})(globalThis, function (movement,rogAnalysis) {
  'use strict';
  const keys=['a','d'], axes=['actuation','press','release'];
  const opposite=k=>k==='a'?'d':'a';
  const clamp=(v,lo,hi)=>Math.min(hi,Math.max(lo,v));
  const finite=(v,f)=>Number.isFinite(v)?v:f;
  const round=v=>Math.round(1000*v)/1000;
  function q(list,p=.5) {
    if (!list.length) return null;
    list.sort((a,b)=>a-b);
    const i=(list.length-1)*p, left=Math.floor(i);
    return round(list[left]+(list[Math.ceil(i)]-list[left])*(i-left));
  }
  function profile(cfg={}) {
    return {actuation:Math.max(.001,finite(cfg.actuation,.1)),on:cfg.on!==false,
      press:Math.max(.001,finite(cfg.press,.1)),release:Math.max(.001,finite(cfg.release,.1))};
  }
  // These limits select recognizable gestures, not a game's stopping time.
  const first=-240,last=100,reverseWindow=110,minHold=50;
  function readWindow(event,index,travel) {
    if (!event || !Number.isFinite(event.t) || !Array.isArray(event.samples)) return null;
    const time=[],a=[],d=[],dt=[];
    for (const s of event.samples) {
      if (!s || ![s.t,s.a,s.d].every(Number.isFinite) ||
          Math.min(s.a,s.d)<-.03 || Math.max(s.a,s.d)>travel+.2) return null;
      const t=s.t-event.t;
      if (time.length) {
        const step=t-time.at(-1);
        if (step<=0) return null;
        dt.push(step);
      }
      time.push(t); a.push(clamp(s.a,0,travel)); d.push(clamp(s.d,0,travel));
    }
    if (time.length<12 || time[0]>-minHold || time.at(-1)<10) return null;
    const hz=Math.round(1000*dt.length/(time.at(-1)-time[0]));
    const gap=clamp(3.5*q(dt),12,32);
    if (dt.some(step=>step>gap)) return null;
    return {index,t:event.t,time,a,d,hz};
  }

  // Segment without looking at the trigger settings. Include a held key at the
  // left edge and a reverse key that is still pressed when the window ends.
  function motions(y,time,excursion) {
    const smooth=y.map((v,i)=>i && i+1<y.length?
      clamp(v,Math.min(y[i-1],y[i+1]),Math.max(y[i-1],y[i+1])):v);
    const out=[];
    let anchor=0,start=smooth[0]>=excursion?0:-1;
    function departure(i,direction) {
      let best=i,value=0;
      for (let j=i-1;j>=anchor && time[i]-time[j]<=110;j--) {
        const v=direction*(smooth[i]-smooth[j])-excursion*(time[i]-time[j])/40;
        if (v>value) {best=j;value=v;}
      }
      return best===i?anchor:best;
    }
    for (let i=1;i<smooth.length;i++) {
      if (start<0) {
        if (smooth[i]<=smooth[anchor]) anchor=i;
        if (smooth[i]-smooth[anchor]>=excursion) {
          start=departure(i,1);anchor=i;
        }
      } else {
        if (smooth[i]>=smooth[anchor]) anchor=i;
        if (smooth[anchor]-smooth[i]>=excursion) {
          const up=departure(i,-1);
          out.push({start,down:time[start],up:time[up],lift:up,peak:smooth[anchor]});
          anchor=i;start=-1;
        }
      }
    }
    if (start>=0) out.push({start,down:time[start],up:Infinity,peak:smooth[anchor]});
    for (let i=0;i<out.length;i++) {
      const s=out[i];
      s.next=out[i+1]?.down??Infinity;
      if (!Number.isFinite(s.up)) continue;
      // A binary switch with jitter at its endpoints is not an analog release.
      let end=s.lift;
      while (end+1<time.length && time[end+1]<=Math.min(s.next,s.up+150)) end++;
      let low=s.peak;
      for (let j=s.lift;j<=end;j++) low=Math.min(low,smooth[j]);
      const band=(s.peak-low)*.08;
      let prev=Infinity;
      s.levels=0;
      for (let j=s.lift;j<=end;j++) {
        const v=smooth[j];
        if (v<s.peak-band && v>low+band && Math.abs(v-prev)>.01) {
          prev=v;s.levels++;
        }
      }
    }
    return out;
  }
  function identify(w,travel) {
    const excursion=clamp(travel*.10,.25,.45);
    const traces={};
    for (const k of keys) traces[k]=motions(w[k],w.time,excursion);
    const choices=[];
    for (const key of keys) {
      const other=traces[opposite(key)];
      for (const s of traces[key]) {
        if (s.up<first || s.up>last || s.down> -30 || s.up-s.down<minHold ||
            s.next<=0 || s.next-s.up<18) continue;
        // Require some solo movement. A brief tap just after an earlier lift
        // belongs to that change of direction, even if released before click.
        const prior=other.find(p=>p.down+30<s.down && p.up-p.down>=minHold &&
          Math.abs(p.up-s.down)<=reverseWindow && p.up>=first && p.up<s.up);
        if (prior && s.up-s.down<=150) continue;
        const reverse=other.find(p=>p.down>=s.down+30 && p.start>0 &&
          Math.abs(p.down-s.up)<=reverseWindow && p.up-p.down>=6);
        if (other.some(p=>p!==reverse && p.down<=s.up && p.up>s.up-25)) continue;
        if (other.some(p=>p!==reverse && p.down>s.up && p.down<=0)) continue;
        const distance=Math.abs(s.up)+(s.up>0?15:0);
        choices.push({key,s,reverse,distance});
      }
    }
    if (!choices.length) return false;
    Object.assign(w,choices.sort((a,b)=>a.distance-b.distance)[0]);
    w.traces=traces;
    return true;
  }

  // Estimate unintended motion on held and rested plateaux, never on ramps.
  function noise(windows,top) {
    const rests=[],dips=[],rebounds=[];
    for (const w of windows) {
      const {time,s,key}=w, y=w[key];
      let first=s.lift;
      while (first>0 && time[first-1]>=Math.max(s.down,s.up-125) && y[first-1]>=s.peak-.32) first--;
      let peak=y[first],drop=0;
      for (let i=first;i<=s.lift;i++) {
        peak=Math.max(peak,y[i]); drop=Math.max(drop,peak-y[i]);
      }
      dips.push(drop);
      for (const k of keys) {
        const raw=w[k];
        let from=time[0];
        for (const p of [...w.traces[k],{down:time.at(-1)}]) {
          let hi=0,lo=Infinity,rise=0,n=0;
          for (let i=0;i<time.length;i++) {
            if (time[i]<from || time[i]>p.down) continue;
            lo=Math.min(lo,raw[i]);hi=Math.max(hi,raw[i]);
            rise=Math.max(rise,raw[i]-lo);n++;
          }
          if (n>=5) {
            if (lo<=top+.1) rests.push(hi);
            rebounds.push(rise);
          }
          from=p.up+95;
        }
      }
    }
    return {idle:q(rests,.9)??0,drop:q(dips,.9)??0,rise:q(rebounds,.9)??0};
  }
  // Simulate each channel independently on unsmoothed samples. RT uses a
  // running peak while active and a running valley after a partial return.
  function pulses(w,k,cfg,top) {
    const y=w[k],t=w.time,events=[];
    const reset=Math.min(top,cfg.actuation-.0001);
    let down=null,anchor=0,rapid=false;
    for (let i=0;i<y.length;i++) {
      const x=y[i];
      let threshold;
      if (down!==null) {
        anchor=Math.max(anchor,x);
        threshold=cfg.on?Math.max(reset,anchor-cfg.release):cfg.actuation;
        if (cfg.on?x>threshold+1e-8:x>=threshold-1e-8) continue;
      } else {
        if (x<=reset) rapid=false;
        anchor=Math.min(anchor,x);
        threshold=rapid?anchor+cfg.press:cfg.actuation;
        if (x<threshold-1e-8) continue;
      }
      const crossing=i && x!==y[i-1]?t[i-1]+(t[i]-t[i-1])*
        clamp((threshold-y[i-1])/(x-y[i-1]),0,1):t[i];
      if (down!==null) {
        events.push({down,up:crossing,rapid});
        down=null;rapid=cfg.on && x>reset;
      } else down=crossing;
      anchor=x;
    }
    if (down!==null) events.push({down,up:Infinity,rapid});
    return events;
  }
  function evaluate(w,profiles,top) {
    const {s,key,reverse}=w,opp=opposite(key);
    const original=pulses(w,key,profiles[key],top),other=pulses(w,opp,profiles[opp],top);
    const tolerance=Math.max(7,2000/w.hz);
    const p=original.find(p=>p.down<s.up && p.up>=s.up-tolerance &&
      p.up<Math.min(s.next,s.up+165));
    if (!p) return null;
    const rev=reverse && other.find(r=>r.down>=reverse.down-tolerance &&
      r.down<=Math.min(reverse.down+100,reverse.up) && r.up>reverse.down);
    const atClick=p=>p.down<=0 && p.up>0;
    const state=original.some(atClick)?(other.some(atClick)?'both':'late'):
      (other.some(atClick)?'reverse':'neutral');
    let errors=0;
    for (const k of keys) {
      const observed=k===key?original:other;
      for (const event of observed) {
        if (event.up<s.up-120 || event.down>Math.max(0,s.up)+40) continue;
        if (!w.traces[k].some(m=>event.down<=m.up && event.up>=m.down &&
          (event.up>=m.up-tolerance || m.up>Math.max(s.up,0)+40))) errors++;
      }
    }
    let velocityPenalty=0;
    if(w.sim) {
      const x=movement.simulate({...w.sim.rest,[key]:original,[opp]:other},w.sim.options);
      // Smooth loss only above the uncertainty band. Ignore unknown prehistory.
      if(x.state==='outside') velocityPenalty=(x.pct-x.threshold-3)*.45;
    }
    return {velocityPenalty,offset:round(-p.up),delay:Math.max(0,p.up-s.up),state,errors,
      missed:!!reverse && !rev,reverseGap:rev?rev.down-p.up:null,
      rapid:p.rapid || !!rev?.rapid,
      pressDelay:s.start?Math.max(0,p.down-s.down):null};
  }
  function summarize(rows) {
    const gaps=rows.map(x=>x.reverseGap).filter(Number.isFinite);
    const result={delay:q(rows.map(x=>x.delay)),offset:q(rows.map(x=>x.offset)),
      neutral:0,late:0,reverse:0,both:0,reverseAction:gaps.length,reverseGap:q(gaps),
      errors:0,missed:0,rearmed:0};
    for (const row of rows) {
      result[row.state]++; result.errors+=row.errors;
      if (row.missed) result.missed++;
      if (row.rapid) result.rearmed++;
    }
    return result;
  }

  function optimize(events,opts={}) {
    const travel=clamp(finite(opts.travel,3.2),1,6),top=clamp(finite(opts.top,0),0,travel/2);
    const base={a:profile(opts.a||opts),d:profile(opts.d||opts)};
    const windows=[],baseline=[],rates=[],strokes={a:0,d:0};
    let interrupted=0,digital=0,slow=0;
    if (!Array.isArray(events)) events=[];
    events.forEach((event,index)=>{
      const w=readWindow(event,index,travel);
      if (!w) {interrupted++;return;}
      rates.push(w.hz);
      if (w.hz<100) {slow++;return;}
      if(event.sim) w.sim=event.sim;
      if (!identify(w,travel)) return;
      if (!w.s.levels) {digital++;return;}
      const old=evaluate(w,base,top);
      if (!old) return;
      windows.push(w);baseline.push(old);strokes[w.key]++;
    });
    const pairs=windows.length;
    const hz=Math.round(q(windows.length?windows.map(w=>w.hz):rates)??0);
    const current=pairs?summarize(baseline):null;
    const points=windows.map((w,i)=>({index:w.index,t:w.t,key:w.key,offset:baseline[i].offset,
      state:baseline[i].state,reverseGap:baseline[i].reverseGap,after:null}));
    const fail=reason=>({ok:false,reason,hz,strokes,pairs,current,points,
      recommended:null,optimized:null,confidence:'低',notes:[]});
    if (pairs<12 || Math.min(strokes.a,strokes.d)<3) {
      if (slow && !pairs) return fail('采样率低于 100 Hz，请检查 USB 连接并关闭其他键程监测工具。');
      if (digital && pairs<12) return fail('缺少回弹过程的中间键程，请确认设备持续上报按压深度。');
      if (interrupted && !pairs) return fail('采样中断或数据不完整，请确认键盘连接后重试。');
      return fail('需要至少 12 次横移松键附近的独立点击，A、D 各至少 3 次。已匹配 A '+strokes.a+' 次、D '+strokes.d+' 次。按住不松或与点击间隔太远的动作不计入。');
    }
    const step=clamp(finite(opts.step,.005),.001,1);
    const act=[Math.max(.001,finite(opts.actMin,step)),Math.min(travel,finite(opts.actMax,travel)),step];
    const rtStep=clamp(finite(opts.rtStep,step),.001,1);
    const rt=[Math.max(.001,finite(opts.rtMin,rtStep)),Math.min(travel,finite(opts.rtMax,travel)),rtStep];
    if (act[0]>act[1] || rt[0]>rt[1]) return fail('键盘的行程范围无效。');
    function tick(axis,x) {
      const [min,max,inc]=axis==='actuation'?act:rt;
      const index=clamp(Math.ceil((x-min)/inc-1e-7),0,Math.floor((max-min)/inc+1e-7));
      return round(min+inc*index);
    }
    const cs=opts.game==='cs2';
    const n=noise(windows,top),speed=opts.preference==='speed',stable=opts.preference==='stable';
    const margin=speed?.025:stable?.1:.055;
    const safe={actuation:Math.max(top,n.idle+margin),press:n.rise+margin*1.2,release:n.drop+margin};
    if (safe.actuation>act[1] || Math.max(safe.press,safe.release)>rt[1])
      return fail('按键波动超过可调范围，请检查键盘读数后重新采集。');
    for (const axis of axes) safe[axis]=tick(axis,safe[axis]);
    const interval=1000/hz;
    let recommended=null,optimized=null,rows=null,best=Infinity;
    // Replay the same identified movements under every candidate. No reward
    // for making the counter-key inactive at click. Losing a press costs more
    // than reducing a timing difference on a different click.
    function attempt(cfg) {
      const profile={...cfg,on:true};
      const candidate=[];
      let loss=0;
      for (const w of windows) {
        const x=evaluate(w,{a:profile,d:profile},top);
        if (!x) return;
        candidate.push(x);
        loss+=x.velocityPenalty+1000*(x.errors+Number(x.missed))+x.delay+.24*(x.pressDelay||0);
        loss+=Math.max(0,-x.offset)*(cs?1:2);
        if (cs && x.reverseGap!==null) {
          loss+=.8*Math.abs(x.reverseGap)+Math.max(0,x.reverseGap-x.offset);
        }
      }
      loss/=pairs;
      for (const axis of axes) {
        loss+=(cfg[axis]-safe[axis])*.35;
        if (!speed && base.a.on && base.d.on && base.a[axis]===base.d[axis] &&
            cfg[axis]!==base.a[axis]) loss+=interval*(axis==='release'?1:.25);
      }
      if (loss<best-1e-7) {
        best=loss;recommended=cfg;rows=candidate;
      }
    }
    attempt(safe);
    for (const key of keys) {
      const cfg={};
      for (const axis of axes) cfg[axis]=Math.max(safe[axis],tick(axis,base[key][axis]));
      attempt(cfg);
    }
    for (let pass=0;pass<2;pass++) {
      for (const axis of axes) {
        const floor=safe[axis];
        const values=[floor,floor+.025,floor+.05,floor+.10,.1,.15,.2,.3,.4,.6,.8,1,base.a[axis],base.d[axis]];
        for (const v of new Set(values.map(x=>tick(axis,x)))) {
          if (v>=floor && v!==recommended?.[axis]) attempt({...recommended||safe,[axis]:v});
        }
      }
    }
    if (!rows) return fail('无法用同一组安全阈值回放这些动作，请重新采集更完整的横移和松键。');
    optimized=summarize(rows);
    if ((optimized.errors+optimized.missed)>pairs*.25)
      return fail('回放中存在较多重复触发或漏触，请检查键程稳定性并重新采集。');
    rows.forEach((row,i)=>{points[i].after=row.offset;});
    const levels=q(windows.map(w=>w.s.levels));
    const confidence=hz<150 || levels<3 || optimized.errors || optimized.missed || pairs<20?'低':
      hz>=250 && pairs>=40 && Math.min(strokes.a,strokes.d)>=10 && !interrupted?'高':'中';
    const notes=[
      '松键延迟从开始抬起算到模拟复位，时间差取中位数。使用连续 RT 回放，无法确认角色速度和开火时刻。',
      Math.abs(current.delay-optimized.delay)<interval?'松键差异小于一次采样间隔，建议以手感和复测为准。':
        optimized.delay<current.delay?'建议设置在相同动作下预计更早复位，请实战复测。':'为减少误触或改善换向，建议设置可能增加松键延迟。',
      '选取持续约 50 ms 以上、在点击前 240 ms 至后 100 ms 开始抬起的横移。反向动作按抬起前后 110 ms 内的起按识别。这些范围只用于筛选动作。',
      cs?'优先兼顾原方向及时复位和反向键衔接，不把点击时按着反向键计作错误。':
        '重点比较原方向复位与点击的先后。单纯松键也有效，不要求反向输入。'
    ];
    if (cs && current.reverseAction<3) notes.push('反向输入样本较少，本次建议主要依据松键时序。');
    if (!optimized.rearmed) notes.push('未观察到半程重新触发，RT 按下值依据抖动和现有设置估算。');
    if (!base.a.on || !base.d.on) notes.push('当前有按键未启用 RT，建议值需要开启连续 RT。');
    if (interrupted) notes.push('已排除 '+interrupted+' 段采样中断或数据不完整的记录。');
    if (optimized.errors || optimized.missed) notes.push('建议值仍有疑似重复触发或漏触，请增加样本复测。');
    return {ok:true,reason:'',hz,pairs,strokes,recommended,current,optimized,confidence,notes,points};
  }
  // Full four-key mode keeps one movement estimate per accepted first click,
  // including held keys and stationary clicks. Only clear releases train RT.
  const directions=['a','d','w','s'];
  function intervals(w,key,cfg,opts) {
    if (!opts.digital) return pulses(w,key,profile(cfg),opts.top||0);
    const out=[];
    let down=null;
    for(let i=0;i<w.time.length;i++) {
      if(w[key][i]===1 && down===null)down=w.time[i];
      if(w[key][i]===0 && down!==null){out.push({down,up:w.time[i]});down=null;}
    }
    if(down!==null)out.push({down,up:Infinity});
    return out;
  }
  function prepare(evt,index,opts) {
    const win=readWindow(evt,index,opts.digital?1:opts.travel||3.2);
    if(!win || win.hz<60)return null;
    // Keep the movement channels separate from the detected stroke w.s.
    const channels={time:win.time,a:win.a,d:win.d,w:[],s:[]};
    for(const sample of evt.samples) {
      for(const k of ['w','s']) {
        const x=sample[k];
        if(!Number.isFinite(x)||x<0||x>(opts.travel||3.2)+.2)return null;
        channels[k].push(x);
      }
      if(opts.digital && !directions.every(k=>sample[k]===0||sample[k]===1))return null;
    }
    const intervalsByKey={};
    for(const k of directions)intervalsByKey[k]=intervals(channels,k,opts[k],opts);
    const settings={...opts.model,game:opts.game,start:win.time[0],end:win.time.at(-1),curve:true,edge:3};
    return {evt,index,channels,pulses:intervalsByKey,settings,hz:win.hz};
  }
  function tune(entries,opts,vertical) {
    if(opts.digital)return null;
    const events=entries.map(({evt,pulses,settings})=>{
      const samples=!vertical?evt.samples:evt.samples.map(p=>({t:p.t,a:p.w,d:p.s}));
      // Rotation and reflection preserve speed in both planar models.
      const rest=vertical?{w:pulses.a,s:pulses.d}:{w:pulses.w,s:pulses.s};
      return {t:evt.t,samples,sim:{rest,options:{...settings,curve:false}}};
    });
    const r=optimize(events,vertical?{...opts,a:opts.w,d:opts.s}:opts);
    const {points,...compact}=r;
    if(vertical) {
      const rename=s=>s.replace(/A/g,'W').replace(/D/g,'S').replace(/横移/g,'纵移');
      compact.reason=rename(compact.reason);
      compact.notes=compact.notes.map(rename);
    }
    return {summary:compact,matched:new Map(points.map(pt=>[pt.index,{key:vertical?(pt.key==='a'?'w':'s'):pt.key,
      offset:pt.offset,reverseGap:pt.reverseGap,after:pt.after}]))};
  }
  function count(points,field) {
    const c={inside:0,edge:0,outside:0,unknown:0};
    for (const p of points)c[p[field].state]++;
    return c;
  }
  function analyze(events,opts={}) {
    if(opts.rog)opts={...opts,digital:true,wasd:true};
    if(!opts.wasd && !opts.digital && !(Array.isArray(events?.[0]?.samples)&&events[0].samples.some(p=>p?.w!==undefined || p?.s!==undefined)))
      return optimize(events,opts);
    if(!Array.isArray(events))events=[];
    const items=events.map((e,i)=>prepare(e,i,opts)).filter(Boolean);
    if(!items.length)return {ok:false,pairs:0,reason:'没有可用的四键采样。请检查前台窗口、键盘连接及采样连续性。'};
    const horizontal=tune(items,opts,false), vertical=tune(items,opts,true);
    const ad=horizontal?.summary??null,ws=vertical?.summary??null;
    let hasRec=!!(ad?.ok||ws?.ok);
    const points=items.map(({evt,index,channels,pulses:original,settings},i)=>{
      const baseline=movement.simulate(original,settings);
      const candidate={...original};
      for(const k of directions) {
        const rec=('ad'.includes(k)?ad:ws)?.recommended;
        if(rec)candidate[k]=intervals(channels,k,{...rec,on:true},opts);
      }
      const proposed=hasRec?movement.simulate(candidate,settings):null;
      const active=directions.filter(k=>original[k].some(x=>x.down<=0 && x.up>0)).join('').toUpperCase();
      const moving=directions.filter(k=>original[k].some(x=>x.down<0 && x.up>=-320)).join('').toUpperCase();
      const releases=[horizontal?.matched.get(i),vertical?.matched.get(i)].filter(Boolean);
      return {index,t:evt.t,baseline,proposed,active,moving,releases};
    });
    const before=count(points,'baseline'),after=hasRec?count(points,'proposed'):null;
    const {unit,maxSpeed,threshold}=points[0].baseline;
    const hz=Math.round(q(items.map(i=>i.hz)));
    const whileMoving=points.filter(p=>p.moving);
    const recent={total:whileMoving.length,before:count(whileMoving,'baseline'),after:hasRec?count(whileMoving,'proposed'):null};
    const notes=['每组左键首次按下记作 0 ms。模型按地面跑动模拟四键合成速度，无法判断实际开火、命中、跳跃、蹲走、受阻或视角变化。',
      '速度在阈值上下 3 个百分点内标记为临界。历史太短时不判定。移动速度仅为估算。',
      '模拟使用可调整的移速上限与判定阈值。硬件扫描、鼠标和系统延迟都会影响结果。'];
    let rog=null;
    if(opts.rog){
      const {ad,ws,decisions}=rogAnalysis.analyze(items.map(i=>i.evt),opts);
      rog={ad,ws};
      points.forEach((point,i)=>point.rogDecision=decisions[i]);
      notes.push('ROG 75 HE 仅上报一个活动键。移速按 Windows 四键状态回放，键程独立筛选。没有读取板载设置，不预测调整后的移速。');
    }else if(opts.digital)notes.push('通用模式只读取 Windows WASD 开关状态，无毫米键程或 RT 建议。');
    else notes.push('分别优化 A/D、W/S，同组共用建议值。调整一组时另一组保留原配置，随后再对两组建议同时回放。');
    if(after && after.outside>before.outside) notes.push('两组合并回放后超出区间的次数增加，优先保留原设置。');
    if(events.length>items.length)notes.push('已跳过 '+(events.length-items.length)+' 组缺帧、无效或不连续的点击。');
    return {ok:true,reason:'',pairs:points.length,points,hz,notes,ad,ws,rog,
      motion:{unit,maxSpeed,threshold,before,after,moving:recent.total,recent}};
  }
  return Object.freeze({analyze});
});
