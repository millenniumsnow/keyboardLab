// SPDX-License-Identifier: GPL-3.0-only
// Offline A/D trace analysis in mm and ms. No device access.
(function(root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.FuzzyAnalysis = api;
})(globalThis, function () {
  'use strict';
  const keys = ['a','d'];
  const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
  const finite = (x,f) => Number.isFinite(x) ? x : f;
  const round = x => Math.round(x*1000)/1000;
  const med3 = (a,b,c) => Math.max(Math.min(a,b),Math.min(Math.max(a,b),c));
  function q(a,p=0.5) {
    if (!a.length) return 0;
    a.sort((x,y)=>x-y);
    const i=(a.length-1)*p, j=Math.floor(i);
    return a[j]+(a[Math.ceil(i)]-a[j])*(i-j);
  }
  function limits(o) {
    const travel=clamp(finite(o.travel,3.2),1,6);
    const step=clamp(finite(o.step,0.01),0.001,1);
    const rtStep=clamp(finite(o.rtStep,step),0.001,1);
    const top=clamp(finite(o.top,0),0,travel/2);
    const minA=Math.max(0.001,finite(o.actMin,step));
    const minR=Math.max(0.001,finite(o.rtMin,rtStep));
    const maxA=Math.min(travel,finite(o.actMax,travel));
    const maxR=Math.min(travel,finite(o.rtMax,travel));
    return {travel,top,step,rtStep,minA,minR,maxA,maxR};
  }
  // Split on packet loss. No interpolated event or pair spans an outage.
  function prepare(samples,opt) {
    const time=[], a=[], d=[], dt=[], breaks=new Set();
    let bad=0, gaps=0, elapsed=0, ticks=0;
    for (const s of samples || []) {
      if (!s || !Number.isFinite(s.t) || !Number.isFinite(s.a) || !Number.isFinite(s.d) ||
          Math.min(s.a,s.d)<-0.03 || Math.max(s.a,s.d)>opt.travel+0.2 ||
          (time.length && s.t<=time[time.length-1])) {
        bad++;
        if (time.length) breaks.add(time.length);
        continue;
      }
      if (time.length) dt.push(s.t-time[time.length-1]);
      time.push(s.t);
      a.push(clamp(s.a,0,opt.travel));
      d.push(clamp(s.d,0,opt.travel));
    }
    const threshold=clamp(3.5*q(dt),12,32);
    const parts=[];
    let start=0;
    for (let i=1;i<=time.length;i++) {
      const delta=time[i]-time[i-1];
      if (i===time.length || delta>threshold || breaks.has(i)) {
        if (i-start>=5) parts.push({start,end:i-1});
        if (i<time.length) gaps++;
        start=i;
      } else {
        elapsed+=delta;
        ticks++;
      }
    }
    return {time,a,d,parts,hz:elapsed?Math.round(1000*ticks/elapsed):0,gaps,bad};
  }

  // Median filtering is only for finding the intended motions. A hysteresis
  // excursion from the latest extremum also catches partial RT returns.
  // Replay always uses the unsmoothed readings, including chatter.
  function segment(src,key,part,excursion) {
    const {start,end}=part, raw=src[key], t=src.time;
    const y=new Float64Array(end-start+1);
    for (let i=start;i<=end;i++) {
      y[i-start]=med3(raw[Math.max(start,i-1)],raw[i],raw[Math.min(end,i+1)]);
    }
    const strokes=[];
    let lo=0,hi=0,pressing=false,rise;
    for (let i=1;i<y.length;i++) {
      if (!pressing) {
        if (y[i]<=y[lo]) lo=i;
        if (y[i]-y[lo]>=excursion) {
          rise=i;
          hi=i;
          pressing=true;
        }
      } else {
        if (y[i]>=y[hi]) hi=i;
        if (y[hi]-y[i]>=excursion) {
          if (t[start+i]-t[start+rise]>=10) strokes.push({key,lo,rise,hi,fall:i});
          lo=i;
          pressing=false;
        }
      }
    }
    // Last departure from a plateau. This is independent of the trigger model.
    function departure(i,bound,sign) {
      const slope=excursion/30;
      let best=i,score=0;
      for (let j=i-1;j>=bound && t[start+i]-t[start+j]<=100;j--) {
        const x=sign*(y[i]-y[j])-slope*(t[start+i]-t[start+j]);
        if (x>=score) { score=x;best=j; }
      }
      if (best===i) while (best>bound && sign*(y[best]-y[best-1])>0) best--;
      return best;
    }
    function intermediate(l,r,x,z) {
      const min=x+0.07*(z-x),max=z-0.07*(z-x);
      let count=0,last=Infinity;
      for (let j=l;j<=r;j++) {
        if (y[j]>min && y[j]<max && Math.abs(y[j]-last)>=0.01) {
          count++;
          last=y[j];
        }
      }
      return count;
    }
    for (let i=0;i<strokes.length;i++) {
      const s=strokes[i],next=strokes[i+1];
      const down=departure(s.rise,s.lo,1);
      const up=departure(s.fall,s.hi,-1);
      const valley=next?next.lo:lo;
      let held=s.rise,rested=s.fall;
      while (held<s.hi && y[held]<y[s.hi]-0.05) held++;
      while (rested<valley && y[rested]>y[valley]+0.05) rested++;
      s.down=t[start+down];
      s.up=t[start+up];
      s.center=(t[start+s.rise]+t[start+s.fall])/2;
      s.held=start+held;
      s.endHold=start+up;
      s.rested=start+rested;
      s.begin=start+down;
      s.peak=y[s.hi];
      s.base=y[s.lo];
      s.pressLevels=intermediate(s.lo,s.hi,s.base,s.peak);
      s.releaseLevels=intermediate(s.hi,rested,y[valley],s.peak);
    }
    // Ignore incomplete boundary strokes. Keep ordinary noise in scope.
    let from=start,to=end;
    if (strokes.length) {
      if (y[0]>excursion) from+=strokes[0].lo;
      if (pressing) to=start+lo;
    } else if (pressing || y[0]>excursion) to=start-1;
    return {key,from,to,strokes};
  }
  function inspect(samples,opts) {
    const opt=limits(opts), src=prepare(samples,opt);
    const excursion=clamp(opt.travel*0.13,0.3,0.5);
    const runs=[], pairs=[], strokes={a:0,d:0}, analog={a:[],d:[]};
    for (const part of src.parts) {
      const list=[];
      for (const key of keys) {
        const run=segment(src,key,part,excursion);
        runs.push(run);
        strokes[key]+=run.strokes.length;
        for (const s of run.strokes) {
          analog[key].push(Math.min(s.pressLevels,s.releaseLevels));
          list.push(s);
        }
      }
      list.sort((a,b)=>a.down-b.down);
      for (let i=1;i<list.length;i++) {
        const p=list[i-1],n=list[i],delta=n.down-p.up;
        if (p.key!==n.key && n.down-p.down>=15 && n.up>p.up &&
            delta>=-150 && delta<=200) pairs.push([p,n]);
      }
    }
    const summary={pairs:pairs.length,strokes,hz:src.hz};
    return {src,runs,pairs,opt,summary,analog};
  }
  function count(samples,options={}) {return inspect(samples,options).summary;}

  // Guard bands from resting depth and measured within-stroke fluctuations.
  function noise(data) {
    const rests=[],dips=[],rises=[];
    for (const run of data.runs) {
      const y=data.src[run.key];
      function plateau(from,to,atRest) {
        if (to<from) return;
        let min=y[from],max=min,down=0,up=0;
        for (let i=from+1;i<=to;i++) {
          down=Math.max(down,max-y[i]);
          up=Math.max(up,y[i]-min);
          min=Math.min(min,y[i]);
          max=Math.max(max,y[i]);
        }
        if (atRest) {
          if (min<=data.opt.top+0.2) rests.push(max);
          rises.push(up);
        } else dips.push(down);
      }
      let from=run.from;
      for (const s of run.strokes) {
        plateau(from,s.begin,true);
        plateau(s.held,s.endHold,false);
        from=s.rested;
      }
      plateau(from,run.to,true);
    }
    return {idle:q(rests,0.9),heldDrop:q(dips,0.9),rebound:q(rises,0.9)};
  }

  function crossing(t,y,i,threshold) {
    const slope=y[i]-y[i-1];
    return slope?t[i-1]+(t[i]-t[i-1])*clamp((threshold-y[i-1])/slope,0,1):t[i];
  }

  // Continuous RT. After a release, move by 'press' from the shallowest
  // point until reaching the top zone. While active, 'release' is measured
  // from the deepest point so far. Return to rest resets first actuation.
  function replay(data,profiles) {
    const {time}=data.src;
    const release=[],first=[],overlap=[],gap=[],mismatch=[];
    const tolerance=Math.max(8,2000/data.src.hz);
    let errors=0,rearmed=0;
    for (const r of data.runs) {
      const cfg=profiles[r.key],y=data.src[r.key];
      const top=Math.min(data.opt.top,cfg.actuation-0.0001);
      let active=false,rapid=false,anchor=0,down=0;
      const pulses=[];
      for (let i=r.from;i<=r.to;i++) {
        const v=y[i];
        if (active) {
          if (v>anchor) anchor=v;
          const threshold=cfg.on?Math.max(top,anchor-cfg.release):cfg.actuation;
          if (cfg.on?v<=threshold+1e-8:v<threshold-1e-8) {
            pulses.push({down,up:crossing(time,y,i,threshold)});
            active=false;
            rapid=cfg.on && v>top;
            anchor=v;
          }
        } else {
          if (v<=top) rapid=false;
          if (v<anchor) anchor=v;
          const threshold=rapid?anchor+cfg.press:cfg.actuation;
          if (v>=threshold-1e-8) {
            down=i===r.from?time[i]:crossing(time,y,i,threshold);
            active=true;
            if (rapid) rearmed++;
            anchor=v;
          }
        }
      }
      if (active) pulses.push({down,up:Infinity});
      // One pulse must cover each intended stroke's midpoint. Count missed
      // strokes, extra pulses, and releases well before the intended return.
      let j=0,matched=0;
      for (const s of r.strokes) {
        s.event=null;
        while (j<pulses.length && pulses[j].up<s.center) j++;
        const p=pulses[j];
        if (!p || p.down>s.center) continue;
        matched++;
        j++;
        if (!Number.isFinite(p.up) || p.down<s.down-tolerance || p.up<s.up-tolerance) {
          errors++;
          continue;
        }
        s.event=p;
        first.push(Math.max(0,p.down-s.down));
        release.push(Math.max(0,p.up-s.up));
      }
      errors+=r.strokes.length+pulses.length-2*matched;
    }
    for (const [p,n] of data.pairs) {
      if (!p.event || !n.event) continue;
      const delta=n.event.down-p.event.up;
      gap.push(Math.max(0,delta));
      overlap.push(Math.max(0,-delta));
      mismatch.push(Math.abs(delta));
    }
    const median=xs=>xs.length?round(q(xs)):null;
    return {delay:median(release),pressDelay:median(first),
      overlap:median(overlap),gap:median(gap),errors,rearmed,
      switches:gap.length,validPairs:gap.length,tail:round(q(release,0.9)),mismatch:round(q(mismatch,0.9))};
  }

  function profile(opt,key) {
    const s=opt[key]||opt;
    return {actuation:Math.max(0.001,finite(s.actuation,0.5)),
            press:Math.max(0.001,finite(s.press,0.15)),
            release:Math.max(0.001,finite(s.release,0.15)),on:s.on!==false};
  }
  function analyze(samples,options={}) {
    const data=inspect(samples,options);
    const {src,pairs,summary,opt,analog}=data;
    const {hz,strokes}=summary;
    const fail=reason=>({...summary,ok:false,reason,confidence:'低',notes:[],
                         recommended:null,current:null,optimized:null});
    if (src.bad>Math.max(5,src.time.length/20)) return fail('时间戳或键程数据异常，请检查设备与总行程。');
    if (pairs.length<6 || keys.some(k=>pairs.filter(p=>p[0].key===k).length<2))
      return fail('请交替按下并松开 A、D，完成至少 6 次换向，每个方向至少 2 次。');
    if (pairs.length < 0.42*(strokes.a+strokes.d-1))
      return fail('单独按键或间隔过长的动作太多。请连续左右换向，松开一侧后尽快按下另一侧，避免在测试时打字。');
    if (hz<100) return fail('采样率低于 100 Hz，无法可靠估算触发时间。请关闭其他键盘监测工具再试。');
    const levels=Math.min(q(analog.a),q(analog.d));
    if (levels<1)
      return fail('缺少按压或回弹的中间键程，请确认已读取连续深度并重新采样。');
    if (opt.maxA<opt.minA || opt.maxR<opt.minR) return fail('键盘的行程范围无效。');
    const base={a:profile(options,'a'),d:profile(options,'d')};
    const current=replay(data,base);
    const n=noise(data);
    const [margin,weight]=options.preference==='speed'?[0.025,0.12]:
      options.preference==='stable'?[0.10,0.22]:[0.055,0.18];
    const axes=['actuation','release','press'];
    const safe={
      actuation:Math.max(opt.top,n.idle)+1.4*margin,
      release:n.heldDrop+margin,press:n.rebound+1.2*margin
    };
    // Coordinate search on supported ticks. Include measured noise and both
    // current profiles. Extra pulses cost more than small timing improvements.
    function tick(k,x) {
      const a=k==='actuation';
      const min=a?opt.minA:opt.minR,max=a?opt.maxA:opt.maxR;
      const inc=a?opt.step:opt.rtStep;
      const i=clamp(Math.ceil((x-min)/inc-1e-7),0,Math.floor((max-min)/inc+1e-7));
      return round(min+i*inc);
    }
    let best={on:true},result,score=Infinity;
    for (const k of axes) best[k]=tick(k,safe[k]);
    function attempt(p) {
      const r=replay(data,{a:p,d:p});
      if (r.switches<Math.ceil(pairs.length*0.65)) return;
      let loss=10000*r.errors+200*(pairs.length-r.switches)+
        r.delay+0.35*r.tail+0.42*r.pressDelay+weight*(r.overlap+r.gap+0.3*r.mismatch);
      for (const k of axes) {
        const diff=p[k]-tick(k,safe[k]);
        loss+=diff<0?-diff*180:diff*3;
      }
      if (loss<score-1e-7) {score=loss;result=r;best=p;}
    }
    attempt(best);
    for (const k of keys) {
      const p={on:true};
      for (const axis of axes) p[axis]=tick(axis,base[k][axis]);
      attempt(p);
    }
    for (let pass=0;pass<2;pass++) {
      for (const axis of axes) {
        const g=safe[axis];
        const values=[0,0.03,0.05,0.08,0.1,0.15,0.2,0.3,0.4,0.6,0.8,1,
                      g/2,g-0.025,g,g+0.025,g+0.05,g+0.1,
                      base.a[axis],base.d[axis]];
        for (const x of new Set(values.map(v=>tick(axis,v)))) {
          if (x!==best[axis]) attempt({...best,[axis]:x});
        }
      }
    }
    if (!result || result.errors>(strokes.a+strokes.d)*0.25)
      return fail('有效触发不足或抖动过多。请先放松手指，再清晰交替按压 A、D 后重测。');
    const confidence=result.errors || hz<150 || levels<3 || pairs.length<10 || src.gaps>pairs.length/3?'低':
      pairs.length>=20 && hz>=250 && !src.gaps && !src.bad?'高':'中';
    const notes=[
      '按连续 RT 模型回放键程，延迟从手指开始回抬算起。实际游戏急停还受游戏机制和帧率影响。',
      '参考采样间隔约 '+(1000/hz).toFixed(1)+' ms，阈值穿越时刻为线性插值估计。'
    ];
    if (!result.rearmed) notes.push('未观察到半程再次按下，RT 按下值主要依据静止抖动估算。');
    if (levels<3 || pairs.length<10) notes.push('键程中间样本或换向次数偏少，建议在稳定连接下完成至少 20 次换向。');
    if (src.gaps) notes.push('已排除跨越 '+src.gaps+' 处采样中断的换向。');
    if (result.errors) notes.push('回放仍有 '+result.errors+' 次异常，请增加样本并复测。');
    if (!base.a.on || !base.d.on) notes.push('当前有按键未启用 RT，建议值需要开启连续 RT。');
    if (current.delay!==null && current.delay<result.delay)
      notes.push('为避免误触或改善衔接，建议值会增加估算松键延迟。');
    return {...summary,ok:true,reason:'',recommended:best,current,optimized:result,confidence,notes,noise:n};
  }
  return Object.freeze({analyze,count,progress:count});
});
