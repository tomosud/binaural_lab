import { stft, istftMono, SEGMENT, BINS, FRAMES, PLANE, windowStarts } from './spectral.js';
const runtime='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.23.2/dist/';
const progress=(message,amount=-1)=>postMessage({type:'progress',message,progress:amount});
self.onmessage=async({data:{model,left,right}})=>{
  let session;
  try{
    if(!navigator.gpu)throw new Error('WebGPU対応のChrome / Edgeを使用してください。');
    progress('ONNX Runtime Web を読み込み中…');
    const ort=await import(`${runtime}ort.webgpu.min.mjs`);
    ort.env.wasm.wasmPaths=runtime;ort.env.wasm.numThreads=1;
    progress('DeFormer ONNXをロード中…（約180 MB）');
    session=await ort.InferenceSession.create(model instanceof ArrayBuffer?new Uint8Array(model):model,{executionProviders:['webgpu','wasm'],graphOptimizationLevel:'all'});
    const length=left.length,starts=windowStarts(length),outputs=Array.from({length:12},()=>new Float32Array(length)),norm=new Float32Array(length);
    const weight=Float32Array.from({length:SEGMENT},(_,i)=>Math.max(.01,.5-.5*Math.cos(2*Math.PI*i/SEGMENT)));
    for(let i=0;i<starts.length;i++){
      const start=starts[i];progress(`DeFormer分離中 ${i+1} / ${starts.length} ウィンドウ`,i/starts.length);
      const input=new ort.Tensor('float32',stft(left,right,start),[1,4,BINS,FRAMES]);
      const result=await session.run({spectrogram:input});const tensor=result.stems;
      const spec=await tensor.getData();if(spec.length!==12*4*PLANE)throw new Error('ONNXモデルの出力形状が異なります。');
      const count=Math.min(SEGMENT,length-start);
      for(let k=0;k<12;k++){const wave=istftMono(spec,k);for(let j=0;j<count;j++)outputs[k][start+j]+=wave[j]*weight[j];}
      for(let j=0;j<count;j++)norm[start+j]+=weight[j];
      tensor.dispose();input.dispose();
    }
    for(const wave of outputs)for(let i=0;i<length;i++)wave[i]/=norm[i]||1;
    postMessage({type:'done',stems:outputs},outputs.map(x=>x.buffer));
  }catch(error){postMessage({type:'error',message:String(error.message||error)});}finally{if(session)await session.release();}
};
