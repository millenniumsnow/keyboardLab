// SPDX-License-Identifier: GPL-3.0-only
'use strict';
const stateLabel={inside:'区间内',edge:'临界',outside:'区间外',unknown:'待定'};
const stateColors={inside:'#0cb098',edge:'#eea040',outside:'#ee6686',unknown:'#9ba3bc'};
function getModel(name) {
  const defaults=FuzzyMovement.defaults(name);
  try{
    const m=JSON.parse(localStorage.getItem('fuzzy.model.'+name));
    if(m&&m.maxSpeed>=.1&&m.maxSpeed<=1000&&m.threshold>=5&&m.threshold<=75)
      return {...defaults,maxSpeed:Number(m.maxSpeed),threshold:Number(m.threshold)};
  }catch{}
  return defaults;
}
$('#model').onclick=()=>{
  const m=getModel(game),std=FuzzyMovement.defaults(game);
  openDialog(games[game]+' · 地面移速模型',
    '<p class="explanation">以左键按下为 0 ms，回放四键的合成速度。阈值上下 3 个百分点为临界区。</p>'+
    '<form id="tuning"><div class="fields"><label>全速跑动（'+m.unit+'）<input required name="max" type="number" min="0.1" max="1000" step="any" value="'+m.maxSpeed+'"></label>'+
    '<label>稳定区阈值（%）<input required name="threshold" type="number" min="5" max="75" step="any" value="'+m.threshold+'"></label></div>'+
    '<div class="guide">'+(game==='cs2'?'CS2 按地面摩擦与方向加速估算，反向输入会减速，继续按住则会向另一侧加速。':'无畏契约按分段线性加减速估算，单纯松键同样可以进入低速区。')+
    '默认满速 '+std.maxSpeed+' '+m.unit+'，阈值 '+std.threshold+'%。这是训练参考值，实际结果受版本、装备和动作影响。设置仅用于后续采集。</div>'+
    '<div class="actions"><button class="secondary" id="restore" type="button">恢复默认</button><button class="primary" type="submit">保存模型</button></div></form>');
  const f=$('#tuning');
  $('#restore').onclick=()=>{f.elements.max.value=std.maxSpeed;f.elements.threshold.value=std.threshold};
  f.onsubmit=e=>{
    e.preventDefault();
    const model={maxSpeed:+f.elements.max.value,threshold:+f.elements.threshold.value};
    try{localStorage.setItem('fuzzy.model.'+game,JSON.stringify(model))}catch{toast('本机存储不可用');return}
    $('dialog').close();updateGame();
  };
};
function axisPanel(title,axis,conf,pair){
  const count=axis.strokes.a+' / '+axis.strokes.d;
  const result='<div class="section-head"><h2>'+icon('SlidersHorizontal')+title+'</h2><span class="badge">'+axis.pairs+' 次有效松键</span></div>';
  if(!axis.ok)return '<article>'+result+'<div class="guide">'+esc(axis.reason)+'</div><p class="explanation">保留原设置　·　两侧样本 '+count+'</p></article>';
  const original=k=>[...new Set(pair.map(c=>k!=='actuation'&&!conf[c].on?'关闭':mm(conf[c][k])))].join(' / ');
  const paramRows=params.map(([k,label,ic])=>'<div class="table-row"><span class="keylabel">'+icon(ic)+label+'</span><strong>'+original(k)+'</strong><strong>'+mm(axis.recommended[k])+'</strong></div>').join('');
  return '<article>'+result+'<div class="settings-table"><div class="table-row"><span>参数 · mm</span><span>原设置</span><span>建议值</span></div>'+paramRows+'</div>'+
    '<div class="guide">松键到左键　'+num(axis.current.offset)+' → '+num(axis.optimized.offset)+' ms<br>'+
    (axis.current.reverseGap===null?'未匹配反向动作':'反向键衔接　'+num(axis.current.reverseGap)+' → '+num(axis.optimized.reverseGap)+' ms')+'　·　置信度 '+axis.confidence+'</div>'+
    '<p class="explanation">'+esc(axis.notes[1]||'')+'</p></article>';
}
function motionReport(s,actions,modes){
  const r=s.result,m=r.motion,n=r.pairs;
  const recent=m.recent;
  const movingText=recent?.total?'其中 '+recent.total+' 组在点击前 320 ms 内有方向输入，区间内 '+recent.before.inside+(recent.after?' → '+recent.after.inside:'')+' 组。':'点击前 320 ms 内未检测到方向输入。';
  if(s.config.digital&&!s.config.rog)actions=actions.replace('导出键程','导出按键');
  if(s.events)actions=button('summary-csv','Download','导出判定','secondary')+actions;
  const subtitle=esc(s.config.name)+'　·　'+fmtTime(s.id)+'　·　'+(s.config.rog?'开关采样 ':'')+r.hz+' Hz　·　'+gameTime(s.duration);
  const summary=Object.keys(stateLabel).map(key=>'<div class="stat '+key+'"><span>'+stateLabel[key]+'</span><strong>'+m.before[key]+(m.after?' <small>→</small> '+m.after[key]:'')+'</strong><small>次</small></div>').join('');
  const chips=r.points?.map((pt,i)=>'<button data-point="'+i+'" class="'+pt.baseline.state+'" title="第 '+(i+1)+' 组 · '+stateLabel[pt.baseline.state]+'">'+(i+1)+'</button>').join('');
  const digital=s.config.digital,rog=!!s.config.rog;
  rogViewDepth=false;
  $('#report').innerHTML=head((s.demo?'示例 · ':'')+games[s.game]+' · 移速分析',subtitle,actions)+
    '<article id="overview"><div class="section-head"><h2>'+icon('Gauge')+'点击时的模拟移速</h2><span class="badge">'+(m.after?'原设置 → 建议值':'原始输入')+'</span>'+
    '<div class="actions">'+(!digital||rog?modes:'')+button('details','Info','判定依据','small')+'</div></div>'+
    '<div class="stats">'+summary+'</div>'+
    '<p class="explanation">'+(s.config.hfx?'HFX · 手填参数回放。':'')+'已分析 '+n+' 组首次点击。'+movingText+'低速区 ≤ '+m.threshold+'% 满速，约 '+num(m.maxSpeed*m.threshold/100,2)+' '+m.unit+'。临界范围为 ±3 个百分点。</p></article>'+
    (chips?'<article id="single"><div class="section-head"><h2>'+icon('MousePointerClick')+'逐次回放</h2><div class="actions"><button class="border-icon" id="prev-click" aria-label="上一段">'+icon('ArrowLeft')+'</button><b id="pos"></b><button class="border-icon" id="next-click" aria-label="下一段">'+icon('ArrowRight')+'</button></div></div>'+
    '<div id="timeline">'+chips+'</div><div id="reading"></div>'+
    '<div class="speed-chart"><canvas id="speed" aria-label="点击前后移速曲线"></canvas></div>'+
    '<div class="speed-legends"><span>原始移速</span>'+(m.after?'<span class="new-line">建议值回放</span>':'')+'<span class="zone">稳定参考区</span><span class="click-line">左键 0 ms</span></div>'+
    '<div class="section-head subhead"><h2>'+icon('ChartSpline')+'<span id="trace-name">'+(digital?'按键状态':'四键键程')+'</span></h2>'+(rog?button('rog-trace','RefreshCw','查看键程','small'):'')+'<div class="legends"><span>A 键</span><span>D 键</span><span class="w-key">W 键</span><span class="s-key">S 键</span></div></div>'+
    '<div class="plot"><canvas id="click-chart"></canvas><div class="cursor-info" hidden></div></div><p class="sample-info" id="event-release"></p></article>':'')+
    (r.rog?rogPanels(r.rog):r.ad?'<div class="dashboard axes">'+axisPanel('A / D · 横移',r.ad,s.config,['a','d'])+axisPanel('W / S · 纵移',r.ws,s.config,['w','s'])+'</div>':'')+
    '<div class="guide">'+(s.config.hfx?hfxNotice+' 请到 Gear Link 手动试用并复测。':rog?'ROG 75 HE 为单键上报，速度按 Windows 四键状态估算。可在 Gear Link 手动试用，建议先保存原设置。':digital?'通用模式仅有开关时序，不提供毫米或 RT 建议。':s.demo?'示例数据，请勿套用。':'请在 ATK HUB 手动调整，再用同一游戏复测。')+
    (m.after&&m.after.outside>m.before.outside?'<strong> 合并回放后区间外次数增加，建议保留原配置。</strong>':'')+
    ' 移速由输入估算，不能确认实际开火、停稳或命中。</div>';
  if(chips){attachPlot($('#click-chart'));pick=Math.min(pick,n-1);draw()}
}
function drawMotion(){
  const r=selection.result;
  if(!r.points || !$('#speed'))return;
  pick=Math.min(r.points.length-1,Math.max(0,pick));
  const pt=r.points[pick],evt=selection.events[pt.index],v=pt.baseline,b=pt.proposed;
  const current=$('#timeline .selected'),next=$('#timeline').children[pick];
  if(current!==next){
    current?.classList.remove('selected');next.classList.add('selected');
    const list=$('#timeline');list.scrollLeft=next.offsetLeft-list.clientWidth/2+next.clientWidth/2;
  }
  $('#pos').textContent=(pick+1)+' / '+r.points.length;
  $('#prev-click').disabled=pick===0;$('#next-click').disabled=pick+1===r.points.length;
  const at=x=>x===null?'':(x>0?'+':'')+Math.round(x)+' ms';
  const interval=v.state==='unknown'?'点击前数据不足':v.enter===null&&v.exit===null?(v.pct<=v.threshold?'全段在区间内':'未进入区间'):(at(v.enter)||'片段起点')+' 至 '+(at(v.exit)||'片段终点');
  const speed=x=>'<strong>'+num(x.pct)+'%</strong> <span class="verdict '+x.state+'">'+stateLabel[x.state]+'</span>';
  $('#reading').innerHTML='<div>'+speed(v)+(b?'　→　'+speed(b):'')+'</div><div>原始速度 '+num(v.speed,2)+' '+v.unit+'　·　按住 '+(pt.active||'无')+'<br>最近低速区间　'+interval+'</div>';
  $('#event-release').textContent=pt.releases.map(x=>
    x.key.toUpperCase()+' 复位到点击 '+num(x.offset)+(Number.isFinite(x.after)?' → '+num(x.after):'')+' ms'+
    (Number.isFinite(x.reverseGap)?'，反向衔接 '+num(x.reverseGap)+' ms':'')).join('　｜　');
  const data=evt.samples.map(p=>({...p,t:p.t-evt.t+650}));
  if(selection.config.rog){
    $('#trace-name').textContent=rogViewDepth?'上报键程':'按键状态';
    $('#rog-trace').innerHTML=icon('RefreshCw')+(rogViewDepth?'查看按键':'查看键程');
    $('#event-release').textContent=rogViewDepth?'该段收到 '+evt.depths.length+' 条 WASD 报告。空白表示缺少可用读数，已隐藏仍按住时的切键归零。':'Windows 开关时序用于估算移速。本段非零键程 '+evt.depths.filter(p=>p.mm>0).length+' 条，点「查看键程」检查。';
  }
  if(selection.config.rog&&rogViewDepth){
    const points=rogPlotPoints(evt.depths,evt.samples).map(p=>({...p,t:p.t-evt.t+650}));
    plot($('#click-chart'),points,930,selection.config.travel,[],true,650,false,true);
  }else plot($('#click-chart'),data,930,selection.config.travel,[],true,650,selection.config.digital);
  const canvas=$('#speed'),w=canvas.clientWidth,h=canvas.clientHeight,scale=devicePixelRatio||1;
  if(!w||!h)return;
  canvas.width=Math.round(w*scale);canvas.height=Math.round(h*scale);
  const c=canvas.getContext('2d');
  c.scale(scale,scale);
  const x=t=>54+(t+650)*(w-71)/930,y=p=>12+(100-p)*(h-38)/100;
  const path=(pts,color,lw=1,dash=[])=>{
    c.beginPath();c.lineWidth=lw;c.strokeStyle=color;c.setLineDash(dash);
    for(const [u,v] of pts)c.lineTo(u,v);
    c.stroke();
  };
  c.font='500 11px Manrope, sans-serif';c.textBaseline='middle';c.fillStyle='#e1f7f0';
  c.fillRect(x(-650),y(v.threshold),w-71,y(0)-y(v.threshold));
  c.fillStyle='#8490a9';c.textAlign='left';
  for(const pct of [0,50,100]){
    c.fillText(pct+'%',0,y(pct));path([[54,y(pct)],[w-17,y(pct)]],'#e2e7f1');
  }
  path([[54,y(v.threshold)],[w-17,y(v.threshold)]],'#36baa4',1,[5,4]);
  c.textAlign='center';
  for(let i=0;i<=6;i++){const t=i*155-650;c.fillText(t+' ms',x(t),h-7)}
  for(const sig of [v,b])if(sig)
    path(sig.curve.map(p=>[x(p.t),y(p.pct)]),sig===b?'#0ba899':'#6854eb',sig===b?1.9:2.6,sig===b?[5,5]:[]);
  path([[x(0),y(100)],[x(0),y(0)]],'#ed8b38',1.8,[5,4]);
  c.fillStyle=stateColors[v.state];c.beginPath();c.arc(x(0),y(v.pct),5,0,Math.PI*2);c.fill();
}
document.addEventListener('click',e=>{
  if(e.target.closest('#rog-trace')){rogViewDepth=!rogViewDepth;draw()}
  if(e.target.closest('#summary-csv'))exportSummary(selection);
  const pt=e.target.closest('[data-point]');
  if(pt){pick=+pt.dataset.point;draw()}
});
function motionDetails(r){
  const a=r.ad?.ok?r.ad:r.ws?.ok?r.ws:null;
  openDialog('如何判定稳定区间','<h3>移动与左键时序</h3><p>左键按下为 0 ms。回放前 650 ms 到后 280 ms 的输入。对角线方向归一化，相反方向抵消。按平地跑动估算，假设视角固定。</p><h3>'+
    games[selection.game]+'　·　'+r.motion.maxSpeed+' '+r.motion.unit+' 满速</h3><p>'+
    (selection.game==='cs2'?'地面摩擦与反向加速模型，反向键按得过久可能重新加速。':'按线性加减速估算，单纯松键也能进入低速区间。')+
    ' 以 '+r.motion.threshold+'% 为低速参考线。绿色区域表示估计速度低于参考线。</p>'+
    '<div class="guide">'+r.notes.map(esc).join('<br>')+'</div>'+
    (r.rog?rogHelp+[r.rog.ad,r.rog.ws].map((g,i)=>g.ok?'<div class="guide"><b>'+(i?'W / S':'A / D')+'</b><br>'+g.notes.map(esc).join('<br>')+'</div>':'').join(''):a?'<h3>行程建议</h3><p>松键到左键为点击时刻减去原键复位时刻。反向键衔接为反向触发时刻减去原键复位时刻。表中取中位数。负值代表点击或反向触发在先。</p>'+
      [r.ad,r.ws].map((g,i)=>g.ok?'<div class="guide"><b>'+(i?'W / S':'A / D')+'</b><br>'+g.notes.map(esc).join('<br>')+'</div>':'').join(''):''));
}

function exportSummary(s){
  const rows=['group,time_ms,game,held,movement_320ms,unit,max_speed,threshold_pct,speed,pct,state,enter_ms,exit_ms,proposed_speed,proposed_pct,proposed_state,proposed_enter_ms,proposed_exit_ms'];
  for(const p of s.result.points){
    const x=p.baseline,y=p.proposed;
    rows.push([p.index+1,p.t.toFixed(3),s.game,p.active,p.moving,x.unit,x.maxSpeed,x.threshold,x.speed,x.pct,x.state,x.enter,x.exit,y?.speed,y?.pct,y?.state,y?.enter,y?.exit].join(','));
  }
  downloadCsv(rows.join('\r\n'),'keyboardLab-Motion.csv');
}
