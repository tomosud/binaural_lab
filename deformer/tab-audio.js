export function youtubeVideoURL(value) {
  const url=new URL(value.trim());
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('YouTube動画のURLを入力してください。');
  const path=url.pathname.split('/').filter(Boolean);
  let id;
  if(url.hostname==='youtu.be')id=path[0];
  else if(['youtube.com','www.youtube.com','m.youtube.com','music.youtube.com'].includes(url.hostname)){
    if(url.pathname==='/watch')id=url.searchParams.get('v');
    else if(['shorts','live','embed'].includes(path[0]))id=path[1];
  }
  if(!/^[A-Za-z0-9_-]{11}$/.test(id||''))throw new Error('YouTube動画のURLを入力してください。');
  const result=new URL('https://www.youtube.com/watch');
  result.searchParams.set('v',id);
  const timestamp=url.searchParams.get('t');
  if(timestamp && /^\d+[hms]?([0-9]+[ms])?([0-9]+s)?$/.test(timestamp))result.searchParams.set('t',timestamp);
  return result.href;
}

// Chrome asks the user which tab to share. Video is required for the browser's
// capture picker, but only the selected tab's audio tracks are ever recorded.
export async function captureTabAudio({seconds,signal,onStatus,onStopReady}) {
  if(!navigator.mediaDevices?.getDisplayMedia||typeof MediaRecorder==='undefined')throw new Error('Chrome / Edge のタブ音声共有を使用してください。');
  onStatus('YouTubeタブを選び、「タブの音声を共有」をチェックしてください。',-1);
  const stream=await navigator.mediaDevices.getDisplayMedia({
    video:{displaySurface:'browser'},audio:{suppressLocalAudioPlayback:false},
    preferCurrentTab:false,selfBrowserSurface:'exclude',surfaceSwitching:'exclude',
    monitorTypeSurfaces:'exclude',systemAudio:'exclude',windowAudio:'exclude',
  });
  const cleanup=()=>stream.getTracks().forEach(track=>track.stop());
  try {
    if(signal.aborted)throw new DOMException('中止','AbortError');
    const surface=stream.getVideoTracks()[0]?.getSettings().displaySurface;
    if(surface&&surface!=='browser')throw new Error('画面全体やウィンドウではなく、YouTubeのタブを選択してください。');
    const audio=stream.getAudioTracks();
    if(!audio.length)throw new Error('音声共有が有効ではありません。YouTubeタブを選び、音声共有をチェックしてください。');
    const audioStream=new MediaStream(audio);
    const mime='audio/webm;codecs=opus';
    const recorder=new MediaRecorder(audioStream,MediaRecorder.isTypeSupported(mime)?{mimeType:mime}:undefined);
    const chunks=[];
    return await new Promise((resolve,reject)=>{
      let timer,update;
      const started=performance.now();
      const stop=()=>{if(recorder.state!=='inactive')recorder.stop();};
      const abort=()=>{stop();finish(new DOMException('中止','AbortError'));};
      const ended=()=>stop();
      let settled=false;
      function finish(error){
        if(settled)return;
        settled=true;
        clearTimeout(timer);clearInterval(update);
        signal.removeEventListener('abort',abort);
        for(const track of stream.getTracks())track.removeEventListener('ended',ended);
        onStopReady(null);
        if(error)reject(error);
        else if(!chunks.length||!chunks.some(chunk=>chunk.size))reject(new Error('タブの音声を取得できませんでした。'));
        else new Blob(chunks,{type:recorder.mimeType}).arrayBuffer().then(resolve,reject);
      }
      recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      recorder.onerror=event=>finish(event.error||new Error('音声の取り込みに失敗しました。'));
      recorder.onstop=()=>finish();
      signal.addEventListener('abort',abort,{once:true});
      for(const track of stream.getTracks())track.addEventListener('ended',ended,{once:true});
      recorder.start(250);
      onStopReady(stop);
      function report(){
        const elapsed=(performance.now()-started)/1000;
        onStatus(`タブ音声を取り込み中 ${elapsed.toFixed(1)}${seconds?` / ${seconds}`:''} 秒`,seconds?Math.min(elapsed/seconds,1):-1);
      }
      report();update=setInterval(report,250);
      if(seconds)timer=setTimeout(stop,seconds*1000);
    });
  }finally{cleanup();}
}
