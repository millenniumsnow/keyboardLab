// SPDX-License-Identifier: GPL-3.0-only
'use strict';
// The stream supplies depth only. Baseline values are confirmed by the
// owner on every connection, never inferred from model or switch defaults.
let hfxProfile=null;
const hfxNotice='HFX 以手填触发值和死区回放。设置若与 Gear Link 不一致，模拟结果会有偏差。';
function hfxSetup(){
  if(capture||checking)return;
  const profile=hfxProfile||{};
  const field=(name,val,min,max)=>'<input type="number" required name="'+name+'" min="'+min+'" max="'+max+'" step="0.1" value="'+val+'">';
  const rows=['w','a','s','d'].map(k=>{
    const p=profile[k]||{actuation:1,on:true,press:.2,release:.2};
    return '<tr><th scope="row"><b class="pill k-'+k+'">'+k.toUpperCase()+'</b></th><td>'+
      field(k+'ap',p.actuation,.1,4)+'</td><td><input type="checkbox" name="'+k+'rt" '+(p.on?'checked':'')+' aria-label="'+k+' RT"></td><td>'+
      field(k+'press',p.press,.1,2.5)+'</td><td>'+field(k+'release',p.release,.1,2.5)+'</td></tr>';
  }).join('');
  openDialog('魔导士 ACE HFX · 四键监测',
    '<form id="hfx-form"><p class="explanation">M605 标准版　/　USB 1.60　/　4.00 mm</p>'+
    '<div class="guide hfx-alert">临时进入工厂测试模式，可能影响第 7 个配置或短暂中断输入。长时运行风险未知。请先关闭 Gear Link 并保存工作。如异常，请拔插键盘。</div>'+
    '<h3>核对回放参数（mm）</h3><p>请按 Gear Link 和实体 RT 开关填写。'+(hfxProfile?'已带入本次运行中填写的数值。':'初始值仅为示例。')+'这些值只用于模拟。</p>'+
    '<table><thead><tr><th>键位</th><th>首次触发</th><th>RT</th><th>按下</th><th>抬起</th></tr></thead><tbody>'+rows+'</tbody></table>'+
    '<div class="fields"><label>上死区'+field('top',profile.top??.2,0,.5)+'</label><label>下死区'+field('bottom',profile.bottom??.2,0,.5)+'</label></div>'+
    '<p class="explanation">预览限 60 秒。开始采集后持续到结束，随后自动退出测试模式。</p>'+
    '<div class="actions"><button class="secondary" type="button" id="hfx-cancel">取消</button>'+
    '<button class="primary" type="submit">确认参数并开启测试模式</button></div></form>');
  const form=$('#hfx-form'),f=form.elements;
  for(const k of channels){
    const toggle=()=>{f[k+'press'].disabled=f[k+'release'].disabled=!f[k+'rt'].checked};
    f[k+'rt'].onchange=toggle;toggle();
  }
  form.onkeydown=e=>{if(e.key==='Enter'&&e.target.tagName==='INPUT')e.preventDefault()};
  form.onsubmit=e=>{
    e.preventDefault();
    const v={top:+f.top.value,bottom:+f.bottom.value};
    for(const k of channels){
      const on=f[k+'rt'].checked;
      v[k]={on,actuation:+f[k+'ap'].value,press:on?+f[k+'press'].value:.2,release:on?+f[k+'release'].value:.2};
    }
    hfxProfile=v;
    $('dialog').close();go('live');deviceMode='hfx';disconnect();
    source='real';warn('');$('#dname').textContent='连接中';$('#run').disabled=true;
    send('connect:hfx');
  };
}
function endHfx(){
  if(!config?.hfx)return;
  disconnect();
  $('#dname').textContent='HFX · 已停止';
  $('#run').disabled=checking;
  $('#run span').textContent='重新连接 HFX';
  setHint('已停止 HFX 监测。再次连接时请核对回放参数。');
}
let hfxTest;
function verifyHfxSetup(){
  // No port is opened by --verify-hfx. Exercise the real packaging path.
  hfxSetup();
  const form=$('#hfx-form'),status={synthetic:true,inputs:form.querySelectorAll('input').length};
  const f=form.elements;
  f.wrt.click();status.toggle=f.wpress.disabled&&f.wrelease.disabled;f.wrt.click();
  f.wap.value='1.2';f.drelease.value='0.3';
  hfxTest=status;
  form.requestSubmit();
}
function verifyHfx(){
  const status=hfxTest;
  status.submit=connected&&config.hfx&&config.w.actuation===1.2&&config.d.release===.3&&config.s.release===.2&&config.top===.2;
  const events=[];
  for(let n=0;n<32;n++){
    const t=1000+n*1200,key=channels[n%4],samples=[];
    for(let x=-650;x<=280;x+=5){
      const v=Math.max(0,Math.min(4,(x+450)/15,(-70-x)/15));
      samples.push({t:t+x,a:0,d:0,w:0,s:0,[key]:Math.round(v*50)/50});
    }
    events.push({t,samples});
  }
  for(const e of events.slice(0,4))feed(e.samples);
  runAnalysis({events,game:'cs2',config},'balanced',result=>{
    try {
      status.clicks=result.pairs;status.ad=result.ad?.ok;status.ws=result.ws?.ok;
      selection={id:Date.now(),mode:'balanced',demo:true,game:'cs2',config,events,duration:39000,result};
      go('report');$('#next-click').click();
      status.report=!!$('.axes')&&$('#pos').textContent==='2 / 32'&&$('#report').innerText.includes('手填');
      go('live');selection=null;endHfx();
      status.stopped=!connected&&!config&&$('#run span').textContent==='重新连接 HFX';
      $('#dname').textContent='ACE HFX · 合成自检';
      $('#instruction').textContent='合成数据，未连接实机。';
      hfxSetup();
    }catch(error){status.error=String(error)}
    setTimeout(()=>send('verified:'+JSON.stringify(status)),200);
  });
}
