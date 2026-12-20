// Browser counterpart of tools/deformer/tiled.py. Only independent frequency,
// time and decoder rows are tiled; all twelve slots participate in attention.
export async function createTiledSeparator(ort, status) {
  const manifestURL = new URL('onnx-assets/manifest.json', import.meta.url);
  const manifestResponse = await fetch(manifestURL,{cache:'no-cache'});
  if (!manifestResponse.ok) throw new Error('ブラウザ用のDeFormerモデルが見つかりません。');
  const m = await manifestResponse.json();
  if (m.version !== 1 || m.slots.length !== 12 || m.frames !== 174 || m.bins !== 2049) {
    throw new Error('対応していないDeFormerモデルです。');
  }
  const { slots, frames: T, freq: F, width: W, channels: C, expandTile: E, fusionTile: G, levels } = m;
  const K = slots.length;
  const plane = T * W;
  const row = K * plane;
  const sessions = new Map();
  const options = { executionProviders:['webgpu','wasm'], graphOptimizationLevel:'all' };

  async function session(name) {
    if (sessions.has(name)) return sessions.get(name);
    const info = m.files[name];
    if (!info) throw new Error(`モデルパーツがありません: ${name}`);
    status(`ONNXを読み込み中: ${name}`, null);
    const assetURL=new URL(info.file,manifestURL);
    assetURL.searchParams.set('sha',info.sha256);
    const response = await fetch(assetURL,{cache:'force-cache'});
    if (!response.ok) throw new Error(`モデルの取得に失敗しました (${response.status}): ${name}`);
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length !== info.bytes) throw new Error(`モデルサイズが一致しません: ${name}`);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== info.sha256) throw new Error(`モデルの整合性を確認できません: ${name}`);
    const result = await ort.InferenceSession.create(bytes, options);
    sessions.set(name, result);
    return result;
  }

  async function release(name) {
    const value = sessions.get(name);
    if (value) { sessions.delete(name); await value.release(); }
  }

  async function run(name, feeds) {
    const model = await session(name);
    const tensors = {};
    let outputs = {};
    try {
      for (const [key, value] of Object.entries(feeds)) {
        const [data, shape, type='float32'] = value;
        tensors[key] = new ort.Tensor(type,data,shape);
      }
      outputs = await model.run(tensors);
      const result = {};
      for (const [key, tensor] of Object.entries(outputs)) result[key] = await tensor.getData();
      return result;
    } finally {
      for (const tensor of Object.values(outputs)) tensor.dispose();
      for (const tensor of Object.values(tensors)) tensor.dispose();
    }
  }

  async function separate(spec, onStem, onProgress) {
    const total = 2 + m.blocks * 2 + K;
    const report = (message, stage, fraction=0) => onProgress(message, (stage+fraction)/total);
    report('楽曲をエンコード中',0);
    const encoded = await run('encoder',{spectrogram:[spec,[1,4,m.bins,T]]});
    await release('encoder');
    const latent = encoded.latent;
    delete encoded.latent;
    const skips = levels.map((_,i)=>encoded[`skip${i}`]);
    for(const key of Object.keys(encoded))delete encoded[key];
    const h = new Float32Array(F * row);
    const expandedInput = new Float32Array(E*T*C);
    for (let first=0; first<F; first+=E) {
      const count=Math.min(E,F-first);
      expandedInput.fill(0);
      expandedInput.set(latent.subarray(first*T*C,(first+count)*T*C));
      const {output}=await run('expand',{rows:[expandedInput,[E,T,C]]});
      h.set(output.subarray(0,count*row),first*row);
      if(first%32===0)report('12ステムの潜在表現を準備中',1,(first+count)/F);
    }
    await release('expand');

    const frequencyInput=new Float32Array(K*F*W);
    for (let block=0; block<m.blocks; block++) {
      const timeName=`time${block}`, freqName=`frequency${block}`, stage=2+block*2;
      for(let f=0;f<F;f++) {
        const start=f*row;
        const {output}=await run(timeName,{rows:[h.subarray(start,start+row),[1,K*T,W]]});
        h.set(output,start);
        if(f%8===0)report(`De-Mix ${block+1}/${m.blocks} · 時間方向 ${f+1}/${F}`,stage,(f+1)/F);
      }
      await release(timeName);
      for(let t=0;t<T;t++) {
        for(let k=0;k<K;k++)for(let f=0;f<F;f++) {
          const from=(f*K+k)*plane+t*W, to=(k*F+f)*W;
          frequencyInput.set(h.subarray(from,from+W),to);
        }
        const {output}=await run(freqName,{rows:[frequencyInput,[1,K*F,W]]});
        for(let k=0;k<K;k++)for(let f=0;f<F;f++) {
          const from=(k*F+f)*W, to=(f*K+k)*plane+t*W;
          h.set(output.subarray(from,from+W),to);
        }
        if(t%8===0)report(`De-Mix ${block+1}/${m.blocks} · 周波数方向 ${t+1}/${T}`,stage+1,(t+1)/T);
      }
      await release(freqName);
    }

    const contractInput = new Float32Array(E*T*W);
    for(let k=0;k<K;k++) {
      const stage=2+m.blocks*2+k;
      report(`${slots[k]} を復元中 (${k+1}/${K})`,stage);
      let x=new Float32Array(C*F*T);
      const slot=new BigInt64Array([BigInt(k)]);
      for(let first=0;first<F;first+=E) {
        const count=Math.min(E,F-first);
        contractInput.fill(0);
        for(let i=0;i<count;i++) {
          const from=((first+i)*K+k)*plane;
          contractInput.set(h.subarray(from,from+plane),i*plane);
        }
        const {output}=await run('contract',{rows:[contractInput,[E,T,W]],slot:[slot,[1],'int64']});
        for(let i=0;i<count;i++)for(let t=0;t<T;t++)for(let c=0;c<C;c++) {
          x[(c*F+first+i)*T+t]=output[(i*T+t)*C+c];
        }
      }
      for(let i=0;i<levels.length;i++) {
        const levelIndex=levels.length-1-i;
        const {channels: dim,freq:Flevel}=levels[levelIndex];
        const skip=skips[levelIndex];
        const fused=new Float32Array(dim*Flevel*T);
        const inputTile=new Float32Array(dim*G*T),skipTile=new Float32Array(dim*G*T);
        for(let first=0;first<Flevel;first+=G) {
          const count=Math.min(G,Flevel-first);
          inputTile.fill(0);skipTile.fill(0);
          for(let c=0;c<dim;c++) {
            const from=(c*Flevel+first)*T, to=c*G*T;
            inputTile.set(x.subarray(from,from+count*T),to);
            skipTile.set(skip.subarray(from,from+count*T),to);
          }
          const {output}=await run(`fusion${i}`,{x:[inputTile,[1,dim,G,T]],skip:[skipTile,[1,dim,G,T]]});
          for(let c=0;c<dim;c++)fused.set(output.subarray(c*G*T,c*G*T+count*T),(c*Flevel+first)*T);
          if(first%64===0)report(`${slots[k]} · デコーダー ${i+1}/${levels.length}`,stage,(i+(first+count)/Flevel)/levels.length);
        }
        const last=i===levels.length-1;
        const name=last?`readout${k}`:`up${i}`;
        const {output}=await run(name,{x:[fused,[1,dim,Flevel,T]]});
        x=output;
        if(last)await release(name);
      }
      await onStem(k,x);
      report(`${slots[k]} の復元完了`,stage,1);
    }
    // Releasing sessions each window also frees the runtime's GPU allocations.
    for(const name of [...sessions.keys()])await release(name);
  }

  return { separate, async release(){for(const name of [...sessions.keys()])await release(name);} };
}
