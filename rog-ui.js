// SPDX-License-Identifier: GPL-3.0-only
'use strict';
// A sparse timeline of actual 75 HE reports lives alongside Windows key states.
let rogSeries=[],frozenRog=null,rogViewDepth=false,rogStats={},rogTimes=[],rogWarning=false;
let rogSignal=null;
function rogStatus(s){
  if(!s)return '等待键程';
  const names=mask=>['A','D','W','S'].filter((k,i)=>mask&(1<<i)).join('');
  if(s.missing)return names(s.missing)+' 缺键程';
  if(!s.seen)return '等待键程';
  if(s.age>1500)return '等待变化';
  return '键程 '+names(s.seen).length+'/4';
}
function updateRogSignal(s){
  if(!config?.rog)return;
  rogSignal=s;
  if(s.diagnostic)rogDiagnostic=s.diagnostic;
  $('#dname').textContent='75 HE · '+rogStatus(s);
  $('#device').classList.toggle('partial',!!s.missing);
  $('#travel-info').textContent='实验适配　·　3.50 mm　·　'+(s.subscribed?'已请求临时键程通知':'仅监听，详见连接诊断');
  if(s.missing){
    if(!rogWarning&&!$('#hint a'))setHint('缺少非零键程。请逐键慢按并查看「连接诊断」。');
    rogWarning=true;
  }else if(rogWarning){
    if(!$('#hint a'))setHint('已收到键程。多键同时按下时只显示有报告的键。');
    rogWarning=false;
  }
}

let rogDiagnostic='',rogCheck=false;
function showRogDiagnostic(){
  if(!rogDiagnostic)return;
  const received=connected&&rogSignal?.seen===15&&!rogSignal.missing;
  const state=!connected?'未连接':received?'四键均有非零键程记录':rogStatus(rogSignal);
  const totals=rogSignal?'\r\n非零键程报告  '+channels.map((k,i)=>k.toUpperCase()+' '+rogSignal.counts[i]).join('  '):'';
  const info=rogDiagnostic+'\r\n'+state+totals;
  openDialog('75 HE · 连接诊断',
    '<div class="guide"><strong>'+state+'</strong><br>'+(received?'已验证非零键程报告。逐个慢按四键，可在「键程信号」中检查各键峰值和中间读数。':'请退出奥创和 Gear Link 的设备页面，拔插键盘并用 USB 直连。重新连接后，依次慢按 W、A、S、D。')+'</div>'+
    '<h3>反馈信息</h3><textarea id="rog-log" aria-label="75 HE 诊断信息" readonly spellcheck="false"></textarea>'+
    '<p class="explanation">包含接口参数、华硕设备型号编号、状态与四键报告计数。无序列号、设备路径和按键时序，不会自动发送。</p>'+
    '<div class="actions"><button class="secondary" id="rog-close">关闭</button><button class="primary" data-copy-rog>复制诊断信息</button></div>');
  const log=$('#rog-log');
  log.value=info;
  $('[data-copy-rog]').onclick=e=>{
    log.focus();log.select();
    let ok=false;
    try{ok=document.execCommand('copy')}catch{}
    e.currentTarget.textContent=ok?'已复制':'请按 Ctrl+C 复制';
  };
}
function verifyRogProblem(){
  $('#rog-error').click();
  rogCheck=!$('#rog-error').hidden&&$('#try-hfx').hidden&&$('dialog').open&&$('#rog-log')?.value.includes('Win32 32');
  $('dialog').close();$('#retry').click();
}
const rogHelp='<h3>ROG 魔导士 ACE 75 HE · 实验适配</h3><p>设备一次只上报一个活动键。请用 USB 连接，逐个慢按 WASD，检查峰值和中间读数。若按键有反应而键程一直为空，请退出奥创和 Gear Link 后重新插拔，再查看「连接诊断」。设备菜单可以切换通用模式。</p>'+
  '<p>移速按 Windows 四键状态估算。以点击前 240 ms 到后 100 ms 内的松键为候选。已按住其他键时，只要目标键的按下、峰值和回弹记录完整，仍可计数。切键归零不能单独证明松键。</p>'+
  '<p>快速动作若缺少足够的中间读数或稳定峰值，只计入完整动作。估算设置时要求按下和回弹各有至少两档中间读数，每组至少 12 次、每键至少 3 次。未读取板载配置。</p>';
function clearRog(){
  rogSignal=null;
  rogSeries=[];frozenRog=null;rogStats={};rogTimes=[];rogWarning=false;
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
    const counts='完整动作 '+axis.strokes.a+' / '+axis.strokes.d+(axis.coverage?'　·　非零键程 '+axis.coverage.join(' / ')+' 条':'');
    const reasons=Object.entries(axis.rejected||{}).sort((a,b)=>b[1]-a[1]);
    const total=reasons.reduce((sum,[,n])=>sum+n,0);
    const stats=axis.tuning?'<p class="explanation">可用于估算 '+axis.tuning.join(' / ')+' 次　·　排除 '+total+' 次'+
      (total?'<br>'+reasons.map(([label,n])=>esc(label)+' '+n).join('　·　'):axis.pairs?'':'<br>点击附近未检测到这组按键的松键动作。')+'</p>':'';
    if(!axis.ok)return '<article>'+heading+'<div class="guide">'+esc(axis.reason)+'</div><p class="explanation">'+counts+'　·　保留原设置</p>'+stats+'</article>';
    return '<article>'+heading+'<div class="settings-table">'+
      '<div class="table-row"><span>参数</span><span>试用值</span><span>单位</span></div>'+
      params.map(([k,label,ic])=>'<div class="table-row"><span class="keylabel">'+icon(ic)+label+'</span><strong>'+mm(axis.recommended[k])+'</strong><small>mm</small></div>').join('')+
      '</div><div class="guide">'+counts+'　·　置信度低　·　未读取板载设置</div>'+stats+'<p class="explanation">'+esc(axis.notes[0]||'')+'</p></article>';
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
    if(i%4<2)for(const p of samples)p.w=1;
    if(i===0)raw.splice(12,0,-425000,87,0);
    if(i===1)raw[13]=83;
    events.push({t,samples,depths:decodeDepths(raw,t)});
  }
  for(const e of events.slice(0,4))feed(e.samples,e.depths);
  const status={synthetic:true,device:config.name,plot:rogSeries.length,peaks:channels.map(k=>rogStats[k]?.peak)};
  updateRogSignal({seen:1,missing:2,counts:[7,0,0,0],age:3000,subscribed:false});
  status.stale=$('#dname').textContent.includes('D 缺键程')&&$('#device').classList.contains('partial');
  updateRogSignal({seen:15,missing:0,counts:[39,39,39,39],age:10,subscribed:true});
  status.recovery=$('#dname').textContent.includes('4/4')&&!$('#device').classList.contains('partial');
  $('#rog-info').click();
  status.diagnostics=!!(rogCheck&&$('dialog').open&&$('#rog-log')?.value.includes('read 22 B')&&$('#rog-log').value.includes('D 39'));
  $('dialog').close();
  runAnalysis({events,game:'cs2',config},'balanced',result=>{
    try{
      status.motion=result.pairs;status.ad=result.rog.ad.ok;status.ws=result.rog.ws.ok;
      selection={id:Date.now(),mode:'balanced',demo:true,game:'cs2',config,events,duration:39000,result};
      go('report');$('#next-click').click();$('#rog-trace').click();
      status.report=!!$('.axes')&&$('#pos').textContent==='2 / 32'&&$('#trace-name').textContent==='上报键程';
      status.filter=result.rog.ad.pairs===15&&$('.axes').textContent.includes('排除 1 次')&&$('#event-release').textContent.includes('键程切换到其他键');
      status.csv=rogCsv(selection,'demo').includes(',hid,');
      $('#details').click();status.guide=$('dialog').open;$('dialog').close();
      go('live');selection=null;$('#dname').textContent='ROG 75 HE · 合成自检';
      $('#instruction').textContent='此页为模拟数据，未连接实机。';
    }catch(error){status.error=String(error)}
    setTimeout(()=>send('verified:'+JSON.stringify(status)),250);
  });
}
