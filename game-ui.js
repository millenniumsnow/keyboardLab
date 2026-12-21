// SPDX-License-Identifier: GPL-3.0-only
'use strict';
const games={cs2:'CS2',valorant:'无畏契约',practice:'换向练习'};
let game='cs2',scopeAll=false,clickTimes=[],pendingClicks=[],pick=0,frozenClicks=[];
try{const stored=localStorage.getItem('fuzzy.game');if(Object.hasOwn(games,stored))game=stored}catch{}
function updateGame(){
  const practice=game==='practice';
  $('#game span').textContent=games[game];
  $('#game').disabled=checking;
  $('#live-title').textContent=practice?'急停测试':'实战急停分析';
  $('#instruction').textContent=source==='demo'?'示例仅供体验，开始后可预览模拟报告。':practice?intro:'开始采集后切回游戏，对局结束再回来查看分析。';
  $('#play-line').hidden=practice;
  $('#live').classList.toggle('playing',!practice);
  $('.click-legend').hidden=practice;
  $('#game-caption').textContent=game==='cs2'?'关注原方向松开、反向键触发与首次点击的时序。':'关注松键和首次点击的间隔，单纯松键也计入分析。';
  $('#scope').disabled=false;$('#model').disabled=false;
  if(!practice)$('#model span').textContent='移速阈值 '+getModel(game).threshold+'%';
  $('#scope span').textContent=source==='demo'?'模拟左键':scopeAll?'所有外部窗口':'仅游戏窗口';
  $('#play-line').classList.remove('recording');
}
$('#game').onclick=()=>{
  const html=Object.keys(games).map((v,i)=>'<button data-value="'+v+'" class="'+(v===game?'chosen':'')+'">'+
    icon(['Crosshair','Target','Keyboard'][i])+'<div>'+games[v]+'<span>'+['反向急停 · 鼠标左键','松键急停 · 鼠标左键','仅测键盘 · 交替按 A 和 D'][i]+'</span></div>'+(game===v?icon('Check'):'')+'</button>').join('');
  showMenu($('#game'),html,v=>{
    if(config?.digital&&v==='practice'){toast(config.rog?'ROG 为单键上报，请用实战模式采集':'换向练习需要模拟键程，请选择实战模式');return}
    game=v;scopeAll=false;clickTimes=[];pendingClicks=[];
    try{localStorage.setItem('fuzzy.game',v)}catch{}
    resetRun();draw();
  });
};
$('#scope').onclick=()=>{
  if(source==='demo'){gameHelp();return}
  showMenu($('#scope'),'<button data-value="game">'+icon('MonitorDot')+'<div>仅游戏窗口<span>根据前台窗口标题识别，推荐</span></div></button><button data-value="other">'+icon('MousePointerClick')+'<div>所有外部窗口<span>适用于窗口识别失败或其他练习环境</span></div></button>',v=>{scopeAll=v==='other';updateGame()});
};
function gameHelp(){
  openDialog('实战采集指南','<h3>选择和你一致的操作方式</h3><p><b>CS2</b>　松开原方向后，短按反向键可更快减速。程序会比较松键、反向输入和点击的先后，反向键仍按下也可能是有意操作。</p>'+
    '<p style="margin-top:10px"><b>无畏契约</b>　松开移动键后会很快减速。单纯松键也有效，不要求额外按反方向。斜移时还会考虑 W 和 S。</p>'+
    (config?.hfx?'<h3>魔导士 ACE HFX</h3><p>'+hfxNotice+' 结束采集后将自动退出工厂测试模式。如设备异常，请拔插键盘。</p>':config?.rog?rogHelp:'')+'<h3>开始后切换到游戏</h3><p>支持最小化运行。默认只在前台窗口标题匹配所选游戏时统计鼠标左键。如一直是 0，可切换到「所有外部窗口」重试。程序不保存窗口标题、鼠标位置或移动轨迹。</p>'+
    '<h3>结束后查看报告</h3><p>单次点击可查看移速。每组键程建议需 12 次有效松键，两侧各至少 3 次。返回程序点击「结束采集」，查看每个样本的移速曲线。连点按组统计，长按仅计首次按下。</p>'+
    '<div class="guide">只读 WASD 和左键，速度由四键估算。无法确认真实开火、角色速度、跳跃或命中。游戏菜单单击也可能混入。程序不读游戏内存，不模拟按键。请遵守游戏与赛事规则。</div>'+
    '<div class="actions"><button class="secondary" id="demo-help">'+icon('CirclePlay')+'体验示例</button><button class="primary" id="gotit">知道了</button></div>');
}
function beginPlay(){
  capture={game,mode,model:getModel(game),config,demo:source==='demo',start:series.at(-1)?.t||0,events:[],clicks:0,windows:0};
  clickTimes=[];pendingClicks=[];
  $('#pref').disabled=true;$('#scope').disabled=true;$('#model').disabled=true;
  $('#run').classList.add('running');$('#run').innerHTML=icon('Square')+'<span>结束采集</span>';$('#run').blur();
  $('#play-line').classList.add('recording');
  $('#instruction').textContent='可以切回游戏，最小化后也会继续记录。';
  setHint(config.hfx?'HFX 正在采集，结束时自动退出工厂测试模式。':'正常对局即可，回到此处结束采集。');
  if(capture.demo){showProgress(0,0,0,true);return}
  send('play:'+game+(scopeAll?':all':''));
}
const gameTime=ms=>[Math.floor(ms/60000),Math.floor(ms/1000)%60].map(x=>String(x).padStart(2,'0')).join(':');
function showProgress(elapsed,clicks,count,focused){
  const label=capture.demo?'模拟采集':focused?'后台采集中':'等待切回'+(scopeAll?'外部窗口':games[game]);
  $('#game-caption').textContent=label+'　·　'+gameTime(elapsed)+'　·　'+clicks+' 组点击　·　'+count+' 段回放';
  $('#instruction').textContent=capture.demo?'示例数据正在播放，完成后自动展示报告。':'采集期间可最小化，回到此处点击「结束采集」。';
  if(capture.config.rog&&rogWarning){setHint('缺少非零键程。请逐键慢按并查看「连接诊断」。');return}
  if(count>0)setHint(count>=20?'已保留 '+count+' 段回放，可随时结束分析。':'已记录点击，建议至少收集 20 段。');
}
function onPlay(data){
  if(!capture?.game)return;
  if(data.type==='playError'){
    capture=null;checking=false;endHfx();resetRun();
    openDialog('采集未完成','<p style="margin-top:12px">'+esc(data.message)+'</p>');return;
  }
  if(data.type==='playStatus'){
    clickTimes.push(...data.markers.map(t=>t/1000));
    clickTimes=clickTimes.filter(t=>t>data.elapsed+(capture.config.hfx||capture.config.rog?capture.start:0)-12500);
    showProgress(data.elapsed,data.clicks,data.windows,data.focused);
    capture.windows=data.windows;capture.clicks=data.clicks;
  }
  if(data.type==='playFinished'){
    const windows=data.windows.map((w,index)=>{
      const t=w[0]/1000,samples=[];
      for(let i=1;i<w.length;i+=5)samples.push({t:t+w[i]/1000,a:w[i+1]/1000,d:w[i+2]/1000,w:w[i+3]/1000,s:w[i+4]/1000});
      return capture.config.rog?{t,samples,depths:decodeDepths(data.depths?.[index],t)}:{t,samples};
    });
    analyzePlay(windows,data.duration,data.clicks);
  }
}
function gameDemo(time,c){
  const dt=time-c.start-400,i=Math.floor(dt/780),x=dt-i*780;
  if(i<0)return {t:time,a:0,d:0,w:0,s:0};
  const smooth=x=>x<=0?0:x>=1?1:x*x*(3-2*x);
  const fall=429+Math.round(Math.sin(i*3.96)*32);
  const height=2.67+.44*Math.sin(i*.97);
  const original=height*smooth((x-60)/48)*smooth((fall+41-x)/41);
  const reverseStart=fall+Math.round(Math.cos(i*2.3)*17);
  const reverse=c.game==='cs2'||i%4===0?1.75*smooth((x-reverseStart)/36)*smooth((reverseStart+110-x)/32):0;
  const depths=[original,reverse].map((v,j)=>Math.round(Math.max(0,v+.01*Math.sin(time/7+j*4))*100)/100);
  const click=2*Math.round((fall+(i%7===0?-10:98+27*Math.cos(i)))/2);
  if(x===click){
    pendingClicks.push(time);clickTimes.push(time);c.clicks++;
  }
  const forward=i%5===2?0:height*smooth((x-120)/52)*smooth((fall+(i%4===0?170:-26)-x)/42);
  return {t:time,a:depths[i%2],d:depths[1-i%2],w:i%2?forward:0,s:i%2?0:forward};
}
function simulateClicks(batch){
  const c=capture;
  const end=batch.at(-1).t;
  while(pendingClicks.length&&pendingClicks[0]<=end-280){
    const t=pendingClicks.shift();c.events.push({t,samples:series.filter(p=>p.t>=t-650&&p.t<=t+280)})
  }
  showProgress(end-c.start,c.clicks,c.events.length,true);
  if(c.events.length>=20)finishPlay();
}
function finishPlay(){
  if(!capture?.game||checking)return;
  checking=true;$('#run').disabled=true;$('#run span').textContent='分析中…';
  if(capture.demo)analyzePlay(capture.events,(series.at(-1)?.t||0)-capture.start,capture.clicks);
  else send('finishPlay');
}
function analyzePlay(events,duration,clicks){
  const test=capture;
  capture=null;test.events=events;endHfx();
  runAnalysis(test,test.mode,result=>{
    checking=false;resetRun();
    if(!result.ok){
      const tip=!clicks?'未识别到游戏窗口中的左键按下。若游戏窗口标题不同，可在「仅游戏窗口」菜单切换到「所有外部窗口」重试。':!events.length?'未收到足够的键盘采样，请稍后再试。':result.reason;
      openDialog('本次样本不足','<p style="margin-top:12px">共 '+clicks+' 组点击，保存 '+events.length+' 段回放，可分析 '+(result.pairs||0)+' 次。</p><div class="guide">'+esc(tip)+'</div><div class="actions"><button class="secondary" id="dismiss">返回监测</button><button id="continue-test" class="primary">重新采集</button></div>');return;
    }
    const report={id:Date.now(),model:test.model,mode:test.mode,game:test.game,demo:test.demo,config:test.config,duration,result,events,clicks};
    if(!test.demo){
      const {events:raw,...summary}=report;
      const {points,...compact}=result;
      summary.result=compact;records.unshift(summary);records=records.slice(0,30);storeRecords();
    }
    lastReport=selection=report;pick=0;setHint('采集完成，匹配 '+result.pairs+' 组点击。',true);go('report');
  });
}
function playCompare(s){
  const r=s.result,cs=s.game==='cs2';
  const early=x=>x.late+x.both;
  const state=x=>'原设置下，单按原键 '+x.late+' 次，双键重叠 '+x.both+' 次，单按反向键 '+x.reverse+' 次，双键均松开 '+x.neutral+' 次';
  return '<article><div class="section-head"><h2>'+icon('MousePointerClick')+'左键与移动时序</h2><span class="badge">置信度 · '+r.confidence+'</span></div><div class="metrics">'+
    metric('松键到左键','offset',r)+metric('松键延迟','delay',r)+
    metric('原方向未松','countLate',{current:{countLate:early(r.current)},optimized:{countLate:early(r.optimized)}},'次')+
    (cs?metric('反向键衔接','reverseGap',r):metric('双键均松开','neutral',r,'次'))+'</div>'+
    '<div class="guide"><strong>原设置 → 建议值</strong>　负时间表示点击或反向输入早于原方向松开。<br>'+state(r.current)+'。</div></article>'
}
function playReplay(s){
  const r=s.result,cs=s.game==='cs2';
  const desc=cs?'记录到 '+r.current.reverseAction+' 次反向输入。反向键可以辅助减速，仍按着反向键不一定代表失误。':'松开原方向即可减速。单纯松键和反向换向均参与分析，不要求按反向键。';
  return (s.events&&r.points?.length?'<article class="chart" id="events-chart"><div class="section-head"><h2>'+icon('ChartSpline')+'点击回放</h2><div class="legends"><span>A 键</span><span>D 键</span><span>原触发点</span><span class="click-legend">左键 0 ms</span></div><div class="actions"><button class="border-icon" id="prev-click" aria-label="上一段">'+icon('ArrowLeft')+'</button><b id="pos"></b><button class="border-icon" id="next-click" aria-label="下一段">'+icon('ArrowRight')+'</button></div></div><div class="plot"><canvas id="click-chart"></canvas><div class="cursor-info" hidden></div></div><p class="sample-info" id="sample-info"></p></article>':'')+
    '<div class="guide"><strong>'+games[s.game]+'　</strong>'+desc+' 数据仅反映 A / D 与首次左键的时序，不能判断游戏内是否已停稳或实际开火。</div>';
}
function drawEvent(){
  const s=selection,r=s.result;
  if(!s.events||!r.points?.length||!$('#click-chart'))return;
  pick=Math.min(r.points.length-1,Math.max(0,pick));
  const pt=r.points[pick],evt=s.events[pt.index];
  if(!evt)return;
  $('#pos').textContent=(pick+1)+' / '+r.points.length;
  $('#prev-click').disabled=pick===0;$('#next-click').disabled=pick>=r.points.length-1;
  $('#sample-info').textContent='原方向 '+pt.key.toUpperCase()+'　·　松键到点击 '+num(pt.offset)+' ms　→　'+num(pt.after)+' ms　·　'+({neutral:'双键均松开',late:'原方向仍按住',both:'双键重叠',reverse:'反方向按住'}[pt.state]||'');
  const data=evt.samples.map(p=>({...p,t:p.t-evt.t+650}));
  plot($('#click-chart'),data,930,s.config.travel,[s.config.a.actuation,s.config.d.actuation],true,650);
}
document.addEventListener('click',e=>{
  const id=e.target.closest('button')?.id;
  if(id==='prev-click'||id==='next-click'){pick+=id==='prev-click'?-1:1;draw()}
});
function playDetails(r){
  openDialog('实战分析依据','<h3>先找到与横移相关的点击</h3><p>鼠标左键按下时记为 0 ms。对照前 650 ms 和后 280 ms 的按键深度，识别原方向、有无反向输入，以及左键按下时的键盘状态。只对能匹配的片段进行估算。</p>'+
    '<h3>怎样读时间差</h3><p>松键到左键为点击时刻减去原方向复位时刻，反向衔接为反向键触发时刻减去原方向复位时刻。正数代表松键在先，负数代表点击或反向键在先。单击回放中的按键状态基于原设置。</p>'+
    '<div class="guide">'+r.notes.map(esc).join('<br>')+'<br>约 '+num(1000/r.hz)+' ms 采一次键程。鼠标和键盘的硬件报告延迟不同，微小差别需重复验证。</div>');
}

