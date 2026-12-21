// SPDX-License-Identifier: GPL-3.0-only
// M705 single-key telemetry. Windows edges are the baseline, never a depth.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.RogAnalysis=api;
})(globalThis,function(){
  'use strict';
  const keys=['a','d','w','s'];
  const tick=x=>Math.ceil(x*100-1e-7)/100;
  const quantile=(arr,p)=>arr.slice().sort((a,b)=>a-b)[Math.floor((arr.length-1)*p)];
  // Only Windows release edges identify candidates. A zero from a different
  // channel may just mean the firmware has switched its single depth stream.
  function inspect(e,i,key){
    const s=e.samples,d=e.depths,up=s[i].t;
    let j=i-1;
    while(j>0&&s[j-1][key])j--;
    const down=s[j].t;
    if(!j)return '缺少按下起点';
    if(up-down<50)return '按住不足 50 ms';
    // Keep a previously held direction, but reject a new press or retrigger.
    if(s.some((p,n)=>n&&p.t>=down-30&&p.t<=up+45&&keys.some(k=>
      k===key ? p[k]&&(n<j||n>=i) : p[k]&&!s[n-1][k])))return '按键交叠或复按';
    const near=d.filter(p=>p.t>=down-90&&p.t<=up+130);
    const values=near.filter(p=>p.key===key);
    let start=values.findIndex(p=>p.t>=down-15&&p.mm>0);
    if(start<0||values[start].t>down+25)return '按下键程缺失';
    while(start>0&&values[start-1].mm>0)start--;
    const first=values[start].t;
    if(start>0&&values[start].t-values[start-1].t<=25)start--;
    const end=values.findIndex((p,n)=>n>start&&p.mm===0);
    if(end<0||values[end].t<up-12||values[end].t>up+125)return '回弹未确认';
    if(near.some(p=>p.key!==key&&p.mm>0&&p.t>=first&&p.t<=values[end].t))
      return '键程切换到其他键';
    const r=values.slice(start,end+1);
    if(r.length<9||r.some((p,n)=>n&&(p.t<=r[n-1].t||p.t-r[n-1].t>26)))return '采样不足或断流';
    const interval=(r.at(-1).t-r[0].t)/(r.length-1);
    if(interval<4||interval>15)return '采样间隔异常';
    const peak=Math.max(...r.map(p=>p.mm));
    if(peak<.65)return '峰值不足';
    if(r[0].mm>peak*.38)return '按下键程缺失';
    if(r.at(-2).mm>peak*.4)return '回弹未确认';
    const hi=r.findIndex(p=>p.mm>=peak-.12);
    let lo=r.length-1;
    while(lo>hi&&r[lo].mm<peak-.12)lo--;
    if(r[lo].t<up-105||r[lo].t>up+16)return '峰值与松键不符';
    // A quick tap can have a single intermediate reading per ramp.
    // Count it only if both ramps are observed. Tuning requires more detail.
    const levels=xs=>new Set(xs.filter(p=>p.mm>peak*.08&&p.mm<peak*.92).map(p=>p.mm)).size;
    const rise=levels(r.slice(0,hi)),fall=levels(r.slice(lo+1));
    if(!rise)return '缺少按下中间值';
    if(!fall)return '缺少回弹中间值';
    let drop=0,high=0,rebound=0,low=peak;
    for(let n=hi;n<=lo;n++){
      const v=r[n].mm;
      high=Math.max(high,v);drop=Math.max(drop,high-v);
    }
    for(let n=lo;n<r.length;n++){
      low=Math.min(low,r[n].mm);rebound=Math.max(rebound,r[n].mm-low);
    }
    if(drop>.25||rebound>.25)return '键程反复波动';
    const tunable=lo-hi>=2&&rise>=2&&fall>=2;
    return {key,down,up,click:e.t,r,drop,rebound,interval,tunable};
  }

  function extract(e){
    if(!Number.isFinite(e?.t)||!Array.isArray(e.samples)||!Array.isArray(e.depths))return [];
    const s=e.samples,d=e.depths;
    if(s.length<12||s.some((v,i)=>!Number.isFinite(v?.t)||keys.some(k=>v[k]!==0&&v[k]!==1)||
      (i&&(v.t<=s[i-1].t||v.t-s[i-1].t>25))))return [];
    const invalid=d.some((v,i)=>!Number.isFinite(v?.t)||!keys.includes(v.key)||!Number.isFinite(v.mm)||
      v.mm<0||v.mm>3.5||(i&&v.t<d[i-1].t));
    const candidates=[];
    for(let i=1;i<s.length;i++)for(const key of keys){
      const up=s[i].t;
      if(s[i][key]||!s[i-1][key]||up<e.t-240||up>e.t+100)continue;
      const result=invalid?'键程数据异常':inspect(e,i,key);
      candidates.push(typeof result==='string'?{key,up,reason:result}:result);
    }
    const valid=candidates.filter(x=>!x.reason);
    if(valid.length>1)for(const x of valid)x.reason='同次点击匹配多个动作';
    return candidates;
  }

  // Score one AP/RT combination against the same raw movements. Interpolation
  // is confined to adjacent reports. No inference across missing samples.
  function replay(stroke,cfg){
    let active=false,high=0,down=null,up=null,low=Infinity;
    const r=stroke.r;
    if(r[0].mm>=cfg.actuation)return null;
    for(let i=1;i<r.length;i++){
      const p=r[i],prev=r[i-1];
      const crossing=x=>prev.t+(p.t-prev.t)*(x-prev.mm)/(p.mm-prev.mm);
      if(active){
        high=Math.max(high,p.mm);
        const reset=Math.max(0,high-cfg.release);
        if(p.mm<=reset){active=false;up=crossing(reset);low=p.mm;}
      }else if(down===null){
        if(p.mm>=cfg.actuation){down=crossing(cfg.actuation);active=true;high=p.mm;}
      }else{
        low=Math.min(low,p.mm);
        if(p.mm>=low+cfg.press)return null;
      }
    }
    if(!Number.isFinite(up)||up-down<30||up<stroke.up-40||down>stroke.down+40)return null;
    return {down,up};
  }
  function axis(all,group,opts,coverage){
    const candidates=all.filter(x=>group.includes(x.key));
    const complete=candidates.filter(x=>!x.reason);
    const list=complete.filter(x=>x.tunable);
    const counts=rows=>group.map(k=>rows.filter(x=>x.key===k).length);
    const [a,d]=counts(complete),tuning=counts(list);
    const rejected={};
    for(const x of candidates)if(x.reason)rejected[x.reason]=(rejected[x.reason]||0)+1;
    const summary={pairs:complete.length,coverage:group.map(k=>coverage[k].size),
      strokes:{a,d},tuning,rejected,confidence:'低'};
    const fail=reason=>({...summary,ok:false,reason,notes:[],recommended:null});
    const missing=group.filter(k=>!coverage[k].size);
    if(missing.length)return fail('回放中缺少 '+missing.join('、').toUpperCase()+' 的非零键程。请逐键慢按，检查「连接诊断」。');
    if(list.length<12||Math.min(...tuning)<3)
      return fail('估算设置需 12 次可用动作，每键至少 3 次。请在松键后立即点击，尽量完整按下并回弹。');
    const margin=opts.preference==='stable'?.12:opts.preference==='speed'?.05:.08;
    const release=tick(Math.max(...list.map(x=>x.drop))+margin);
    const press=tick(Math.max(...list.map(x=>x.rebound))+margin);
    // No onboard readback. Use the published default top zone only as a
    // conservative floor, and never extrapolate below the first reading.
    const ap=tick(Math.max(.20,...list.map(x=>x.r[0].mm))+margin);
    let best=null,score=Infinity;
    for(const actuation of [ap,tick(ap+.05),tick(ap+.15),tick(ap+.30)]){
      for(const lift of [release,tick(release+.05),tick(release+.15)]){
        if(actuation>3.5||lift>2.5||press>2.5)continue;
        const cfg={actuation,release:lift,press};
        let loss=0;
        for(const s of list){
          const p=replay(s,cfg);
          if(!p){loss=Infinity;break;}
          loss+=Math.max(0,p.up-s.click)*2+(p.up-s.up)+.4*(p.down-s.down);
        }
        if(loss<score){score=loss;best=cfg;}
      }
    }
    if(!best)return fail('未找到能完整回放每次动作的设置，建议保留原值并复测。');
    return {...summary,ok:true,reason:'',recommended:best,notes:[
      '报告间隔约 '+quantile(list.map(x=>x.interval),.5).toFixed(1)+' ms。仅供试用，未测到半程复按，RT 按下按回弹波动估算。',
      '用 0.20 mm 作为顶部死区参考，按住期间的回落和回弹波动决定 RT 余量。比较触发时间、复位时间与左键时序。'
    ]};
  }
  function analyze(events,opts={}){
    const all=[],details=[],coverage={a:new Set(),d:new Set(),w:new Set(),s:new Set()};
    for(const e of Array.isArray(events)?events:[]){
      if(Array.isArray(e?.depths))for(const p of e.depths){
        if(keys.includes(p?.key)&&Number.isFinite(p.t)&&Number.isFinite(p.mm)&&p.mm>0&&p.mm<=3.5)
          coverage[p.key].add(Math.round(p.t*1000));
      }
      const candidates=extract(e);
      details.push(candidates);
      for(const x of candidates){
        // Overlapping click windows can clip the same action differently.
        // Prefer a complete observation and count each release only once.
        const index=all.findIndex(y=>y.key===x.key&&Math.abs(y.up-x.up)<20);
        if(index<0)all.push(x);
        else if(all[index].reason&&!x.reason){
          all[index].reason='重复松键';
          all[index]=x;
        }else x.reason='重复松键';
      }
    }
    const decisions=details.map(rows=>rows.map(x=>x.key.toUpperCase()+' · '+
      (x.reason||(x.tunable?'完整动作':'完整动作（仅计数）'))).join('　｜　')||'点击前 240 ms 至后 100 ms 内无有效松键');
    return {ad:axis(all,['a','d'],opts,coverage),ws:axis(all,['w','s'],opts,coverage),decisions};
  }
  return Object.freeze({analyze});
});
