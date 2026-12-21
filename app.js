// SPDX-License-Identifier: GPL-3.0-only
'use strict';
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const bridge = window.chrome?.webview;
const send = value => bridge?.postMessage(value);
const icon = (name, cls='') => '<svg aria-hidden="true" class="'+cls+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.95" stroke-linecap="round" stroke-linejoin="round">'+glyphs[name]+'</svg>';
$$('[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));
const esc=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const prefNames={balanced:'均衡模式',speed:'速度优先',stable:'稳定优先'};
const params=[['actuation','首次触发','ArrowDownToLine'],['press','RT 按下','ChevronsDown'],['release','RT 抬起','ArrowUpFromLine']];
const mm=n=>Number.isFinite(n)? n.toFixed(Math.abs(n*100-Math.round(n*100))<.00001?2:3):'—';
const num=(v,precision=1)=>Number.isFinite(v)?v.toFixed(precision):'—';
const pair=(cfg,k)=>['a','d'].map(c=>!cfg?'—':k!=='actuation'&&!cfg[c].on?'关闭':mm(cfg[c][k]));
const merged=(cfg,k)=>[...new Set(pair(cfg,k))].join(' / ');
const fmtTime=s=>new Date(s).toLocaleString('zh-CN',{hour12:false,month:'2-digit',day:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});
let page='live',mode='balanced',config=null,source='idle',connected=false,verify=false;
let series=[],capture=null,lastReport=null,selection=null,records=[],seconds=5,frozen=null,lastRate=0,lastCount=0;
let demoTimer,toastTimer,lastProgress=-Infinity,checking=false,recomputeId=0;
const intro='交替按下 A 和 D，按你在游戏中的节奏左右换向。';
try { records=JSON.parse(localStorage.getItem('fuzzy.reports')||'[]').filter(r=>r.result?.ok&&r.config&&prefNames[r.mode]); } catch {}
function toast(msg){
  clearTimeout(toastTimer);$('#toast').textContent=msg;$('#toast').hidden=false;
  toastTimer=setTimeout(()=>$('#toast').hidden=true,2800);
}
function openDialog(title,body){
  $('dialog h2').textContent=title;$('#dialog-body').innerHTML=body;
  if(!$('dialog').open) $('dialog').showModal();
}
$('#close').onclick=()=>$('dialog').close();
$('dialog').addEventListener('click',e=>{
  if(e.target===$('dialog')){let r=e.target.getBoundingClientRect();if(e.clientX<r.x||e.clientY<r.y||e.clientX>r.right||e.clientY>r.bottom)e.target.close();}});
function showMenu(anchor,html,click) {
  const menu=$('#menu');
  if(!menu.hidden&&menu.dataset.from===anchor.id){menu.hidden=true;return}
  menu.dataset.from=anchor.id; menu.innerHTML=html;menu.hidden=false;
  const rect=anchor.getBoundingClientRect();
  menu.style.top=Math.min(innerHeight-menu.offsetHeight-8,rect.bottom+8)+'px';
  menu.style.left=Math.max(10,rect.right-menu.offsetWidth)+'px';
  menu.onclick=e=>{const btn=e.target.closest('button');if(btn){menu.hidden=true;click(btn.dataset.value)}};
}
addEventListener('click',e=>{if(!e.target.closest('#menu,#device,#pref,#change-mode,#game,#scope'))$('#menu').hidden=true});
addEventListener('keydown',e=>{if(e.key==='Escape')$('#menu').hidden=true});
addEventListener('resize',()=>{$('#menu').hidden=true;draw()});
addEventListener('scroll',()=>$('#menu').hidden=true);
function chooseMode(el,current,apply){
  const items=Object.keys(prefNames).map((m,i)=>'<button class="'+(current===m?'chosen':'')+'" data-value="'+m+'">'+
    icon(['Gauge','Zap','ShieldCheck'][i])+'<div>'+prefNames[m]+'<span>'+['兼顾响应速度和误触','减小防抖余量，优先响应','增加防抖余量，减少误触'][i]+'</span></div>'+(current===m?icon('Check'):'')+'</button>').join('');
  showMenu(el,items,apply);
}
$('#pref').onclick=()=>chooseMode($('#pref'),mode,m=>{mode=m;$('#pref span').textContent=prefNames[m]});
$('#help').onclick=()=>game!=='practice'?gameHelp():openDialog('急停测试指南',
  '<h3>01　先放松手指</h3><p>用 USB 连接键盘，确认 A、D 读数会随按压变化。测试前保持静止约 1 秒。请在安全的练习环境中操作。</p>'+
  '<h3>02　交替换向</h3><p>开始测试后，按住 A 向左移动，再松开 A 并按 D。用平常的节奏反复切换，每次按深约 1 mm 以上，松开时让键帽回到顶部。完成 20 次后松手，程序会自动分析。也可以在完成 6 次以上后手动结束。</p>'+
  '<h3>03　到 '+(config?.hfx?'Gear Link':'ATK HUB')+' 试用</h3><p>对照报告选择 A 和 D，设置首次触发行程并开启快速触发（RT），分别填入按下和抬起距离。改完后回到设备菜单重新连接并核对配置，使用相同节奏复测。</p>'+
  '<div class="guide">练习模式只分析 A / D 键程。结果基于手指动作回放，未测量游戏内角色速度。改键、SOCD 或其他高级按键功能可能影响实际表现。</div>'+
  '<div class="actions"><button class="secondary" id="demo-help">'+icon('CirclePlay')+'体验示例</button><button class="primary" id="gotit">知道了</button></div>');
$('#dialog-body').addEventListener('click',e=>{
  const id=e.target.closest('button')?.id;if(!id)return;
  $('dialog').close();
  if(id==='demo-help')startDemo();
  if(id==='continue-test') startTest();
  if(id==='clear-history'){records=[];storeRecords();if(selection!==lastReport)selection=lastReport;renderHistory()}
});
$('#device').onclick=()=>{
  const cmd=(action,ic,label)=>'<button data-value="'+action+'">'+icon(ic)+label+'</button>';
  showMenu($('#device'),'<div class="info"><b>'+(source==='demo'?'示例数据':connected?esc(config.name)+' · 已连接':'未连接')+'</b><br><small>'+
    (config?.hfx?'HFX 临时测试模式 · 4.00 mm':config?.rog?'实验适配 · 单键上报 · 0.01 mm':config?.digital?'通用开关模式 · 无模拟键程':config?'全行程 '+mm(config.travel)+' mm　步进 '+mm(config.step)+' mm<br>上下死区 '+mm(config.top)+' / '+mm(config.bottom)+' mm':'需要 USB 连接')+'</small></div>'+
    (bridge?cmd('connect','RefreshCw','ATK / Fuzzy · 读取键程')+cmd('hfx','AudioLines','ROG 魔导士 ACE HFX')+cmd('rog','AudioLines','ROG 魔导士 75 HE · 实验')+cmd('digital','Keyboard','通用 WASD · 所有键盘'):'')+
    (connected?cmd('stop','Power',source==='demo'?'退出示例':'断开监测'):'')+
    (source!=='demo'?cmd('demo','CirclePlay','体验示例数据'):''),value=>{
      if(capture||checking){toast('请先结束本次测试');return}
      if(value==='hfx'){hfxSetup();return}
      if(value==='demo')startDemo();
      else if(['connect','digital','rog'].includes(value)){deviceMode=value;connect()}
      else if(value==='stop'&&source==='demo'&&bridge&&deviceMode!=='hfx')connect();
      else {disconnect();go('live');warn(bridge?'已断开监测。':'请运行 keyboardLab.exe 连接真实键盘。')}
    });
};
let deviceMode='connect';
const channels=['a','d','w','s'];
function showTable(cfg){
  const rog=!!cfg?.rog,digital=!!cfg?.digital&&!rog;
  $('#live').classList.toggle('rog',rog);
  $('.frequency').title=rog?'最近一秒内实际收到的 WASD 键程报告数，静止时可能为零':digital?'每秒四键状态采样数':'每秒实际收到的有效深度样本数';
  $('.settings .hub').innerHTML=(rog||cfg?.hfx?'Gear Link':'ATK HUB')+icon('ExternalLink');
  $('#live').classList.toggle('digital',digital);
  $('.monitor h2').innerHTML=icon('AudioLines')+(digital?'实时按键':'实时键程');
  $('.chart h2').innerHTML=icon('ChartSpline')+(digital?'按键状态':'键程曲线');
  $('.settings h2').innerHTML=icon('Settings2')+(cfg?.hfx?'回放设置 · 手填':rog?'键程信号':digital?'通用开关模式':'触发设置');
  $('.settings .hub').hidden=digital||!!cfg?.hfx||(!cfg&&['hfx','rog'].includes(deviceMode));
  $('#rog-info').hidden=!cfg?.rog||!rogDiagnostic;
  $('#live-table').innerHTML=rog?rogTable():digital?'<div class="digital-help">读取 Windows 的 W、A、S、D 按下和松开状态。可回放移动速度和左键时序。<br>当前模式没有模拟深度，无法推荐触发行程或 RT。</div>':
    '<div class="table-row"><span>当前 · mm</span>'+channels.map(k=>'<span><b class="pill k-'+k+'">'+k.toUpperCase()+'</b></span>').join('')+'</div>'+
    params.map(([key,name,ic])=>'<div class="table-row"><span class="keylabel">'+icon(ic)+name+'</span>'+channels.map(k=>'<strong>'+(!cfg?.[k]?'—':key!=='actuation'&&!cfg[k].on?'关闭':mm(cfg[k][key]))+'</strong>').join('')+'</div>').join('');
  $('#travel-info').textContent=cfg?.hfx?'HFX 工厂测试模式　/　4.00 mm　/　设置步进 0.10 mm':rog?'实验适配　·　全行程 3.50 mm　·　'+(cfg.subscribed?'已请求临时键程通知':'仅监听现有通知'):digital?'Windows · 仅四键开关状态':cfg?(cfg.experimental?'实验适配　':'')+(cfg.travelEstimated?'估计':'')+'全行程 '+mm(cfg.travel)+' mm　 /　上、下死区 '+mm(cfg.top)+'、'+mm(cfg.bottom)+' mm':'';
  $('#threshold').textContent='首次触发';
  $('#threshold').hidden=digital||rog;
}
function warn(text){
  $('#try-hfx').hidden=!bridge||deviceMode==='hfx'||deviceMode==='rog'||!text;
  $('#rog-error').hidden=!text||!rogDiagnostic||deviceMode!=='rog';
  $('#try-rog').hidden=!bridge||deviceMode==='rog'||!text;$('#notice').hidden=!text;$('#notice span').textContent=text;$('#retry').hidden=!bridge||!text;$('#fallback').hidden=!bridge||deviceMode==='digital'||!text;
}
function setHint(text,link=false){
  $('#hint span').textContent=text;
  if(link){const a=document.createElement('a');a.textContent=' 查看报告 →';a.onclick=()=>{selection=lastReport;go('report')};$('#hint span').appendChild(a)}
}
function resetRun(){
  updateGame();
  $('#run').classList.remove('running');$('#run').innerHTML=icon('Play')+'<span>'+(game==='practice'?'开始测试':'开始采集')+'</span>';
  if(!connected&&deviceMode==='hfx')$('#run span').textContent='重新连接 HFX';
  $('#run').disabled=(!connected&&deviceMode!=='hfx')||checking;$('#pref').disabled=!!config?.digital&&!config?.rog;
  setHint(config?.hfx?'预览 60 秒。结束采集后自动退出工厂测试模式。':config?.rog?'请逐个按 WASD 检查键程。移速按 Windows 四键状态估算。':config?.digital?'采集结束后，查看每次点击时的模拟速度。':game==='practice'?'完成测试后，查看适合你的触发行程。':'采集结束后，查看时序对比与键程建议。');
}
function disconnect(){
  awaitingStart=false;
  clickTimes=[];pendingClicks=[];
  clearInterval(demoTimer);clearRog();rogDiagnostic='';
  if(source==='real')send('disconnect');
  connected=false;source='idle';config=null;series=[];capture=null;
  $('#pref').hidden=false;
  $('#device').className='device';$('#dname').textContent='未连接';$('#rate').textContent='— Hz';
  setFrozen(false);showTable(null);resetRun();keys(0,0);draw();
}
function connect(){
  if(deviceMode==='hfx'){hfxSetup();return}
  disconnect();source='real';$('#dname').textContent='连接中';warn('');send(deviceMode==='rog'?'connect:rog':deviceMode==='digital'?'connect:digital':'connect')
}
$('#try-hfx').onclick=hfxSetup;
$('#rog-error').onclick=$('#rog-info').onclick=showRogDiagnostic;
$('#try-rog').onclick=()=>{deviceMode='rog';connect()};
$('#retry').onclick=connect;
$('#fallback').onclick=()=>{deviceMode='digital';connect()};
function ready(cfg){
  config=cfg;connected=true;
  if(cfg.hfx)deviceMode='hfx';
  if(cfg.rog)deviceMode="rog";
  if(cfg.digital&&game==='practice')game='cs2';
  showTable(cfg);
  $('#pref').hidden=!!cfg.digital&&!cfg.rog;
  $('#device').className='device '+(source==='real'?'online':'demo');
  $('#dname').textContent=cfg.rog?'75 HE · 等待键程':source==='real'?cfg.name:'示例模式';
  lastRate=0;lastCount=0;resetRun();warn('');draw();
}
const caps=['A','D','W','S'].map(k=>{
  const el=$('#'+k);el.querySelector('.ruler').innerHTML='<b></b>'.repeat(17);
  return {el,label:el.querySelector('strong')};
});
function keys(a,d,w=0,s=0){
  [a,d,w,s].forEach((x,i)=>{
    const p=caps[i];
    p.el.style.setProperty('--level',config?.digital?x:Math.min(x/(config?.travel||3.2),1));
    p.label.textContent=connected?config.digital?x?'按下':'松开':x.toFixed(2):'—';
  });
}
function feed(batch,reports=[]){
  if(!connected||!batch.length)return;
  const cur=batch.at(-1),t=cur.t;
  if(series.length && batch[0].t-series.at(-1).t>250){
    lastCount=0;lastRate=batch[0].t;$('#rate').textContent='— Hz';
  }
  series.push(...batch);lastCount+=batch.length;
  if(config.rog)feedRog(cur,reports);
  if(config.hfx&&!capture&&!checking){
    const remaining=Math.max(0,60-Math.floor(t/1000));
    $('#travel-info').textContent='HFX 工厂测试模式　/　4.00 mm　/　预览剩余 '+remaining+' 秒';
  }
  if(t-lastRate>=800){
    const rate=Math.round(1000*lastCount/(t-lastRate));
    if(!config.rog)$('#rate').textContent=(source==='demo'?'模拟 · ':'')+rate+' Hz';
    if(verify){
      verify=false;
      const status={rate,config,samples:series.length,labels:$('#live-table').innerText};
      if(!capture){game='cs2';startTest();return}
      // Confirm that the packaged worker can process data after a real HID reconnect.
      capture=null;send('cancelPlay');resetRun();
      const sample=[];
      for(let i=0;i<3300;i+=2) {
        const val=offset=>Math.max(0,Math.min(1,offset/32,(174-offset)/32))*3.2;
        sample.push({t:i,a:val(i%360),d:val(i%360-180)});
      }
      const bench={actuation:.1,press:.1,release:.1,on:true};
      const synthetic=config.digital?{travel:3.2,a:bench,d:bench,top:.1}:config;
      runAnalysis({samples:sample,config:synthetic},'balanced',result=>{
        status.selfTest={ok:result.ok,pairs:result.pairs};
        const events=[];
        for(let n=0;n<22;n++){
          const samples=[];
          for(let t=-650;t<=280;t+=2){
            const a=Math.min(1,Math.max(0,Math.min(t+380,-t-60)/40))*3.2;
            const d=Math.min(1,Math.max(0,Math.min(t+80,24-t)/28))*3.2;
            samples.push({t:650+t,a:n%2?d:a,d:n%2?a:d,w:n%4===0?a:0,s:n%4===1?a:0});
          }
          if(config.digital) for(const x of samples)for(const k of channels)x[k]=Number(x[k]>.1);
          events.push({t:650,samples});
        }
        runAnalysis({events,game:'cs2',config},'balanced',r=>{
          status.playSelfTest={ok:r.ok,pairs:r.pairs,reason:r.reason,motion:r.motion};
          // Exercise the packaged UI on the same synthetic windows.
          try {
            selection={id:Date.now(),mode:'balanced',demo:true,game:'cs2',config,events,duration:22000,result:r};
            go('report');
            $('#next-click').click();
            status.reportUI=$('#pos').textContent==='2 / 22' && $('#speed').width>0 && $('#click-chart').width>0 &&
              (!!config.digital ? !$('.axes') : !!$('.axes'));
            selection=null;go('live');
          } catch (e) { status.reportUI=false;status.uiError=String(e); }
          send('verified:'+JSON.stringify(status));
        });
      });
    }
    lastRate=t;lastCount=0;
  }
  if(series[0].t<t-12000)series=series.filter(s=>s.t>=t-10500);
  if(page==='live'){if(!config.rog)keys(cur.a,cur.d,cur.w,cur.s);if(!frozen)draw()}
  if(!capture)return;
  if(capture.game){if(capture.demo)simulateClicks(batch);return}
  const cap=capture;
  cap.samples.push(...batch);
  if(t-lastProgress<200)return;
  lastProgress=t;
  const delta=t-cap.start;
  const {pairs,strokes}=FuzzyAnalysis.progress(cap.samples,config);
  const quiet=cap.samples.length>0 && cap.samples.slice(-Math.max(2,Math.round(cap.samples.length*390/Math.max(delta,1)))).every(p=>Math.max(p.a,p.d)<.32);
  $('#instruction').textContent='已换向 '+pairs+' 次  /  目标 20 次　·　A '+strokes.a+' 次　D '+strokes.d+' 次　·　'+Math.floor(delta/1000)+' 秒';
  setHint(pairs>=20?'松开双手，稍停片刻即可生成报告。':pairs>=6?'现在可以结束，完成 20 次后结果更可靠。':'按深约 1 mm，再松开换向。至少完成 6 次。');
  if((pairs>=20&&(cap.demo||quiet))||delta>=60000)finishTest();
}
bridge?.addEventListener('message',e=>{
  if(source!=='real')return;
  const data=e.data;
  if(data.type==='rogSignal'){updateRogSignal(data);return}
  if(data.type.startsWith('play')){onPlay(data);return}
  if(data.type==='config'){
    if(data.syntheticHfx&&data.setup){verifyHfxSetup();return}
    verify=data.verify&&!data.syntheticRog&&!data.syntheticHfx;
    rogDiagnostic=data.diagnostic||'';
    ready(data.config.hfx?{...data.config,...hfxProfile}:data.config);
    if(data.syntheticHfx){verifyHfx();return}
    if(data.syntheticRog){verifyRog();return}
    if(awaitingStart){awaitingStart=false;beginCapture()}
  }
  if(data.type==='error'){
    awaitingStart=false;
    checking=false;
    if(data.syntheticRog)deviceMode='rog';
    const interrupted=!!capture;disconnect();rogDiagnostic=data.diagnostic||'';
    warn(data.message+(interrupted?' 本次测试已中止。':''));
    if(data.syntheticRog)verifyRogProblem();
  }
  if(data.type==='samples'){
    const values=data.values,b=[];
    for(let i=0;i<values.length;i+=5)b.push({t:values[i]/1000,a:values[i+1]/1000,d:values[i+2]/1000,w:values[i+3]/1000,s:values[i+4]/1000});
    feed(b,decodeDepths(data.depths));
  }
});
function startDemo(){
  if(capture||checking){toast('请先结束本次测试');return}
  disconnect();source='demo';go('live');
  const baseline={actuation:.50,release:.2,press:.15,on:true};
  ready({name:'示例模式',travel:3.2,top:.1,bottom:.1,step:.005,actMin:.1,rtMin:.01,wasd:true,w:baseline,s:baseline,a:baseline,d:baseline});
  let time=0;
  const wave=(t,phase)=>{
    const i=Math.floor((t-phase)/1040),x=t-phase-1040*i-(Math.sin(i*21.32)*23);
    const smooth=u=>u<=0?0:u>=1?1:u*u*(3-2*u);
    const h=2.58+.53*Math.cos(i*1.825+phase);
    const value=h*smooth(x/70)*smooth((570-x+Math.sin(i*8)*40)/75);
    return Math.round(Math.max(0,value+.017*Math.sin(x/12)) *100)/100;
  };
  function generate(n){
    const b=[];
    for(let i=0;i<n;i++){
      time+=2;
      b.push(capture?.game?gameDemo(time,capture):{t:time,a:wave(time,63),d:wave(time,580),w:wave(time,255)*.7,s:wave(time,836)*.4});
    }
    feed(b);
  }
  generate(2600);
  const start=performance.now();
  demoTimer=setInterval(()=>generate(Math.max(0,Math.min(200,Math.floor((performance.now()-start+5200-time)/2)))),16);
}
let awaitingStart=false;
function startTest(){
  if(checking||capture)return;
  if(!connected){if(deviceMode==='hfx')hfxSetup();return}
  if(config.hfx||config.rog){beginCapture();return}
  if(source==='real'){
    connect();
    awaitingStart=true;
    $('#run span').textContent=deviceMode==='rog'?'连接设备…':'读取配置…';
    return;
  }
  beginCapture();
}
function beginCapture(){
  setFrozen(false);
  if(config.hfx)$('#travel-info').textContent='HFX 工厂测试模式　/　4.00 mm　/　设置步进 0.10 mm';
  $('#game').disabled=true;
  if(game!=='practice'){beginPlay();return}
  if(config.hfx)send('hfx:practice');
  capture={samples:[],start:series.at(-1)?.t??0,demo:source==='demo',config,mode};
  lastProgress=-Infinity;$('#run').classList.add('running');
  $('#run').innerHTML=icon('Square')+'<span>结束测试</span>';$('#pref').disabled=true;
  setHint('交替按 A、D，至少完成 6 次换向。');
  $('#run').blur();
}
$('#run').onclick=()=>capture?(capture.game?finishPlay():finishTest()):startTest();
function options(test,m){return {...test.config,...test.config.a,preference:m,game:test.game,model:test.model}}
function finishTest(){
  if(!capture)return;
  const test=capture;capture=null;checking=true;endHfx();resetRun();
  $('#run span').textContent='分析中…';setHint('正在对比不同触发与 RT 设置。');
  if(test.samples.length){
    const origin=test.samples[0].t;
    test.samples=test.samples.map(s=>({t:s.t-origin,a:s.a,d:s.d}));
  }
  runAnalysis(test,test.mode,result=>{
    checking=false;resetRun();
    if(!result.ok){
      openDialog('本次样本不足','<p style="margin:14px 0">有效换向 '+result.pairs+' 次，A 键 '+result.strokes.a+' 次，D 键 '+result.strokes.d+' 次。</p>'+
        '<div class="guide">'+esc(result.reason)+'</div><div class="actions"><button class="secondary" id="dismiss">返回监测</button><button class="primary" id="continue-test">重新测试</button></div>');
      return;
    }
    const report={id:Date.now(),mode:test.mode,demo:test.demo,result,config:test.config,duration:test.samples.at(-1).t, samples:test.samples};
    if(!test.demo){const {samples,...summary}=report;records.unshift(summary);records=records.slice(0,30);storeRecords()}
    lastReport=selection=report;setHint('测试完成，共 '+result.pairs+' 次换向。',true);go('report');
  })
}
function runAnalysis(test,m,callback){
  const id=++recomputeId;
  const engine=test.game?FuzzyPlay:FuzzyAnalysis;
  const data=test.game?test.events:test.samples;
  const backup=()=>{try{if(id===recomputeId)callback(engine.analyze(data,options(test,m)))}catch(e){checking=false;resetRun();toast('分析失败，请重新采样')}};
  // Worker source is injected by build.ps1. Plain-file previews run synchronously.
  const src=test.game?$('#motion-engine').textContent+'\n'+$('#rog-engine').textContent+'\n'+$('#game-engine').textContent:$('#engine').textContent;
  if(!src.trim()){setTimeout(backup,20);return}
  let worker,url;
  try {
    url=URL.createObjectURL(new Blob([src,'\nonmessage=e=>postMessage('+(test.game?'FuzzyPlay':'FuzzyAnalysis')+'.analyze(e.data.samples,e.data.opts))'],{type:'text/javascript'}));
    worker=new Worker(url);
    const done=()=>{worker.terminate();URL.revokeObjectURL(url)};
    worker.onmessage=e=>{done();if(id===recomputeId)callback(e.data)};
    worker.onerror=()=>{done();backup()};
    worker.postMessage({samples:data,opts:options(test,m)});
  }catch{worker?.terminate();if(url)URL.revokeObjectURL(url);backup()}
}
function storeRecords(){
  try{localStorage.setItem('fuzzy.reports',JSON.stringify(records))}catch{toast('历史记录无法写入本地存储')}
}
function setFrozen(freeze){
  frozen=freeze?series.slice():null;
  frozenClicks=freeze?clickTimes.slice():[];
  frozenRog=freeze?rogSeries.slice():null;
  const el=$('#pause');el.title=freeze?'继续曲线':'暂停曲线';
  el.setAttribute('aria-label',el.title);el.innerHTML=icon(freeze?'Play':'Pause');
  $('.cursor-info').hidden=true;draw();
}
$('#pause').onclick=()=>setFrozen(!frozen);
$('#times').onclick=e=>{
  const n=e.target.dataset.n;if(!n)return;
  seconds=Number(n);$$('#times button').forEach(b=>b.classList.toggle('selected',b===e.target));draw();
};

