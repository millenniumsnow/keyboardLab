// SPDX-License-Identifier: GPL-3.0-only
'use strict';
function go(next){
  if(capture&&next!=='live'){toast('测试进行中，请先结束测试');return}
  page=next;
  ['live','history','report'].forEach(p=>$('#'+p).hidden=p!==page);
  $$('nav button').forEach(b=>b.classList.toggle('active',b.dataset.page===page));
  if(page==='report')renderReport();
  if(page==='history')renderHistory();
  if(page==='live')draw();
  window.scrollTo(0,0);
}
$$('nav button').forEach(b=>b.onclick=()=>go(b.dataset.page));
const head=(title,desc,actions='')=>'<div class="headline"><div><h1>'+title+'</h1><p>'+desc+'</p></div><div class="actions">'+actions+'</div></div>';
const button=(id,ic,label,cls='primary')=>'<button id="'+id+'" class="'+cls+'">'+icon(ic)+label+'</button>';
const empty=(title,desc,ic)=>'<article class="empty">'+icon(ic)+'<h2>'+title+'</h2><p>'+desc+'</p>'+button('back','ArrowLeft','返回实时监测')+'</article>';
function renderHistory(){
  $('#history').innerHTML=head('历史记录','本机最近 30 次正式测试，仅保留参数和分析摘要。',records.length?button('clear','Trash2','清空记录','secondary'):'')+
    (!records.length?empty('还没有测试记录','连接键盘完成一次急停测试，结果会自动保存在这里。','History'):'<article>'+records.map((r,i)=>
      '<div class="history-row" data-index="'+i+'"><div class="time"><small>测试时间</small>'+fmtTime(r.id)+'</div><div><small>'+(r.game?games[r.game]+' · ':'')+prefNames[r.mode]+'</small>'+r.result.pairs+(r.game?' 次点击':' 次换向')+'</div><div class="summary">'+(r.result.motion?'<small>模拟移速 · 区间内 / 临界 / 区间外</small>'+['inside','edge','outside'].map(k=>r.result.motion.before[k]).join(' / ')+' 次':'<small>首次触发 / RT 按下 / RT 抬起</small>'+params.map(([k])=>mm(r.result.recommended[k])).join(' / ')+' mm')+'</div><button class="small" data-action="view">查看报告'+icon('ChevronRight')+'</button><button class="icon" data-action="remove" title="删除此记录" aria-label="删除此记录">'+icon('Trash2')+'</button></div>').join('')+'</article>');
}
function metric(label,key,result,unit='ms'){
  const precision=unit==='次'?0:1;
  return '<div class="metric"><div class="metric-name">'+label+'</div><strong>'+num(result.current[key],precision)+'</strong>'+icon('ArrowRight','arrow')+'<strong class="new">'+num(result.optimized[key],precision)+'</strong><small>'+unit+'</small></div>'
}
const reportHeader='键程回放对比';
function renderReport(){
  const root=$('#report'),s=selection;
  if(!s){
    root.innerHTML=head('分析报告','用实际键程评估首次触发和快速触发（RT）距离。')+empty('还没有选中的报告','完成一次测试，或在历史记录中打开之前的分析。','ChartNoAxesCombined');
    return;
  }
  const r=s.result,rec=r.recommended;
  const actions=(s.samples||s.events?button('csv','Download','导出键程','secondary'):'')+button('new-test','RotateCcw','再次测试');
  const modes=s.samples||s.events?button('change-mode','SlidersHorizontal',prefNames[s.mode]+' '+icon('ChevronDown'),'small'):'<span class="badge">'+prefNames[s.mode]+'</span>';
  if(r.motion){motionReport(s,actions,modes);return}
  const hasDifferent=params.some(([k])=>merged(s.config,k).includes('/'));
  const after=r.optimized.delay,before=r.current.delay,dt=1000/r.hz;
  const verdict=before===null||after===null?'当前设置缺少可匹配的完整动作。':Math.abs(before-after)<dt?'松键延迟差异小于一个采样间隔，建议优先比较手感和误触。':before>after?'估算松键延迟缩短 '+num(Number(num(before))-Number(num(after)))+' ms。':'回放中松键较慢，请结合异常次数和换向衔接决定是否调整。';
  const pressTime='首次触发延迟 '+num(r.current.pressDelay)+' → '+num(r.optimized.pressDelay)+' ms';
  const rows=params.map(([k,label,ic])=>'<div class="table-row"><span class="keylabel">'+icon(ic)+label+'</span><strong>'+merged(s.config,k)+'</strong><strong>'+mm(rec[k])+'</strong></div>').join('');
  root.innerHTML=head((s.demo?'示例 · ':'')+(s.game?games[s.game]+' · ':'')+'分析报告',fmtTime(s.id)+'　·　'+r.pairs+(s.game?' 次有效点击':' 次换向')+'　·　'+r.hz+' Hz　·　'+gameTime(s.duration),actions)+
    '<div class="dashboard"><article><div class="section-head"><h2>'+icon('SlidersHorizontal')+'推荐设置</h2>'+modes+'</div>'+
    '<div class="settings-table"><div class="table-row"><span>参数 · mm</span><span>原设置'+(hasDifferent?' A / D':'')+'</span><span>建议 A、D</span></div>'+rows+'</div>'+
    '<div class="section-head"><button id="details" class="small">'+icon('Info')+'计算依据</button>'+
    (s.demo?'<b class="badge">示例数据，请勿套用</b>':'<button class="naked hub">打开 '+(s.config.hfx?'Gear Link':'ATK HUB')+' '+icon('ExternalLink')+'</button>')+'</div></article>'+
    (s.game?playCompare(s):'<article><div class="section-head"><h2>'+icon('Gauge')+reportHeader+'</h2><span class="badge">置信度 · '+r.confidence+'</span></div>'+
    '<div class="metrics">'+metric('松键延迟','delay',r)+metric('疑似误触或漏触','errors',r,'次')+metric('双键重叠','overlap',r)+metric('双键空档','gap',r)+'</div>'+
    '<div class="guide"><strong>'+pressTime+'</strong>　'+verdict+'</div></article>')+'</div>'+(s.game?playReplay(s):'')+
    (s.samples?'<article class="chart"><div class="section-head"><h2>'+icon('ChartSpline')+'测试回放</h2><div class="legends"><span>A 键</span><span>D 键</span><span>建议触发点 '+mm(rec.actuation)+' mm</span></div><span class="badge">A '+r.strokes.a+' 次　 D '+r.strokes.d+' 次</span></div><div class="plot"><canvas id="replay"></canvas><div class="cursor-info" hidden></div></div></article>':'')+
    '<p class="explanation">'+esc(r.notes[0])+' '+esc(r.notes[1]||'')+'</p><p class="explanation" style="margin-top:4px;padding-bottom:20px">'+(s.demo?'本页使用模拟数据，真实报告需连接键盘并按自己的节奏测试。':s.config.hfx?hfxNotice+' 请在 Gear Link 手动试用，保持死区不变并复测。':'在 ATK HUB 中同时选中 A 和 D，开启 RT 并分别设置按下和抬起距离，保留原死区后复测。')+'</p>';
  if(s.samples)attachPlot($('#replay'));
  if($('#click-chart'))attachPlot($('#click-chart'));
  draw();
}
function exportCsv(s){
  if(!s?.samples&&!s?.events)return;
  const device=s.demo?'demo':s.config.name.replace(/[^A-Za-z0-9 _-]/g,'');
  if(s.config.rog){downloadCsv(rogCsv(s,device),'keyboardLab-ROG.csv');return}
  const digits=s.config.digital?0:3,unit=s.config.digital?'state':'mm';
  const cols=channels.map(k=>k.toUpperCase()+'_'+unit).join(',');
  const values=p=>channels.map(k=>p[k]?.toFixed(digits)??'').join(',');
  const csv=s.game?'click_index,first_click_ms,relative_ms,'+cols+',source,game\r\n'+s.events.map((e,i)=>e.samples.map(p=>[i+1,e.t.toFixed(3),(p.t-e.t).toFixed(3),values(p),device,s.game].join(',')).join('\r\n')).join('\r\n'):'time_ms,'+cols+',source\r\n'+s.samples.map(p=>p.t.toFixed(3)+','+values(p)+','+device).join('\r\n');
  downloadCsv(csv,'keyboardLab.csv');
}
function downloadCsv(csv,name){
  if(bridge)send((name==='keyboardLab-Motion.csv'?'motionCsv:':'save:')+csv);
  else {
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),2000)
  }
}
document.addEventListener('click',e=>{
  const b=e.target.closest('button');
  if(!b)return;
  if(b.classList.contains('hub')){
    if(capture){toast('请结束测试后再修改键盘设置');return}
    if(config?.hfx){toast('请先在设备菜单断开 HFX 监测，再打开 Gear Link');return}
    if((config?.rog&&page==='live')||(page==='report'&&selection?.config.hfx)){send('gear');return}
    if(bridge)send('hub');else window.open('https://hub.atk.pro/','_blank','noopener');
    return;
  }
  if(b.dataset.action){
    const i=Number(b.closest('[data-index]').dataset.index);
    const r=records[i];
    if(b.dataset.action==='view'){selection=r.id===lastReport?.id&&lastReport.mode===r.mode?lastReport:r;go('report')}
    else {
      records.splice(i,1);storeRecords();
      if(selection?.id===r.id)selection=null;
      if(lastReport?.id===r.id){lastReport=null;resetRun()}
      renderHistory();toast('已删除这次测试记录')
    }
  }
  switch(b.id){
    case 'clear':openDialog('清空历史记录','<p style="margin-top:14px">将删除本机的 '+records.length+' 条测试摘要。</p><div class="actions"><button class="secondary" id="cancel">取消</button><button class="primary" id="clear-history">确认清空</button></div>');break;
    case 'back':case 'new-test':go('live');if(b.id==='new-test'&&selection?.config.hfx&&!connected)hfxSetup();break;
    case 'details':{
      const r=selection.result;
      if(r.motion){motionDetails(r);break;}
      if(selection.game){playDetails(r);break;}
      openDialog('计算依据','<h3>按相同的手指动作比较</h3><p>对每次完整按压和换向回放不同参数，在设备支持的步进内选择 A、D 共用的一组设置。优先减少多余触发和漏触，再比较首次响应、松键延迟和换向衔接。模式决定为手指轻压与抖动预留多少余量。</p>'+
        '<h3>怎样理解这些数值</h3><p>松键延迟指从开始抬起到模拟复位所需的时间。新键先触发时记为重叠，旧键先复位时记为空档。时间指标取中位数，疑似异常按次数合计。置信度是样本质量分级。</p>'+
        '<div class="guide">'+r.notes.map(esc).join('<br>')+'</div>');break;
    }
    case 'csv':exportCsv(selection);break;
    case 'change-mode':
      if(checking)break;
      chooseMode(b,selection.mode,m=>{
        if(m===selection.mode)return;
        const target=selection;
        checking=true;b.disabled=true;
        runAnalysis(target,m,r=>{
          checking=false;b.disabled=false;$('#run').disabled=!connected&&deviceMode!=='hfx';
          if(!r.ok){toast(r.reason);return}
          if(selection!==target)return;
          selection={...target,result:r,mode:m};
          if(page==='report')renderReport();
        });
      });break;
  }
});
function plot(canvas,src,duration,travel,thresholds,replay,clickAt=null,digital=false,sparse=false){
  if(!canvas||canvas.clientWidth<=0||canvas.clientHeight<=0)return;
  const w=canvas.clientWidth,h=canvas.clientHeight,scale=devicePixelRatio||1;
  if(canvas.width!==Math.round(w*scale)||canvas.height!==Math.round(h*scale)){
    canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale)
  }
  const c=canvas.getContext('2d');
  c.setTransform(scale,0,0,scale,0,0);
  c.clearRect(0,0,w,h);
  const L=54,R=w-17,T=13,B=h-26,max=digital?1:travel||3.2;
  const toY=v=>B-(B-T)*(Math.min(max,v)/max);
  const t1=replay?duration:(src.at(-1)?.t||0);
  const t0=t1-duration;
  const toX=t=>L+(R-L)*(t-t0)/duration;
  const line=(x,y,a,b,stroke,lw=1,dash=[])=>{
    c.beginPath();c.setLineDash(dash);c.strokeStyle=stroke;c.lineWidth=lw;c.moveTo(x,y);c.lineTo(a,b);c.stroke();c.setLineDash([]);
  };
  c.font='500 11px Manrope, Microsoft YaHei UI, sans-serif';c.textBaseline='middle';c.fillStyle='#8890a8';
  for(let i=0;i<=4;i++){
    const v=max*i/4,y=Math.round(toY(v))+.5;
    if(digital&&i!==0&&i!==4)continue;
    c.textAlign='left';c.fillText(digital?i?'按下':'松开':num(v,1)+' mm',0,y);
    line(L,y,R,y,'#e8eaf3',1,i?[4,4]:[])
  }
  const divisions=clickAt!==null?(w>630?6:3):Math.max(3,Math.min(w>650?10:5,replay?Math.ceil(duration/1000):duration/1000));
  for(let i=0;i<=divisions;i++){
    const x=Math.round(L+(R-L)*i/divisions)+.5;
    if(i&&i<divisions)line(x,T,x,B,'#eff0f7',1,[3,5]);
    c.textAlign='center';
    const label=clickAt!==null?Math.round(duration*i/divisions-clickAt):replay?num(duration*i/(divisions*1000)):String(+((i/divisions-1)*duration/1000).toFixed(1));
    c.fillText(label+(clickAt!==null?' ms':'s'),x,h-7);
  }
  c.save();c.beginPath();c.rect(L,T-2,R-L+1,B-T+4);c.clip();
  for(const value of new Set(thresholds))line(L,toY(value),R,toY(value),'#a2a6bd',1,[5,5]);
  let start=0;
  while(start<src.length-1&&src[start+1].t<t0)start++;
  const tracks=[['a','#6e58f2'],['d','#0bb6a4']];
  if(sparse||src[0]?.w!==undefined&&(!replay||clickAt!==null))tracks.push(['w','#3181fa'],['s','#ee6387']);
  for(const [k,color] of tracks){
    const gradient=c.createLinearGradient(0,T,0,B);
    gradient.addColorStop(0,color+'36');gradient.addColorStop(1,color+'04');
    let path,px,py,first,prev;
    function finish(){
      if(!path)return;
      c.lineJoin='round';c.lineWidth=2;c.strokeStyle=color;c.stroke(path);
      path.lineTo(px,B);path.lineTo(first,B);path.closePath();c.fillStyle=gradient;c.fill(path);
    }
    for(let i=start;i<src.length;i++){
      const s=src[i];
      if(sparse&&!Number.isFinite(s[k]))continue;
      const x=toX(s.t),y=toY(s[k]);
      if(!path||s.t-prev>(sparse?35:70)){
        finish();path=new Path2D();path.moveTo(x,y);first=px=x;py=y;
      }else if(x-px>=.7||Math.abs(y-py)>.55||i===src.length-1){
        if(digital)path.lineTo(x,py);
        path.lineTo(x,y);px=x;py=y;
      }
      prev=s.t;
    }
    finish();
    if(path&&!replay&&(!sparse||t1-prev<=70)){c.beginPath();c.arc(px,py,3.5,0,Math.PI*2);c.fillStyle=color;c.fill()}
  }
  c.restore();
  for(const t of (clickAt!==null?[clickAt]:replay||game==='practice'?[]:frozen?frozenClicks:clickTimes)){
    if(t<t0||t>t1)continue;
    const x=toX(t);
    line(x,T,x,B,'#e78b30',1.5,[4,3]);
    c.beginPath();c.arc(x,T,3.5,0,Math.PI*2);c.fillStyle='#e78b30';c.fill();
  }
  const tt=canvas.nextElementSibling;
  tt.hidden=true;
  if(canvas.cx&&canvas.cx>=L&&canvas.cx<=R&&src.length){
    const ts=t0+(canvas.cx-L)/(R-L)*duration;
    let lo=start,hi=src.length-1;
    while(lo<hi){const mid=(lo+hi)>>1;if(src[mid].t<ts)lo=mid+1;else hi=mid}
    if(sparse&&lo>start&&Math.abs(src[lo-1].t-ts)<Math.abs(src[lo].t-ts))lo--;
    const s=src[lo];
    if(Math.abs(ts-s.t)>(sparse?20:70))return;
    line(canvas.cx,T,canvas.cx,B,'#848da7',1,[4,3]);
    tt.innerHTML=((s.t-(clickAt??(replay?0:t1)))/1000).toFixed(3)+' s'+tracks.map(([k])=>'<br>'+k.toUpperCase()+'　'+(sparse?!Number.isFinite(s[k])?'—':mm(s[k])+' mm':digital?s[k]?'按下':'松开':s[k].toFixed(3)+' mm')).join('');
    tt.style.left=(canvas.cx>w-142?canvas.cx-135:canvas.cx+10)+'px';tt.hidden=false;
  }
}
function draw(){
  if(page==='live'){
    if(config?.rog){
      const t=(frozen||series).at(-1)?.t||0;
      const data=(frozenRog||rogSeries).concat({t});
      plot($('#chart'),data,seconds*1000,config.travel,[],false,null,false,true);
      return;
    }
    const thresholds=config&&!config.digital?channels.map(k=>config[k].actuation):[];
    plot($('#chart'),frozen||series,seconds*1000,config?.travel,thresholds,false,null,config?.digital);
  }else if(page==='report'&&selection?.result.motion)drawMotion();
  else if(page==='report'&&selection?.game)drawEvent();
  else if(page==='report'&&selection?.samples)plot($('#replay'),selection.samples,selection.duration,selection.config.travel,[selection.result.recommended.actuation],true)
}
function attachPlot(canvas){
  canvas.onpointermove=e=>{canvas.cx=e.clientX-canvas.getBoundingClientRect().left;draw()};
  canvas.onpointerleave=()=>{canvas.cx=0;draw()};
}
attachPlot($('#chart'));
for(const el of $$('.plot'))new ResizeObserver(draw).observe(el);
document.fonts.ready.then(draw);
if(bridge)connect();else startDemo();

