// SPDX-License-Identifier: GPL-3.0-only
'use strict';
// A sparse timeline of actual 75 HE reports lives alongside Windows key states.
let rogSeries=[],frozenRog=null,rogViewDepth=false,rogStats={},rogTimes=[],rogPressedSince=null,rogWarning=false;
const rogHelp='<h3>ROG 魔导士 ACE 75 HE · 实验适配</h3><p>设备一次只上报一个活动键。请用 USB 连接，逐个慢按 WASD，检查峰值和中间读数。若按键有反应而键程一直为空，请关闭 Gear Link 后重新插拔。设备菜单可以切换通用模式。</p>'+
  '<p>移速使用 Windows 四键开关状态。键程曲线空白表示没有读数。只用完整、独立的单键动作估算试用值，未读取板载配置。切键时的归零可能不是松键。</p>';
function clearRog(){
  rogSeries=[];frozenRog=null;rogStats={};rogTimes=[];rogPressedSince=null;rogWarning=false;
}
function decodeDepths(raw,origin=0){
  const out=[];
  if(!raw)return out;
  for(let i=0;i+2<raw.length;i+=3){
    const key=({65:'a',68:'d',87:'w',83:'s'})[raw[i+1]];
    const t=origin+raw[i]/1000,mm=raw[i+2]/1000;
    if(key&&Number.isFinite(t)&&mm>=0&&mm<=3.50)out.push({t,key,mm});
  }
  return out;
}
function rogPlotPoints(reports,states){
  const points=[];
  let i=0;
  for(const p of reports){
    while(i+1<states.length&&states[i+1].t<=p.t)i++;
    if(p.mm===0&&states[i]?.[p.key])continue;
    points.push({t:p.t,[p.key]:p.mm});
  }
  return points;
}
function rogTable(){
  const row=(label,id)=>'<div class="table-row"><span>'+label+'</span>'+channels.map(k=>'<strong id="rog-'+id+k+'">—</strong>').join('')+'</div>';
  return '<div class="table-row"><span>单键上报</span>'+channels.map(k=>'<span><b class="pill k-'+k+'">'+k.toUpperCase()+'</b></span>').join('')+'</div>'+
    row('Windows','state')+row('峰值 · mm','peak')+row('中间读数','levels');
}
function feedRog(cur,reports){
  for(const p of reports){
    const stats=rogStats[p.key]??={peak:0,levels:new Set()};
    stats.peak=Math.max(stats.peak,p.mm);
    if(p.mm>0&&p.mm<3.5)stats.levels.add(p.mm);
    stats.last=p;
    rogTimes.push(p.t);
  }
  const recent=series.slice(-32);
  rogSeries.push(...rogPlotPoints(reports,recent));
  if(rogSeries[0]?.t<cur.t-12000)rogSeries=rogSeries.filter(p=>p.t>=cur.t-10500);
  while(rogTimes.length&&rogTimes[0]<=cur.t-1000)rogTimes.shift();
  if(page!=='live')return;
  if(channels.some(k=>cur[k])&&!reports.length)rogPressedSince??=cur.t;
  else rogPressedSince=null;
  if(rogPressedSince!==null&&cur.t-rogPressedSince>1500&&!rogWarning){
    setHint('未收到键程。请关闭 Gear Link 后重连。Windows 四键仍可用于移速判定。');
    rogWarning=true;
  }else if(rogWarning&&reports.some(p=>p.mm>0)){
    setHint('已收到键程。多键同时按下时只显示有报告的键。');
    rogWarning=false;
  }
  $('#rate').textContent=rogTimes.length?rogTimes.length+' 条 / 秒':Object.keys(rogStats).length?'等待变化':'等待上报';
  channels.forEach((k,i)=>{
    const state=cur[k],stats=rogStats[k],last=stats?.last;
    // Older positions and a held key's switch-zero are both unknown.
    const value=last&&cur.t-last.t<=50&&(last.mm>0||!state)?last.mm:null;
    const cap=caps[i];
    cap.el.style.setProperty('--level',(value??0)/config.travel);
    cap.label.textContent=mm(value);
    $('#rog-state'+k).textContent=state?'按下':'松开';
    $('#rog-state'+k).classList.toggle('rog-down',!!state);
    $('#rog-peak'+k).textContent=mm(stats?.peak);
    $('#rog-levels'+k).textContent=stats?.levels.size||'—';
  });
}
function rogPanels(axes){
  return '<div class="dashboard axes">'+[axes.ad,axes.ws].map((axis,i)=>{
    const title=i?'W / S · 纵移':'A / D · 横移';
    const heading='<div class="section-head"><h2>'+icon('SlidersHorizontal')+title+'</h2><span class="badge">'+axis.pairs+' 次完整动作</span></div>';
    const counts='两侧样本 '+axis.strokes.a+' / '+axis.strokes.d;
    if(!axis.ok)return '<article>'+heading+'<div class="guide">'+esc(axis.reason)+'</div><p class="explanation">'+counts+'　·　保留原设置</p></article>';
    return '<article>'+heading+'<div class="settings-table">'+
      '<div class="table-row"><span>参数</span><span>试用值</span><span>单位</span></div>'+
      params.map(([k,label,ic])=>'<div class="table-row"><span class="keylabel">'+icon(ic)+label+'</span><strong>'+mm(axis.recommended[k])+'</strong><small>mm</small></div>').join('')+
      '</div><div class="guide">'+counts+'　·　置信度低　·　未读取板载设置</div><p class="explanation">'+esc(axis.notes[0]||'')+'</p></article>';
  }).join('')+'</div>';
}
function rogCsv(s,device){
  const rows=['click_index,first_click_ms,relative_ms,type,A_state,D_state,W_state,S_state,reported_key,raw_mm,source,game'];
  s.events.forEach((e,i)=>{
    const ordered=e.samples.concat(e.depths).sort((a,b)=>a.t-b.t);
    for(const p of ordered){
      const fields=p.key?['hid','','','','',p.key.toUpperCase(),p.mm.toFixed(2)]:['windows',p.a,p.d,p.w,p.s,'',''];
      rows.push([i+1,e.t.toFixed(3),(p.t-e.t).toFixed(3),...fields,device,s.game].join(','));
    }
  });
  return rows.join('\r\n');
}
// --verify-rog uses synthetic data only. No keyboard or mouse is opened.
function verifyRog(){
  const events=[];
  for(let i=0;i<32;i++){
    const t=1000+i*1200,key=channels[i%4],samples=[],raw=[];
    for(let x=-648;x<=280;x+=4)samples.push({t:t+x,a:0,d:0,w:0,s:0,[key]:Number(x>=-440&&x< -112)});
    for(let x=-460;x<=-60;x+=10){
      const um=Math.min(3500,(x+460)*70,(-60-x)*70);
      raw.push(1000*x,key.toUpperCase().charCodeAt(0),um);
    }
    events.push({t,samples,depths:decodeDepths(raw,t)});
  }
  for(const e of events.slice(0,4))feed(e.samples,e.depths);
  const status={synthetic:true,device:config.name,plot:rogSeries.length,peaks:channels.map(k=>rogStats[k]?.peak)};
  runAnalysis({events,game:'cs2',config},'balanced',result=>{
    try{
      status.motion=result.pairs;status.ad=result.rog.ad.ok;status.ws=result.rog.ws.ok;
      selection={id:Date.now(),mode:'balanced',demo:true,game:'cs2',config,events,duration:39000,result};
      go('report');$('#next-click').click();$('#rog-trace').click();
      status.report=!!$('.axes')&&$('#pos').textContent==='2 / 32'&&$('#trace-name').textContent==='上报键程';
      status.csv=rogCsv(selection,'demo').includes(',hid,');
      $('#details').click();status.guide=$('dialog').open;$('dialog').close();
      go('live');selection=null;$('#dname').textContent='ROG 75 HE · 合成自检';
      $('#instruction').textContent='此页为模拟数据，未连接实机。';
    }catch(error){status.error=String(error)}
    setTimeout(()=>send('verified:'+JSON.stringify(status)),250);
  });
}
