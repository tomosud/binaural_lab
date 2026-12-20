import { youtubeVideoURL, captureTabAudio } from './tab-audio.js';
import { loadManifest, loadPreparedHrtf } from '../js/hrtf-loader.js';
import { applyFrontCue } from '../js/front-cue.js';
import { EqChain, EQ_PRESETS, parseParametricEq, getSavedEq } from '../js/eq.js';

const $ = id => document.getElementById(id);
const base = new URL('../', import.meta.url);
const demoBase = 'https://facebookresearch.github.io/DeFormer/';
const slots = [
  ['drums','ドラム','#f6a961'], ['bass','ベース','#bd8cf5'], ['vocals','ボーカル','#5ed6ba'],
  ['piano','ピアノ','#f4d46d'], ['ac_guitar','アコギ','#70b5ff'], ['e_guitar','エレキギター','#ed83a9'],
  ['wind','管楽器','#e3b3fa'], ['pitched_perc','音程打楽器','#a7d36b'], ['keys','シンセ / 鍵盤','#6ccad9'],
  ['sitar','シタール','#f3bf93'], ['sfx','効果音','#a3a7bd'], ['strings','弦楽器','#ed9290'],
];
const tracks = slots.map(([id,name,color],i) => ({id,name,color,i,x:0,y:0,z:0,db:0,mute:false,solo:false,buffer:null}));
const byId = Object.fromEntries(tracks.map(t => [t.id,t]));
const youtubeSamples = [
  ['Simplicity — Scott Buckley (フォーク、ギター、ピアノ、フィドル)','qPL5gh8OxCw'],
  ['Firefly — Scott Buckley (ポップ、ピアノ、シンセ、ドラム)','PiPyx9sBCi8'],
  ['Golden Hour — Scott Buckley (インストゥルメンタル)','CdYjmA2gc-w'],
  ['Unraveling — Scott Buckley (ネオクラシカル)','Fc4L4tZkF30'],
  ['In Dreams — Scott Buckley (管弦楽、シンセ)','grL0IeXLJlY'],
  ['Into The Unknown — Scott Buckley (管弦楽、打楽器)','6ypSAilccyQ'],
  ['Solace — Scott Buckley (ピアノ、マリンバ、弦楽器)','nTtln5hekqw'],
  ['Childhood — Scott Buckley (ピアノ、弦楽器)','0JhMDxp3LFA'],
  ['Code Monkey — Jonathan Coulton (ボーカル、ロック)','AEBld6I_AKs'],
  ['Skullcrusher Mountain — Jonathan Coulton (ボーカル、ギター)','mXLlnreBwOQ'],
  ['Re: Your Brains — Jonathan Coulton (ボーカル、ロック)','8tmzjaN2DWc'],
];
let examples = [], audio, initializing, worker, localAvailable = false, localServer = false, busy = false, operation = 0, aborter, activeJob, duration = 0;
let playing = false, offset = 0, startAt = 0, sources = [], selected = null, drag = null;
const DEG = Math.PI / 180;
const limit = (v,min,max) => Math.max(min,Math.min(max,v));
const setStatus = (message,done = null) => {
  $('status').textContent = message;
  $('progress').hidden = done === null;
  if (done === undefined || done < 0) $('progress').removeAttribute('value');
  else if (done !== null) $('progress').value = done;
};
const label = id => byId[id]?.name || id;
const dbGain = d => 10 ** (d / 20);

function layout(kind) {
  const shown = tracks.filter(t => t.buffer);
  const list = shown.length ? shown : tracks;
  const rotate = kind==='random' ? Math.random()*2*Math.PI : 0;
  list.forEach((t,index) => {
    if (kind === 'stage') {
      const p = {drums:[3,0],bass:[2,1.5],vocals:[1.6,0],piano:[2.5,-2],ac_guitar:[1.8,1.7],e_guitar:[1.8,-1.7],wind:[3,2],pitched_perc:[3,-2],keys:[2.5,-1],sitar:[2.1,2.5],sfx:[-2,0],strings:[2.8,1]};
      [t.x,t.y] = p[t.id]; t.z = 0;
    } else {
      const angle = rotate + (index + (kind === 'random' ? Math.random() * 0.8 : 0)) * 2 * Math.PI / list.length;
      const r = kind === 'random' ? 0.8 + Math.random() * 2.6 : 2.7;
      t.x = Math.cos(angle) * r; t.y = Math.sin(angle) * r;
      t.z = kind === 'random' ? Math.random() * 1.8 - 0.9 : 0;
    }
  });
  draw(); updateMix(); syncTrackControls();
}

function makeTrack(t) {
  const row = document.createElement('div'); row.className = 'track unloaded'; row.dataset.id = t.id;
  row.innerHTML = `<span class="dot" style="background:${t.color}"></span><span class="name">${t.name}</span><button class="mute" aria-label="${t.name} ミュート" aria-pressed="false">M</button><button class="solo" aria-label="${t.name} ソロ" aria-pressed="false">S</button><input class="gain" type="range" min="-40" max="12" value="0" aria-label="${t.name} 音量"><output class="db">0 dB</output><label class="height">高さ <input type="range" min="-1" max="2" step="0.1" value="0" aria-label="${t.name} 高さ"><output>0 m</output><span class="position"></span></label>`;
  t.row = row;
  row.querySelector('.name').addEventListener('click',() => {selected=t;draw();});
  for (const field of ['mute','solo']) row.querySelector(`.${field}`).addEventListener('click',() => {t[field]=!t[field];syncTrackControls();updateMix();draw();});
  row.querySelector('.gain').addEventListener('input',e => {t.db=Number(e.target.value);syncTrackControls();updateMix();});
  row.querySelector('.height input').addEventListener('input',e => {t.z=Number(e.target.value);syncTrackControls();updateMix();draw();});
  $('tracks').append(row);
}
function syncTrackControls() {
  for (const t of tracks) {
    t.row.classList.toggle('unloaded',!t.buffer);
    t.row.querySelectorAll('button,input').forEach(el => el.disabled=!t.buffer);
    for (const field of ['mute','solo']) t.row.querySelector(`.${field}`).setAttribute('aria-pressed',String(t[field]));
    t.row.querySelector('.gain').value=t.db;
    t.row.querySelector('.db').textContent=`${t.db} dB`;
    t.row.querySelector('.height input').value=t.z;
    t.row.querySelector('.height output').textContent=`${t.z.toFixed(1)} m`;
    t.row.querySelector('.position').textContent=`${Math.hypot(t.x,t.y).toFixed(1)} m / ${Math.round(Math.atan2(-t.y,t.x)/DEG)}°`;
  }
}

const svg = $('scene'), ns='http://www.w3.org/2000/svg', cx=250,cy=225, scale=51;
function element(tag, attributes, text) {
  const el=document.createElementNS(ns,tag);
  for (const [k,v] of Object.entries(attributes)) el.setAttribute(k,v);
  if(text !== undefined) el.textContent=text;
  return el;
}
function draw() {
  svg.replaceChildren();
  for (let r=1;r<=4;r++) {
    svg.append(element('circle',{cx,cy,r:r*scale,fill:'none',stroke:'#34414c','stroke-dasharray':r===4?'none':'3 5'}));
    svg.append(element('text',{x:cx+8,y:cy-r*scale+13,fill:'#728595','font-size':10},`${r} m`));
  }
  svg.append(element('path',{d:`M ${cx-204} ${cy} H ${cx+204} M ${cx} ${cy-204} V ${cy+204}`,stroke:'#34414c',fill:'none'}));
  const head=element('g',{transform:`translate(${cx} ${cy}) rotate(${$('yaw').value})`});
  head.append(element('circle',{r:15,fill:'#283b44',stroke:'#6cdcc5','stroke-width':2}));
  head.append(element('path',{d:'M -5 -14 L 0 -25 L 5 -14 Z',fill:'#6cdcc5'}));
  head.append(element('path',{d:'M -17 -5 V 5 M 17 -5 V 5',stroke:'#6cdcc5','stroke-width':4,'stroke-linecap':'round'}));svg.append(head);
  const solo=tracks.some(t=>t.solo&&t.buffer);
  for(const t of tracks.filter(t=>t.buffer)) {
    const g=element('g',{class:'marker',transform:`translate(${cx-t.y*scale} ${cy-t.x*scale})`,tabindex:0,'aria-label':`${t.name} ${Math.hypot(t.x,t.y).toFixed(1)}メートル`,'data-track':t.id,opacity:t.mute||(solo&&!t.solo)?.38:1});
    g.append(element('circle',{r:17,fill:t.color,stroke:t===selected?'white':'#101419','stroke-width':t===selected?3:2}));
    g.append(element('text',{'text-anchor':'middle',y:4,'font-weight':700,'font-size':10,fill:'#10201e'},t.name.slice(0,3)));
    g.append(element('text',{'text-anchor':'middle',y:29,'font-size':10,fill:t.color,stroke:'#101419','stroke-width':3,'paint-order':'stroke'},t.name));svg.append(g);
  }
}
function scenePoint(e) {
  const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;return p.matrixTransform(svg.getScreenCTM().inverse());
}
svg.addEventListener('pointerdown',e=>{
  const marker=e.target.closest('[data-track]');if(!marker)return;
  drag=selected=byId[marker.dataset.track];svg.setPointerCapture(e.pointerId);draw();
});
svg.addEventListener('pointermove',e=>{
  if(!drag)return;const p=scenePoint(e);let x=(cy-p.y)/scale,y=(cx-p.x)/scale;const r=Math.hypot(x,y);
  if(r>3.9){x*=3.9/r;y*=3.9/r;}else if(r<0.25){x=r?x*.25/r:.25;y=r?y*.25/r:0;}
  drag.x=x;drag.y=y;draw();updateMix();syncTrackControls();
});
for(const event of ['pointerup','pointercancel','lostpointercapture'])svg.addEventListener(event,()=>drag=null);
svg.addEventListener('wheel',e=>{const marker=e.target.closest('[data-track]');if(!marker)return;e.preventDefault();const t=byId[marker.dataset.track];t.z=limit(t.z-Math.sign(e.deltaY)*.1,-1,2);syncTrackControls();updateMix();draw();},{passive:false});
svg.addEventListener('keydown',e=>{const marker=e.target.closest('[data-track]');if(!marker)return;const t=byId[marker.dataset.track];const deltas={ArrowUp:[.2,0],ArrowDown:[-.2,0],ArrowLeft:[0,.2],ArrowRight:[0,-.2]};if(!deltas[e.key])return;e.preventDefault();t.x=limit(t.x+deltas[e.key][0],-3.7,3.7);t.y=limit(t.y+deltas[e.key][1],-3.7,3.7);selected=t;draw();svg.querySelector(`[data-track="${t.id}"]`)?.focus();syncTrackControls();updateMix();});

async function ensureAudio() {
  if (audio) {await audio.ctx.resume();return audio;}
  if(initializing)return initializing;
  initializing=(async()=>{
    const ctx=new AudioContext({sampleRate:48000,latencyHint:'interactive'});
    await ctx.resume();
    try {
      const master=ctx.createGain(),wet=ctx.createGain(),dry=ctx.createGain();wet.connect(master);dry.connect(master);
      master.gain.value=dbGain(Number($('volume').value));
      await ctx.audioWorklet.addModule(new URL('808/static/lab/safety-limiter.js',base));
      const limiter=new AudioWorkletNode(ctx,'lab-safety-limiter',{numberOfInputs:1,numberOfOutputs:1,outputChannelCount:[2]});
      const eq=new EqChain(ctx);const saved=getSavedEq();const preset=EQ_PRESETS[saved]||EQ_PRESETS.flat;
      if(preset){eq.setProfile(parseParametricEq(preset.text));eq.enable(preset!==EQ_PRESETS.flat);}
      master.connect(eq.input);eq.output.connect(limiter).connect(ctx.destination);
      await ctx.audioWorklet.addModule(new URL('worklet/multi-binaural-processor.js',base));
      const renderer=new AudioWorkletNode(ctx,'multi-binaural-processor',{numberOfInputs:12,numberOfOutputs:1,outputChannelCount:[2],channelCount:1,channelCountMode:'explicit',channelInterpretation:'speakers',processorOptions:{count:12}});
      renderer.connect(wet);
      const inputs=tracks.map((t,i)=>{const gain=ctx.createGain();gain.connect(renderer,0,i);gain.connect(dry);return gain;});
      const [manifest]=await Promise.all([loadManifest(base)]);
      const item=manifest[0],hrtf=await loadPreparedHrtf(new URL(`hrtf/${item.file}`,base).href,item.file,ctx.sampleRate);
      const {meta,...prepared}=hrtf;renderer.port.postMessage({type:'hrtf',data:applyFrontCue(prepared)});
      audio={ctx,master,wet,dry,renderer,inputs};updateMix();return audio;
    } catch(e){await ctx.close();throw e;}
  })();
  try{return await initializing;}finally{initializing=null;}
}
function updateMix() {
  if(!audio)return;
  const {ctx,master,wet,dry,renderer,inputs}=audio,now=ctx.currentTime;
  const solo=tracks.some(t=>t.solo&&t.buffer);
  tracks.forEach(t=>inputs[t.i].gain.setTargetAtTime(t.buffer&&!t.mute&&(!solo||t.solo)?dbGain(t.db):0,now,.02));
  const spatial=$('spatial').checked;wet.gain.setTargetAtTime(spatial?1:0,now,.03);dry.gain.setTargetAtTime(spatial?0:1,now,.03);
  master.gain.setTargetAtTime(dbGain(Number($('volume').value)),now,.03);
  renderer.port.postMessage({type:'params',head:{yaw:-Number($('yaw').value)*DEG,pitch:0,roll:0},on:{refl:$('room').checked,diffuse:$('room').checked,reverb:$('room').checked},sources:tracks.map(t=>({i:t.i,x:t.x,y:t.y,z:t.z}))});
}
function currentPosition(){return playing?(offset+Math.max(0,audio.ctx.currentTime-startAt)):offset;}
function stopPlayback(reset=false) {
  const p=currentPosition();playing=false;
  for(const source of sources){source.onended=null;try{source.stop();}catch{}source.disconnect();}sources=[];
  offset=reset?0:($('loop').checked&&duration?p%duration:Math.min(p,duration));
  $('play').textContent='▶ 再生';$('stop').disabled=!duration;audio?.renderer.port.postMessage({type:'reset'});syncTime();
}
async function play() {
  if(!duration)return;
  if(playing){stopPlayback();return;}
  await ensureAudio();if(offset>=duration)offset=0;
  const at=audio.ctx.currentTime+.08;startAt=at;playing=true;
  for(const t of tracks.filter(t=>t.buffer)){
    const source=audio.ctx.createBufferSource();source.buffer=t.buffer;source.loop=$('loop').checked;source.loopEnd=duration;
    source.connect(audio.inputs[t.i]);source.start(at,offset);sources.push(source);
  }
  $('play').textContent='Ⅱ 一時停止';$('stop').disabled=false;updateMix();
}
function syncTime() {
  let p=currentPosition();if(duration&&$('loop').checked)p%=duration;
  if(playing&&!$('loop').checked&&p>=duration){stopPlayback(true);return;}
  const fmt=s=>`${Math.floor(s/60)}:${String(Math.floor(s%60)).padStart(2,'0')}`;
  $('time').textContent=`${fmt(p)} / ${fmt(duration)}`;$('seek').value=p||0;
}
setInterval(syncTime,80);
async function decode(data,rate=48000) {return new OfflineAudioContext(2,1,rate).decodeAudioData(data);}
function monoBuffer(buffer,seconds) {
  const len=Math.min(buffer.length,Math.floor(seconds*buffer.sampleRate));
  const result=new AudioBuffer({length:len,numberOfChannels:1,sampleRate:buffer.sampleRate});
  const dst=result.getChannelData(0);for(let ch=0;ch<buffer.numberOfChannels;ch++){const src=buffer.getChannelData(ch);for(let i=0;i<len;i++)dst[i]+=src[i]/buffer.numberOfChannels;}
  return result;
}
function installBuffers(buffers,title) {
  stopPlayback(true);duration=Math.min(...Object.values(buffers).map(b=>b.duration));
  tracks.forEach(t=>{t.buffer=buffers[t.id]?monoBuffer(buffers[t.id],duration):null;t.mute=false;t.solo=false;t.db=0;});
  $('title').textContent=title;$('stemCount').textContent=`${Object.keys(buffers).length} / 12`;
  $('play').disabled=false;$('stop').disabled=false;$('seek').disabled=false;$('seek').max=duration;
  layout('stage');syncTime();
}
function check(response){if(!response.ok)throw new Error(`HTTP ${response.status} (${response.url})`);return response;}
async function fetchAudio(url,signal) {return decode(await check(await fetch(url,{signal})).arrayBuffer());}
async function api(path,options={}) {
  const response=await fetch(new URL(`api/deformer/${path}`,base),options);
  if(!response.headers.get('content-type')?.includes('application/json'))throw new Error('ローカル分離サーバーを起動してください (tools/deformer/server.py)。');
  const data=await response.json();if(!response.ok)throw new Error(data.error||`HTTP ${response.status}`);return data;
}
function setBusy(value){busy=value;$('cancel').hidden=!value;for(const id of ['loadDemo','separateDemo','nextDemo','loadYoutube','loadFile','openYoutube'])$(id).disabled=value;}
async function run(action) {
  if(busy)return;const id=++operation;aborter=new AbortController();setBusy(true);
  try{await action(aborter.signal,id);}
  catch(e){if(id===operation)setStatus(e.name==='AbortError'?'中止しました。':`エラー: ${e.message}`);}
  finally{if(id===operation){setBusy(false);activeJob=null;worker?.terminate();worker=null;}}
}
async function loadDemo(signal,id){
  const e=examples[Number($('examples').value)];if(!e)throw new Error('公式サンプルを選択してください。');
  setStatus('公式の分離済みステムを読み込み中…',-1);
  const ready=ensureAudio();
  const [pairs]=await Promise.all([Promise.all(Object.entries(e.stems).map(async ([key,path])=>[key,await fetchAudio(new URL(path,demoBase),signal)])),ready]);
  if(id!==operation)return;installBuffers(Object.fromEntries(pairs),`公式 #${Number($('examples').value)+1} · ${Object.keys(e.stems).map(label).join(' / ')}`);
  setStatus('ステムを読み込みました。再生して位置を動かせます。');
  await play();
}
async function waitJob(job,signal,id){
  activeJob=job.id;
  for(;;){if(signal.aborted)throw new DOMException('中止','AbortError');const data=await api(`jobs/${job.id}`,{signal});if(id!==operation)throw new DOMException('中止','AbortError');
    setStatus(data.message||data.state,data.progress??-1);
    if(data.state==='error')throw new Error(data.message);if(data.state==='done')return data;
    await new Promise(resolve=>setTimeout(resolve,1000));
  }
}
async function browserSeparate(bytes,signal,id,title,forceDefault=false){
  const modelFile=forceDefault?null:$('model').files[0];
  setStatus('音声を44.1 kHzに変換中…',-1);
  const buffer=await decode(bytes,44100),seconds=Number($('length').value)||buffer.duration;
  const n=Math.min(buffer.length,Math.floor(seconds*44100));
  const left=buffer.getChannelData(0).slice(0,n),right=buffer.getChannelData(Math.min(buffer.numberOfChannels-1,1)).slice(0,n);
  worker=new Worker(new URL('onnx-worker.js',import.meta.url),{type:'module'});
  const model=modelFile?await modelFile.arrayBuffer():null;
  const result=await new Promise((resolve,reject)=>{
    worker.onmessage=({data})=>{if(data.type==='progress')setStatus(data.message,data.progress);else if(data.type==='done')resolve(data);else if(data.type==='error')reject(new Error(data.message));};
    worker.onerror=e=>reject(new Error(e.message));signal.addEventListener('abort',()=>reject(new DOMException('中止','AbortError')),{once:true});
    const transfer=[left.buffer,right.buffer];if(model instanceof ArrayBuffer)transfer.push(model);
    worker.postMessage({model,left,right},transfer);
  });if(id!==operation)return;
  const buffers=Object.fromEntries(result.stems.map((samples,i)=>{const b=new AudioBuffer({numberOfChannels:1,length:samples.length,sampleRate:44100});b.copyToChannel(samples,0);return [slots[i][0],b];}));
  installBuffers(buffers,title);setStatus('ONNX 分離完了。再生できます。');
}
async function separate(kind,signal,id){
  const engine=$('engine').value,length=$('length').value;const file=$('audioFile').files[0];const url=$('url').value.trim();
  if(kind==='file'&&!file)throw new Error('音声ファイルを選択してください。');if(kind==='youtube'&&!url)throw new Error('YouTube URLを入力してください。');
  if(kind==='file'&&engine==='onnx'){await browserSeparate(await file.arrayBuffer(),signal,id,file.name);return;}
  if(kind==='youtube'&&!localServer){
    const video=youtubeVideoURL(url);
    stopPlayback();
    const bytes=await captureTabAudio({seconds:Number(length),signal,onStatus:setStatus,onStopReady:stop=>{
      $('captureStop').hidden=!stop;$('captureStop').onclick=stop;
    }});
    if(id!==operation)return;
    await browserSeparate(bytes,signal,id,`YouTube共有タブ · ${new URL(video).searchParams.get('v')}`);return;
  }
  if(!localServer)throw new Error('音声ファイルの分離方式をブラウザ ONNXにしてください。');
  setStatus('ローカルサーバーへ接続中…',-1);
  const query=new URLSearchParams({length,engine:engine==='onnx'?'download':'local'});
  let job;
  if(kind==='youtube')job=await api(`jobs?${query}`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url}),signal});
  else job=await api(`jobs?${query}`,{method:'POST',headers:{'Content-Type':'application/octet-stream','X-Filename':encodeURIComponent(file.name)},body:file,signal});
  const data=await waitJob(job,signal,id);
  if(engine==='onnx'){await browserSeparate(await check(await fetch(new URL(data.audio,base),{signal})).arrayBuffer(),signal,id,data.title);return;}
  const pairs=await Promise.all(Object.entries(data.stems).map(async ([key,path])=>[key,await fetchAudio(new URL(path,base),signal)]));
  if(id!==operation)return;installBuffers(Object.fromEntries(pairs),data.title);setStatus('DeFormer の分離完了。再生できます。');
}

for(const t of tracks)makeTrack(t);layout('stage');
for(const button of document.querySelectorAll('[data-tab]'))button.addEventListener('click',()=>{for(const b of document.querySelectorAll('[data-tab]')){const same=b===button;b.setAttribute('aria-selected',same);$(b.dataset.tab).hidden=!same;}$('settings').hidden=button.dataset.tab==='demo';});
for(const [name,id] of youtubeSamples)$('youtubeExamples').add(new Option(name,`https://www.youtube.com/watch?v=${id}`));
$('youtubeExamples').addEventListener('change',()=>{$('url').value=$('youtubeExamples').value;});
function engineChanged(){$('modelField').hidden=$('engine').value!=='onnx';}
$('engine').value='onnx';engineChanged();
$('engine').addEventListener('change',engineChanged);
api('health').then(data=>{localServer=true;localAvailable=data.ready;}).catch(()=>{}).finally(()=>{
  $('engine').querySelector('[value=local]').disabled=!localAvailable;
  $('localHint').hidden=localServer;
  $('captureHint').hidden=localServer;
  $('openYoutube').hidden=localServer;
  $('loadYoutube').textContent=localServer?'分離する':'タブ音声を取得・分離';
  if(localAvailable){$('engine').value='local';engineChanged();}
});
$('loadDemo').onclick=()=>run(loadDemo);
$('separateDemo').onclick=()=>run(async(signal,id)=>{
  const index=Number($('examples').value),e=examples[index];
  if(!e)throw new Error('公式サンプルを選択してください。');
  setStatus('公式のミックス音源を取得中…',-1);
  const bytes=await check(await fetch(new URL(e.mixture,demoBase),{signal})).arrayBuffer();
  await browserSeparate(bytes,signal,id,`ブラウザONNX · 公式 #${index+1}`,true);
});$('nextDemo').onclick=()=>{if(examples.length){$('examples').value=(Number($('examples').value)+1)%examples.length;run(loadDemo);}};
$('openYoutube').onclick=()=>{try{window.open(youtubeVideoURL($('url').value),'_blank','noopener');setStatus('YouTubeで再生し、このページに戻って音声を取り込んでください。');}catch{setStatus('YouTube動画のURLを入力してください。');}};
$('loadYoutube').onclick=()=>run((s,i)=>separate('youtube',s,i));$('loadFile').onclick=()=>run((s,i)=>separate('file',s,i));
$('cancel').onclick=()=>{++operation;aborter?.abort();worker?.terminate();worker=null;if(activeJob)api(`jobs/${activeJob}`,{method:'DELETE'}).catch(()=>{});activeJob=null;setBusy(false);setStatus('中止しました。');};
$('play').onclick=()=>play().catch(e=>setStatus(`再生エラー: ${e.message}`));$('stop').onclick=()=>stopPlayback(true);
$('seek').addEventListener('input',()=>{const was=playing,target=Number($('seek').value);stopPlayback();offset=target;if(was)play().catch(e=>setStatus(e.message));else syncTime();});
$('loop').onchange=()=>{const was=playing,p=currentPosition();stopPlayback();offset=duration?Math.min(p%duration,duration):0;if(was)play().catch(e=>setStatus(e.message));};
$('stageLayout').onclick=()=>layout('stage');$('circleLayout').onclick=()=>layout('circle');$('randomLayout').onclick=()=>layout('random');
$('resetMix').onclick=()=>{tracks.forEach(t=>{t.mute=false;t.solo=false;t.db=0;});syncTrackControls();updateMix();draw();};
for(const id of ['volume','yaw','spatial','room'])$(id).addEventListener('input',()=>{$('volumeValue').textContent=`${$('volume').value} dB`;$('yawValue').textContent=`${$('yaw').value}°`;updateMix();draw();});
fetch('examples.json').then(check).then(r=>r.json()).then(data=>{examples=data;$('examples').replaceChildren(...data.map((e,i)=>new Option(`${String(i+1).padStart(2,'0')} · ${label(e.anchor)} / ${Object.keys(e.stems).map(label).join('・')}`,i)));}).catch(e=>setStatus(e.message));
