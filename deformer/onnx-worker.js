import { stft, istftMono, SEGMENT, BINS, FRAMES, PLANE, windowStarts } from './spectral.js';
import { createTiledSeparator } from './tiled-onnx.js';
const runtime='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
const progress=(message,amount=-1)=>postMessage({type:'progress',message,progress:amount});
self.onmessage=async({data:{model,left,right}})=>{
  let session, tiled;
  try{
    if(!navigator.gpu)throw new Error('WebGPU対応のChrome / Edgeを使用してください。');
    progress('ONNX Runtime Web を読み込み中…');
    const ort=await import(`${runtime}ort.webgpu.min.mjs`);
    ort.env.wasm.wasmPaths=runtime;ort.env.wasm.numThreads=1;
    if(model){
      progress('指定されたONNXモデルを読み込み中…');
      session=await ort.InferenceSession.create(new Uint8Array(model),{executionProviders:['webgpu','wasm'],graphOptimizationLevel:'all'});
    }else{
      progress('GitHub Pagesの分割ONNXモデルを準備中…');
      tiled=await createTiledSeparator(ort,message=>progress(message));
    }
    const length=left.length,starts=windowStarts(length),outputs=Array.from({length:12},()=>new Float32Array(length)),norm=new Float32Array(length);
    const weight=Float32Array.from({length:SEGMENT},(_,i)=>Math.max(.01,.5-.5*Math.cos(2*Math.PI*i/SEGMENT)));
    for(let i=0;i<starts.length;i++){
      const start=starts[i],count=Math.min(SEGMENT,length-start);
      progress(`DeFormer分離中 ${i+1} / ${starts.length} ウィンドウ`,i/starts.length);
      const input=stft(left,right,start);
      function accumulate(k,spec,slotIndex){
        const wave=istftMono(spec,slotIndex);
        for(let j=0;j<count;j++)outputs[k][start+j]+=wave[j]*weight[j];
      }
      if(tiled){
        await tiled.separate(input,(k,spec)=>{
          if(spec.length!==4*PLANE)throw new Error('デコーダーの出力形状が異なります。');
          accumulate(k,spec,0);
        },(message,p)=>progress(`${i+1}/${starts.length} · ${message}`,(i+p)/starts.length));
      }else{
        const tensorIn=new ort.Tensor('float32',input,[1,4,BINS,FRAMES]);
        const result=await session.run({spectrogram:tensorIn});const tensor=result.stems;
        const spec=await tensor.getData();if(spec.length!==12*4*PLANE)throw new Error('ONNXモデルの出力形状が異なります。');
        for(let k=0;k<12;k++)accumulate(k,spec,k);
        tensor.dispose();tensorIn.dispose();
      }
      for(let j=0;j<count;j++)norm[start+j]+=weight[j];
    }
    for(const wave of outputs)for(let i=0;i<length;i++)wave[i]/=norm[i]||1;
    postMessage({type:'done',stems:outputs},outputs.map(x=>x.buffer));
  }catch(error){postMessage({type:'error',message:String(error.message||error)});}finally{
    if(session)await session.release();if(tiled)await tiled.release();
  }
};
