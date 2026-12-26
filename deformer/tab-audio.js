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

// Chrome の共有ダイアログでタブを選んでもらい、その音だけを取り込む。
// 映像の共有はダイアログを出すために必要なだけで、使わずにすぐ止める。
// 元のタブの音は suppressLocalAudioPlayback で消えるので、分離した音だけが聞こえる。
export async function captureTabAudio(ctx, { onAudio, onEnd }) {
  if (!navigator.mediaDevices?.getDisplayMedia) throw new Error('パソコンの Chrome / Edge で開いてください（タブ音声の共有を使います）。');
  const stream = await navigator.mediaDevices.getDisplayMedia({
    video: { displaySurface: 'browser', width: 320, height: 180, frameRate: 1 },
    audio: { suppressLocalAudioPlayback: true, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 2 },
    preferCurrentTab: false, selfBrowserSurface: 'exclude', surfaceSwitching: 'exclude',
    monitorTypeSurfaces: 'exclude', systemAudio: 'exclude', windowAudio: 'exclude',
  }).catch(e => { throw e.name === 'NotAllowedError' ? new Error('タブの共有がキャンセルされました。') : e; });
  const audio = stream.getAudioTracks();
  if (!audio.length) {
    stream.getTracks().forEach(t => t.stop());
    throw new Error('音声が共有されていません。もう一度開き、「タブの音声も共有する」をオンにしてください。');
  }
  return tapStream(ctx, stream, onAudio, onEnd);
}
/** 共有された音を約 0.1 秒ごとに onAudio(左, 右) へ渡す。戻り値を呼ぶと止まる */
export async function tapStream(ctx, stream, onAudio, onEnd) {
  const source = ctx.createMediaStreamSource(new MediaStream(stream.getAudioTracks()));
  const node = new AudioWorkletNode(ctx, 'tab-capture', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    node.port.postMessage('stop'); node.port.onmessage = null; source.disconnect(); node.disconnect();
    stream.getTracks().forEach(t => t.stop());
    onEnd();
  };
  node.port.onmessage = ({ data }) => onAudio(data[0], data[1]);
  for (const t of stream.getTracks()) t.addEventListener('ended', stop, { once: true });
  source.connect(node).connect(ctx.destination); // 出力は無音。処理を回すためにつなぐ
  return stop;
}
