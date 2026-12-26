// DeFormer-S を WebGPU だけで動かす推論エンジン。
// 途中のデータを CPU に戻さず、4 秒の窓を 1 つ、最初から最後まで GPU の中で計算する。
// 配列の並びはすべて [周波数][楽器][時間][チャンネル]（チャンネルが最も内側）。
const HEAD = 64;            // 注意ヘッド 1 つの次元
const KT = 32;              // 注意の計算で一度に扱う key の数
const FRAME_BUDGET_MS = 24; // 1 回の submit の目安。画面の描画をふさがない長さにする
const IN_FLIGHT = 3;
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));

/* ---------------- シェーダー ---------------- */
const head = half => half
  ? 'enable f16;\nalias R=f16; alias V=vec4<f16>;\nfn up(v:V)->vec4<f32>{return vec4<f32>(v);} fn dn(v:vec4<f32>)->V{return V(v);}\n'
  : 'alias R=f32; alias V=vec4<f32>;\nfn up(v:V)->vec4<f32>{return v;} fn dn(v:vec4<f32>)->V{return v;}\n';
const GELU = `fn gelu(x:vec4<f32>)->vec4<f32>{
  let z=abs(x)*0.70710678; let t=1.0/(1.0+0.3275911*z);
  let e=1.0-((((1.061405429*t-1.453152027)*t+1.421413741)*t-0.284496736)*t+0.254829592)*t*exp(-min(z*z,vec4<f32>(80.0)));
  return 0.5*x*(1.0+sign(x)*e);}\n`;
// 位置の対応: 行 row=(r,s) と時間 t から、入力・出力のトークン番号を求める
const PARAMS = `struct P{nR:u32,nS:u32,nT:u32,CI:u32, iO:u32,iR:u32,iS:u32,iT:u32, oO:u32,oR:u32,oS:u32,oT:u32,
  CO:u32,cB:u32,kf:u32,kt:u32, sf:u32,pf:i32,pt:i32,dil:u32, nFi:i32,nTi:i32,x0:u32,x1:u32};
@group(0) @binding(0) var<uniform> p:P;\n`;

// 行列積と畳み込みの共通カーネル。1 ワークグループが「位置 64 x 出力 64」のタイルを受け持つ。
// 入力と重みをワークグループメモリに読み込み、64 個の呼び出しが 8x8 ずつ分担して使い回す。
// kind: one=1x1, conv=畳み込み, tconv=転置畳み込み / post: gelu, film / add: 出力へ足し込む / silu: 入力に SiLU
// one の位置は [楽器 s][時間 t] を通しで数える。kb は一度に読み込む入力 (vec4) の数
function matmulShader(half, { kind = 'one', post = '', add = false, silu = false, small = false, kb = 16 }) {
  // small は出力が 4 チャンネルだけの最終段用（分担せず 1 呼び出しが 8 位置）
  const CT = small ? 1 : 16, b2 = small ? [0] : [0, 1], n = small ? 8 : 64;
  const P8 = range(8, i => i), S = half ? 'V' : 'vec4<f32>';
  const load = silu ? 'let v=up(x[a+k0+i%KB]);xs[i]=dn(v/(1.0+exp(-v)));' : 'xs[i]=x[a+k0+i%KB];';
  const block = (index, guard) => `
    for(var k0=0u;k0<p.CI;k0+=KB){
      for(var i=l;i<64u*KB;i+=${n}u){let q=t0+i/KB;${index}${guard ? `if(!(${guard})){xs[i]=V(0);continue;}` : ''}${load}}
      for(var i=l;i<KB*${4 * CT}u;i+=${n}u){ws[i]=w[wb+(j*p.CI+k0)*${4 * CT}u+i];}
      workgroupBarrier();
      ${P8.map(i => b2.map(b => `var s${i}${b}=${S}(0);`).join('')).join('')}
      for(var k=0u;k<KB;k++){
        ${range(4, i => b2.map(b => `let w${i}${b}=ws[(k*4u+${i}u)*${CT}u+c+${b}u];`).join('')).join('')}
        ${P8.map(i => `let x${i}=xs[(m+${i}u)*KB+k];` + b2.map(b => `s${i}${b}+=x${i}.x*w0${b}+x${i}.y*w1${b}+x${i}.z*w2${b}+x${i}.w*w3${b};`).join('')).join('\n        ')}
      }
      ${P8.map(i => b2.map(b => `f${i}${b}+=up(s${i}${b});`).join('')).join('')}
      workgroupBarrier();
    }`;
  const body = {
    one: `let j=0u;${block('let a=(p.iO+r*p.iR+(q/p.nT)*p.iS+(q%p.nT)*p.iT)*p.CI;', 'q<L')}`,
    conv: `for(var jf=0u;jf<p.kf;jf++){let f=i32(r*p.sf+jf)-p.pf;if(f<0||f>=p.nFi){continue;}
      for(var jt=0u;jt<p.kt;jt++){let j=jf*p.kt+jt;let dt=i32(jt*p.dil)-p.pt;
      ${block('let tt=i32(q)+dt;let a=(p.iO+u32(f)*p.iR+u32(max(tt,0)))*p.CI;', 'tt>=0&&tt<p.nTi')}}}`,
    tconv: `let ff=r+u32(p.pf);for(var j=ff%p.sf;j<p.kf;j+=p.sf){if(ff<j){break;}let f=(ff-j)/p.sf;if(i32(f)>=p.nFi){continue;}
      ${block('let a=(p.iO+f*p.iR+q)*p.CI;', 'q<p.nT')}}`,
  }[kind];
  const out = (i, b) => {
    let e = `f${i}${b}*sc${b}+bi${b}`;
    if (post === 'gelu') e = `gelu(${e})`;
    return `y[o+${b}u]=dn(${add ? 'up(y[o+' + b + 'u])+' : ''}${e});`;
  };
  return head(half) + PARAMS + GELU + `
@group(0) @binding(1) var<storage,read> x:array<V>;
@group(0) @binding(2) var<storage,read> w:array<V>;
@group(0) @binding(3) var<storage,read> bias:array<V>;
@group(0) @binding(4) var<storage,read_write> y:array<V>;
const KB=${kb}u;
var<workgroup> xs:array<V,${64 * kb}>;var<workgroup> ws:array<V,${4 * CT * kb}>;
@compute @workgroup_size(${n}) fn main(@builtin(workgroup_id) g:vec3<u32>,@builtin(local_invocation_index) l:u32){
  let t0=g.x*64u;let r=g.z;let L=p.nS*p.nT;let m=${small ? 'l' : '(l/8u)'}*8u;let c=${small ? '0u' : '(l%8u)*2u'};
  let wb=g.y*p.kf*p.kt*p.CI*${4 * CT}u;let cc=g.y*${CT}u+c;
  ${P8.map(i => b2.map(b => `var f${i}${b}=vec4<f32>(0.0);`).join('')).join('')}
  ${body}
  ${b2.map(b => `let bi${b}=up(bias[cc+${b}u]);let sc${b}=${post === 'film' ? `up(bias[p.CO+cc+${b}u])` : '1.0'};`).join('')}
  ${P8.map(i => `{let q=t0+m+${i}u;if(q<L){let o=(p.oO+r*p.oR+(q/p.nT)*p.oS+(q%p.nT)*p.oT)*p.CO+cc;${b2.map(b => out(i, b)).join('')}}}`).join('\n  ')}
}`;
}
// LayerNorm。1 呼び出しが 1 トークン
const layerNorm = half => head(half) + PARAMS + `
@group(0) @binding(1) var<storage,read> x:array<V>;
@group(0) @binding(2) var<storage,read> w:array<V>;
@group(0) @binding(3) var<storage,read_write> y:array<V>;
@compute @workgroup_size(32) fn main(@builtin(global_invocation_id) g:vec3<u32>){
  let t=g.x;if(t>=p.nT){return;}let r=g.z/p.nS;let s=g.z%p.nS;
  let a=(p.iO+r*p.iR+s*p.iS+t*p.iT)*p.CI;let o=(p.oO+r*p.oR+s*p.oS+t*p.oT)*p.CI;
  var m=0.0;var q=0.0;
  for(var i=0u;i<p.CI;i++){let v=up(x[a+i]);m+=dot(v,vec4<f32>(1.0));q+=dot(v,v);}
  let n=f32(p.CI*4u);m/=n;let k=inverseSqrt(max(q/n-m*m,0.0)+1e-5);
  for(var i=0u;i<p.CI;i++){y[o+i]=dn((up(x[a+i])-m)*k*up(w[i])+up(w[p.CI+i]));}
}`;
// GroupNorm(1)。周波数 1 行（時間 x チャンネル）を 1 ワークグループで正規化
const groupNorm = half => head(half) + PARAMS + `
@group(0) @binding(1) var<storage,read> x:array<V>;
@group(0) @binding(2) var<storage,read> w:array<V>;
@group(0) @binding(3) var<storage,read_write> y:array<V>;
var<workgroup> part:array<vec2<f32>,64>;var<workgroup> st:vec2<f32>;
@compute @workgroup_size(64) fn main(@builtin(workgroup_id) g:vec3<u32>,@builtin(local_invocation_index) l:u32){
  let n=p.nT*p.CI;let a=(p.iO+g.x*p.iR)*p.CI;let o=(p.oO+g.x*p.oR)*p.CI;var acc=vec2<f32>(0.0);
  for(var i=l;i<n;i+=64u){let v=up(x[a+i]);acc+=vec2<f32>(dot(v,vec4<f32>(1.0)),dot(v,v));}
  part[l]=acc;workgroupBarrier();
  if(l==0u){var t=vec2<f32>(0.0);for(var i=0u;i<64u;i++){t+=part[i];}
    let m=t.x/f32(n*4u);st=vec2<f32>(m,inverseSqrt(max(t.y/f32(n*4u)-m*m,0.0)+1e-5));}
  let q=workgroupUniformLoad(&st);
  for(var i=l;i<n;i+=64u){let c=i%p.CI;y[o+i]=dn((up(x[a+i])-q.x)*q.y*up(w[c])+up(w[p.CI+c]));}
}`;
// GLU と、チャンネルごとの時間方向 3 点畳み込み
const gluDepthwise = half => head(half) + PARAMS + `
@group(0) @binding(1) var<storage,read> x:array<V>;
@group(0) @binding(2) var<storage,read> w:array<V>;
@group(0) @binding(3) var<storage,read_write> y:array<V>;
@compute @workgroup_size(16,4,1) fn main(@builtin(global_invocation_id) g:vec3<u32>){
  if(g.x>=p.nT||g.y>=p.CO){return;}var v=up(w[3u*p.CO+g.y]);
  for(var j=0u;j<3u;j++){let t=i32(g.x+j)-1;if(t<0||t>=i32(p.nT)){continue;}
    let a=(g.z*p.nT+u32(t))*p.CO*2u+g.y;v+=up(w[j*p.CO+g.y])*up(x[a])/(1.0+exp(-up(x[a+p.CO])));}
  y[(g.z*p.nT+g.x)*p.CO+g.y]=dn(v);
}`;
const copyShader = half => head(half) + PARAMS + GELU + `
@group(0) @binding(1) var<storage,read> x:array<V>;
@group(0) @binding(2) var<storage,read_write> y:array<V>;
@compute @workgroup_size(16,4,1) fn main(@builtin(global_invocation_id) g:vec3<u32>){
  if(g.x>=p.nT||g.y>=p.CI){return;}let v=up(x[(p.iO+g.z*p.iR+g.x)*p.CI+g.y]);
  y[(p.oO+g.z*p.oR+g.x)*p.CI+g.y]=dn(select(v,gelu(v),p.x0==1u));
}`;
// q と k の RMSNorm と回転位置埋め込み（書き戻し）。q には 1/sqrt(64) も掛けておく
const rope = half => head(half) + PARAMS + `
@group(0) @binding(1) var<storage,read_write> x:array<V>;
@group(0) @binding(2) var<storage,read> w:array<V>;
@group(0) @binding(3) var<storage,read> cs:array<vec4<f32>>;
@compute @workgroup_size(16,4,1) fn main(@builtin(global_invocation_id) g:vec3<u32>){
  let l=g.x;let h=g.y;if(l>=p.nT||h>=p.cB){return;}
  for(var k=0u;k<2u;k++){
    let a=(g.z*p.nT+l)*p.CI+(k*p.cB+h)*16u;var q=0.0;
    for(var i=0u;i<16u;i++){let v=up(x[a+i]);q+=dot(v,v);}
    let n=inverseSqrt(q/64.0+1e-6)*select(1.0,0.125,k==0u);
    for(var i=0u;i<16u;i++){let v=up(x[a+i])*n*up(w[k*16u+i]);let c=cs[l*16u+i];
      x[a+i]=dn(v*c.xxzz+vec4<f32>(-v.y,v.x,-v.w,v.z)*c.yyww);}
  }
}`;
// 自己注意。注意の重みを全部は書き出さず、key 32 個ずつ「重み→足し込み」を繰り返す。
// q と k は正規化済みで内積が 45 を超えないため、最大値を引かなくても exp はあふれない。
// QT は 1 ワークグループが受け持つ query の数。stage=true なら q と k を共有メモリに置く
function attentionShader(half, QT, stage) {
  const P8 = range(8, i => i), P4 = range(4, i => i), S = half ? 'V' : 'vec4<f32>', M = half ? 'mat4x4<f16>' : 'mat4x4<f32>';
  const q = i => stage ? `qs[(ql+${i}u)*16u+d]` : `x[(row+min(qb+${i}u,L-1u))*p.CI+g.y*16u+d]`;
  const k = i => stage ? `ks[(lane*4u+${i}u)*16u+d]` : `x[(row+min(k0+lane*4u+${i}u,L-1u))*p.CI+kh+d]`;
  return head(half) + PARAMS + `
@group(0) @binding(1) var<storage,read> x:array<V>;
@group(0) @binding(2) var<storage,read_write> y:array<V>;
var<workgroup> W:array<vec4<f32>,${QT * KT / 4}>;
${stage ? `var<workgroup> qs:array<V,${QT * 16}>;var<workgroup> ks:array<V,${KT * 16}>;` : ''}
@compute @workgroup_size(${QT}) fn main(@builtin(workgroup_id) g:vec3<u32>,@builtin(local_invocation_index) li:u32){
  let L=p.nT;let H=p.cB;let row=g.z*L;let ql=(li>>3u)*8u;let qb=g.x*${QT}u+ql;let lane=li&7u;
  ${P8.map(i => `var n${i}=0.0;var u${i}=vec4<f32>(0.0);var z${i}=vec4<f32>(0.0);`).join('')}
  let kh=(H+g.y)*16u;let vh=(2u*H+g.y)*16u+lane*2u;
  ${stage ? `for(var i=li;i<${QT * 16}u;i+=${QT}u){qs[i]=x[(row+min(g.x*${QT}u+i/16u,L-1u))*p.CI+g.y*16u+i%16u];}` : ''}
  for(var k0=0u;k0<L;k0+=${KT}u){
    ${stage ? `for(var i=li;i<${KT * 16}u;i+=${QT}u){ks[i]=x[(row+min(k0+i/16u,L-1u))*p.CI+kh+i%16u];}workgroupBarrier();` : ''}
    ${P8.map(i => `var a${i}=${S}(0);`).join('')}
    for(var d=0u;d<16u;d++){
      let ka=transpose(${M}(${P4.map(k)}));
      ${P8.map(i => `{let q=${q(i)};a${i}+=q.x*ka[0]+q.y*ka[1]+q.z*ka[2]+q.w*ka[3];}`).join('\n      ')}
    }
    let kb=k0+lane*4u;let mask=select(vec4<f32>(0.0),vec4<f32>(1.0),vec4<u32>(kb,kb+1u,kb+2u,kb+3u)<vec4<u32>(L));
    ${P8.map(i => `W[(ql+${i}u)*${KT / 4}u+lane]=exp(up(a${i}))*mask;`).join('')}
    workgroupBarrier();
    for(var j=0u;j<${KT / 4}u;j++){
      let kk=k0+j*4u;if(kk>=L){break;}
      ${P4.map(i => `let v${i}=(row+min(kk+${i}u,L-1u))*p.CI+vh;let c${i}=up(x[v${i}]);let d${i}=up(x[v${i}+1u]);`).join('')}
      ${P8.map(i => `{let e=W[(ql+${i}u)*${KT / 4}u+j];n${i}+=e.x+e.y+e.z+e.w;u${i}+=e.x*c0+e.y*c1+e.z*c2+e.w*c3;z${i}+=e.x*d0+e.y*d1+e.z*d2+e.w*d3;}`).join('\n      ')}
    }
    workgroupBarrier();
  }
  ${P8.map(i => `if(qb+${i}u<L){let o=(row+qb+${i}u)*p.CO+g.y*16u+lane*2u;y[o]=dn(u${i}/n${i});y[o+1u]=dn(z${i}/n${i});}`).join('\n  ')}
}`;
}
// 左右の平均を取り、読み戻し用に [時間][周波数] の複素数へ並べ替える
const monoShader = half => head(half) + PARAMS + `
@group(0) @binding(1) var<storage,read> x:array<V>;
@group(0) @binding(2) var<storage,read_write> y:array<vec2<f32>>;
@compute @workgroup_size(8,8) fn main(@builtin(global_invocation_id) g:vec3<u32>){
  if(g.x>=p.nT||g.y>=p.nR){return;}let v=up(x[g.y*p.nT+g.x]);y[p.oO+g.x*p.nR+g.y]=(v.xy+v.zw)*0.5;
}`;

/* ---------------- エンジン ---------------- */
/** f32: true なら f16 が使える GPU でも f32 で計算する（確認用） */
export async function requestDevice({ f32 = false } = {}) {
  if (!globalThis.navigator?.gpu) throw new Error('WebGPU に対応した Chrome / Edge で開いてください。');
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) throw new Error('使える GPU が見つかりません。ブラウザの「ハードウェア アクセラレーション」を確認してください。');
  const half = !f32 && adapter.features.has('shader-f16'), l = adapter.limits;
  const requiredFeatures = ['shader-f16', 'timestamp-query'].filter(f => adapter.features.has(f));
  const device = await adapter.requestDevice({ requiredFeatures, requiredLimits: {
    maxBufferSize: l.maxBufferSize, maxStorageBufferBindingSize: l.maxStorageBufferBindingSize,
    maxComputeWorkgroupStorageSize: Math.min(32768, l.maxComputeWorkgroupStorageSize) } });
  return { device, half, info: adapter.info };
}

export class DeFormerEngine {
  constructor({ device, half, info }, manifest, bytes) {
    Object.assign(this, { device, half, info, m: manifest });
    this.lost = false;
    device.lost.then(() => { this.lost = true; });
    this.elem = half ? 2 : 4;
    this.T = manifest.frames; this.F = manifest.freq; this.W = manifest.width;
    this.bins = manifest.levels[0].freqIn;
    this.pipelines = new Map(); this.programs = new Map(); this.rate = null;
    // 重みは 1 本の大きなバッファに置き、テンソルごとに範囲を切り出して使う
    const size = half ? bytes.byteLength : bytes.byteLength * 2;
    this.weights = device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    if (half) device.queue.writeBuffer(this.weights, 0, bytes);
    else device.queue.writeBuffer(this.weights, 0, halfToFloat(new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength / 2)));
  }
  /** この GPU で一度に扱える楽器の数 */
  get maxSlots() {
    const l = this.device.limits, per = this.F * this.T * this.W * this.elem;
    return Math.min(this.m.slots.length, Math.floor(Math.min(l.maxBufferSize, l.maxStorageBufferBindingSize) / per));
  }
  buffer(values, usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC) {
    return this.device.createBuffer({ size: Math.ceil(values * this.elem / 16) * 16, usage });
  }
  pipeline(key, code) {
    if (!this.pipelines.has(key)) {
      const module = this.device.createShaderModule({ code: code(), label: key });
      this.pipelines.set(key, this.device.createComputePipelineAsync({ label: key, layout: 'auto', compute: { module, entryPoint: 'main' } }));
    }
    return this.pipelines.get(key);
  }
  weight(name) {
    const [offset, size] = this.m.tensors[name], k = this.elem / 2;
    return { buffer: this.weights, offset: offset * k, size: size * k };
  }
  // 途中のバッファは、楽器の数が変わっても使い回す
  scratch(name, values) {
    this.pool ??= new Map();
    const old = this.pool.get(name);
    if (old && old.size >= values * this.elem) return old;
    if (old) { old.destroy(); this.programs.clear(); }
    const b = this.buffer(values); this.pool.set(name, b); return b;
  }

  /** 指定した楽器だけを計算する命令の列を組み立てる（楽器の組ごとに 1 回） */
  async program(slots) {
    const key = slots.join();
    if (this.programs.has(key)) return this.programs.get(key);
    const { T, F, W, m, device, half } = this, K = slots.length, W4 = W / 4;
    const steps = [], pending = [];
    const B = this.scratch.bind(this);
    const push = (label, name, code, params, binds, groups, flops) => {
      const step = { label, groups, flops };
      steps.push(step);
      pending.push(this.pipeline(name, code).then(pipeline => Object.assign(step, { pipeline, params, binds })));
    };
    const P = o => ({ nR: 1, nS: 1, nT: T, CI: 1, iO: 0, iR: 0, iS: 0, iT: 1, oO: 0, oR: 0, oS: 0, oT: 1, CO: 1, cB: 1,
      kf: 1, kt: 1, sf: 1, pf: 0, pt: 0, dil: 1, nFi: 1, nTi: T, x0: 0, x1: 0, ...o });
    const mat = (label, opt, w, x, y, o) => {
      const small = o.CO % 16 !== 0, aux = opt.aux || `${w}.b`, q = P({ ...o, cB: 1 });
      const full = { ...opt, aux: undefined, small, kb: Math.min(half ? 16 : 8, o.CI) };
      const taps = opt.kind === 'tconv' ? Math.max(1, q.kf / q.sf) : q.kf * q.kt;
      push(label, 'mat ' + JSON.stringify(full), () => matmulShader(half, full), q,
        [x, this.weight(`${w}.w`), this.weight(aux), y],
        [Math.ceil(q.nS * q.nT / 64), Math.ceil(q.CO / 16), q.nR], 32 * q.nR * q.nS * q.nT * q.CI * q.CO * taps);
    };
    const norm = (label, w, x, y, o) => { const q = P(o); push(label, 'ln', () => layerNorm(half), q, [x, this.weight(w), y], [Math.ceil(q.nT / 32), 1, q.nR * q.nS], 80 * q.nR * q.nS * q.nT * q.CI); };
    const copy = (label, x, y, o) => { const q = P(o); push(label, 'copy', () => copyShader(half), q, [x, y], [Math.ceil(q.nT / 16), Math.ceil(q.CI / 4), q.nR], 40 * q.nR * q.nT * q.CI); };

    const spec = B('spec', this.bins * T * 4);
    /* --- 楽曲のエンコード --- */
    let x = spec, ci = 1;
    const skips = [];
    m.levels.forEach((lv, i) => {
      const C4 = lv.channels / 4, skip = B(`skip${i}`, lv.freq * T * lv.channels);
      const a = B('encA', m.levels[0].freq * T * 256 * 2), b = B('encB', m.levels[0].freq * T * 256 * 2);
      let fi = 0, fo = 0;
      lv.bands.forEach((bd, j) => {
        mat('encoder', { kind: 'conv' }, `enc${i}.band${j}`, x, skip, { nR: bd.size, CI: ci, iO: fi * T, iR: T, oO: fo * T, oR: T, CO: C4, kf: bd.kernel, sf: bd.stride, pf: bd.pad, nFi: bd.sizeIn });
        const H4 = bd.hidden / 4, rows = { nR: bd.size, iR: T, oR: T };
        const gn = (w, src, dst, o) => push('encoder', 'gn', () => groupNorm(half), P({ ...rows, ...o }), [src, this.weight(w), dst], [bd.size, 1, 1], 80 * bd.size * T * o.CI);
        for (let d = 0; d < bd.depth; d++) {
          const n = `enc${i}.band${j}.${d}`;
          gn(`${n}.norm`, skip, a, { CI: C4, iO: fo * T });
          mat('encoder', { kind: 'conv' }, `${n}.expand`, a, b, { ...rows, CI: C4, CO: 2 * H4, kt: 3, pt: 1, nFi: bd.size });
          push('encoder', 'glu', () => gluDepthwise(half), P({ CO: H4 }), [b, this.weight(`${n}.depth`), a], [Math.ceil(T / 16), Math.ceil(H4 / 4), bd.size], 100 * bd.size * T * H4);
          gn(`${n}.norm2`, a, b, { CI: H4 });
          mat('encoder', { silu: true, add: true }, `${n}.project`, b, skip, { ...rows, CI: H4, CO: C4, oO: fo * T });
        }
        fi += bd.sizeIn; fo += bd.size;
      });
      const plain = B('encC', m.levels[0].freq * T * 256), full = { nR: lv.freq, iR: T, oR: T, CI: C4 };
      copy('encoder', skip, plain, full);
      copy('encoder', plain, skip, { ...full, x0: 1 });
      const out = B(`enc${i}`, lv.freq * T * lv.channels);
      mat('encoder', { kind: 'conv' }, `enc${i}.merge`, skip, out, { ...full, CO: C4, kf: 3, kt: 3, pf: 1, pt: 1, nFi: lv.freq });
      skips.push(skip); x = out; ci = C4;
    });
    /* --- 楽器ごとの系列に広げる。H は [周波数][楽器][時間][W] --- */
    const H = B('H', F * K * T * W);
    slots.forEach((k, s) => mat('expand', {}, `expand${k}`, x, H, { nR: F, CI: ci, CO: W4, iR: T, oO: s * T, oR: K * T }));

    const X = 'tmpX', Y = 'tmpY', Z = 'tmpZ', shared = device.limits.maxComputeWorkgroupStorageSize;
    const stage = half, QT = half && shared >= 20480 ? 64 : 32;
    // 1 層ぶんの自己注意。行を小分けにして回す
    const attention = (label, w, buf, C, map, rows, S, N, table) => {
      const L = S * N, C4 = C / 4, heads = C / HEAD, step = Math.max(1, Math.floor(16384 / L));
      const bx = B(X, 17000 * 512), by = B(Y, 17000 * 2048), bz = B(Z, 17000 * 512);
      for (let r0 = 0; r0 < rows; r0 += step) {
        const nR = Math.min(step, rows - r0), here = map.O + r0 * map.R, flat = { R: L, S: N };
        norm(label, `${w}.norm`, buf, bx, { nR, nS: S, nT: N, CI: C4, iO: here, iR: map.R, iS: map.S, iT: map.T, oR: L, oS: N });
        mat(label, {}, `${w}.qkv`, bx, by, { nR, nS: S, nT: N, CI: C4, CO: 3 * C4, iR: L, iS: N, oR: L, oS: N });
        push(label, 'rope', () => rope(half), P({ nT: L, CI: 3 * C4, cB: heads }), [by, this.weight(`${w}.qk`), table], [Math.ceil(L / 16), Math.ceil(heads / 4), nR], 400 * nR * L * heads);
        push(label + ' attn', 'attn', () => attentionShader(half, QT, stage), P({ nT: L, CI: 3 * C4, CO: C4, cB: heads }), [by, bz], [Math.ceil(L / QT), heads, nR], 4 * nR * L * L * C);
        mat(label, { add: true }, `${w}.out`, bz, buf, { nR, nS: S, nT: N, CI: C4, CO: C4, iR: L, iS: N, oO: here, oR: map.R, oS: map.S, oT: map.T });
      }
    };
    const mlp = (label, w, buf, C, map, rows, S, N) => {
      const L = S * N, C4 = C / 4, step = Math.max(1, Math.floor(16384 / L));
      const bx = B(X, 17000 * 512), by = B(Y, 17000 * 2048);
      for (let r0 = 0; r0 < rows; r0 += step) {
        const nR = Math.min(step, rows - r0), here = map.O + r0 * map.R, g = { nR, nS: S, nT: N };
        norm(label, `${w}.norm`, buf, bx, { ...g, CI: C4, iO: here, iR: map.R, iS: map.S, iT: map.T, oR: L, oS: N });
        mat(label, { post: 'gelu' }, `${w}.up`, bx, by, { ...g, CI: C4, CO: 4 * C4, iR: L, iS: N, oR: L, oS: N });
        mat(label, { add: true }, `${w}.down`, by, buf, { ...g, CI: 4 * C4, CO: C4, iR: L, iS: N, oO: here, oR: map.R, oS: map.S, oT: map.T });
      }
    };
    /* --- 楽器どうしを見比べながら分ける (De-Mix) --- */
    const tTime = this.ropeTable(slots, T), tFreq = this.ropeTable(slots, F);
    const timeMap = { O: 0, R: K * T, S: T, T: 1 }, freqMap = { O: 0, R: 1, S: T, T: K * T };
    for (let i = 0; i < m.blocks; i++) {
      attention('time', `time${i}`, H, W, timeMap, F, K, T, tTime);
      attention('freq', `freq${i}`, H, W, freqMap, T, K, F, tFreq);
      mlp('mlp', `mlp${i}`, H, W, timeMap, F, K, T);
    }
    /* --- 楽器ごとに復元。h は [周波数][復元側/曲側][時間][C] --- */
    const mono = this.monoBuffer(K), two = this.ropeTable([0, 1], T);
    slots.forEach((k, s) => {
      const n = m.levels.length;
      for (let i = 0; i < n; i++) {
        const lv = m.levels[n - 1 - i], C = lv.channels, C4 = C / 4, h = B(`h${i}`, lv.freq * 2 * T * C), pr = B(`proj${i}`, lv.freq * T * C);
        if (i === 0) mat('decode', { post: 'film', aux: `film${k}` }, 'contract', H, h, { nR: F, CI: W4, CO: C4, iO: s * T, iR: K * T, oR: 2 * T });
        copy('decode', skips[n - 1 - i], h, { nR: lv.freq, CI: C4, iR: T, oO: T, oR: 2 * T });
        const map = { O: 0, R: 2 * T, S: T, T: 1 };
        attention('decode', `fusion${i}`, h, C, map, lv.freq, 2, T, two);
        mlp('decode', `fusion${i}.mlp`, h, C, map, lv.freq, 2, T);
        mat('decode', { kind: 'conv' }, `fusion${i}.proj`, h, pr, { nR: lv.freq, CI: C4, CO: C4, iR: 2 * T, oR: T, kt: 2, dil: T, nFi: lv.freq, nTi: 2 * T });
        const last = i === n - 1, dst = last ? B('stem', this.bins * T * 4) : B(`h${i + 1}`, m.levels[n - 2 - i].freq * 2 * T * m.levels[n - 2 - i].channels);
        let fi = 0, fo = 0;
        lv.bands.forEach((bd, j) => {
          mat('decode', { kind: 'tconv' }, `up${i}.${last ? k : 0}.${j}`, pr, dst, { nR: bd.sizeIn, CI: C4, CO: last ? 1 : m.levels[n - 2 - i].channels / 4, iO: fi * T, iR: T, oO: fo * (last ? T : 2 * T), oR: last ? T : 2 * T, kf: bd.kernel, sf: bd.stride, pf: bd.trim, nFi: bd.size });
          fi += bd.size; fo += bd.sizeIn;
        });
      }
      push('decode', 'mono', () => monoShader(half), P({ nR: this.bins, oO: s * T * this.bins }), [B('stem', 1), mono.gpu], [Math.ceil(T / 8), Math.ceil(this.bins / 8), 1], 0);
      steps.at(-1).slot = s;
    });
    /* --- パラメーターをまとめて 1 本の uniform に置く --- */
    await Promise.all(pending);
    const STRIDE = 256, uni = device.createBuffer({ size: steps.length * STRIDE, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
    const data = new Int32Array(steps.length * STRIDE / 4);
    steps.forEach((s, i) => {
      data.set(Object.values(s.params), i * STRIDE / 4);
      const res = r => r.buffer ? r : { buffer: r };
      s.bind = device.createBindGroup({ layout: s.pipeline.getBindGroupLayout(0), entries: [
        { binding: 0, resource: { buffer: uni, offset: i * STRIDE, size: 96 } }, ...s.binds.map((b, j) => ({ binding: j + 1, resource: res(b) }))] });
      delete s.params; delete s.binds;
    });
    device.queue.writeBuffer(uni, 0, data);
    const result = { steps, spec, mono, K, flops: steps.reduce((a, s) => a + s.flops, 0) };
    this.programs.set(key, result);
    return result;
  }
  monoBuffer(K) {
    const size = K * this.T * this.bins * 8;
    if (!this.mono || this.mono.size < size) {
      this.mono?.gpu.destroy(); this.mono?.cpu.destroy(); this.programs.clear();
      this.mono = { size, gpu: this.device.createBuffer({ size, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }),
        cpu: this.device.createBuffer({ size, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }) };
    }
    return this.mono;
  }
  // 位置埋め込みの表。1 軸目は全体の通し番号、2 軸目は系列の中の番号
  ropeTable(streams, n) {
    this.tables ??= new Map();
    const key = `${streams.join()}x${n}`;
    if (this.tables.has(key)) return this.tables.get(key);
    const data = new Float32Array(streams.length * n * HEAD);
    let o = 0;
    for (const s of streams) for (let t = 0; t < n; t++) for (const pos of [s * n + t, t]) for (let i = 0; i < HEAD / 4; i++) {
      const a = pos / 10000 ** (2 * i / (HEAD / 2)); data[o++] = Math.cos(a); data[o++] = Math.sin(a);
    }
    const b = this.device.createBuffer({ size: data.byteLength, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST });
    this.device.queue.writeBuffer(b, 0, data); this.tables.set(key, b); return b;
  }

  /**
   * 4 秒の窓 1 つを分離する。
   * @param spec Float32Array [周波数][時間][左実,左虚,右実,右虚]
   * @param slots 計算する楽器の番号
   * @returns Float32Array [楽器][時間][周波数][実,虚]（左右の平均）
   */
  async separate(spec, slots, { onProgress, signal, profile } = {}) {
    if (this.lost) throw new Error('GPU の処理が止まりました。ページを読み直してください。');
    const { device } = this, prog = await this.program(slots);
    device.queue.writeBuffer(prog.spec, 0, this.half ? floatToHalf(spec) : spec);
    const flight = []; let done = 0;
    // 速さが分かるまでは小さく投げ、その後は 1 回が約 24ms になるよう調整する
    let i = 0, prev = performance.now();
    const perf = profile && device.features.has('timestamp-query') ? {} : null;
    while (i < prog.steps.length) {
      const budget = (this.rate ?? 2e8) * FRAME_BUDGET_MS; // flop
      const enc = device.createCommandEncoder(); let sum = 0;
      if (perf) { const s = prog.steps[i++]; sum = s.flops; await this.timed(s, perf); }
      else {
        const pass = enc.beginComputePass();
        while (i < prog.steps.length && (sum === 0 || sum + prog.steps[i].flops <= budget)) {
          const s = prog.steps[i++]; sum += s.flops;
          pass.setPipeline(s.pipeline); pass.setBindGroup(0, s.bind); pass.dispatchWorkgroups(...s.groups);
        }
        pass.end(); device.queue.submit([enc.finish()]);
      }
      flight.push({ sum, end: device.queue.onSubmittedWorkDone() });
      if (flight.length >= IN_FLIGHT) {
        const f = flight.shift(); await f.end;
        const now = performance.now(), r = f.sum / Math.max(now - prev, .05); prev = now;
        if (!perf) this.rate = Math.min(1e11, this.rate ? this.rate * .8 + r * .2 : r);
        done += f.sum; onProgress?.(done / prog.flops);
      }
      if (signal?.aborted) { await device.queue.onSubmittedWorkDone(); throw new DOMException('中止', 'AbortError'); }
    }
    const enc = device.createCommandEncoder(), size = prog.K * this.T * this.bins * 8;
    enc.copyBufferToBuffer(prog.mono.gpu, 0, prog.mono.cpu, 0, size);
    device.queue.submit([enc.finish()]);
    await prog.mono.cpu.mapAsync(GPUMapMode.READ, 0, size);
    const out = new Float32Array(prog.mono.cpu.getMappedRange(0, size).slice(0));
    prog.mono.cpu.unmap();
    if (perf) this.profile = perf;
    onProgress?.(1);
    return out;
  }
  async timed(step, perf) {
    const { device } = this;
    this.ts ??= { set: device.createQuerySet({ type: 'timestamp', count: 2 }), a: device.createBuffer({ size: 16, usage: GPUBufferUsage.QUERY_RESOLVE | GPUBufferUsage.COPY_SRC }), b: device.createBuffer({ size: 16, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }) };
    const enc = device.createCommandEncoder(), pass = enc.beginComputePass({ timestampWrites: { querySet: this.ts.set, beginningOfPassWriteIndex: 0, endOfPassWriteIndex: 1 } });
    pass.setPipeline(step.pipeline); pass.setBindGroup(0, step.bind); pass.dispatchWorkgroups(...step.groups); pass.end();
    enc.resolveQuerySet(this.ts.set, 0, 2, this.ts.a, 0); enc.copyBufferToBuffer(this.ts.a, 0, this.ts.b, 0, 16); device.queue.submit([enc.finish()]);
    await this.ts.b.mapAsync(GPUMapMode.READ); const t = new BigUint64Array(this.ts.b.getMappedRange()); const ms = Number(t[1] - t[0]) / 1e6; this.ts.b.unmap();
    const k = `${step.label}|${step.pipeline.label.slice(0, 60)}`, e = perf[k] ??= { ms: 0, flops: 0, n: 0 }; e.ms += ms; e.flops += step.flops; e.n++;
  }
  destroy() { this.device.destroy(); }
}

/* ---------------- 半精度の変換 ---------------- */
const f32 = new Float32Array(1), u32 = new Uint32Array(f32.buffer);
export function floatToHalf(src) {
  if (globalThis.Float16Array) return new Uint16Array(Float16Array.from(src).buffer);
  const out = new Uint16Array(src.length);
  for (let i = 0; i < src.length; i++) {
    f32[0] = src[i]; const x = u32[0], s = x >>> 16 & 0x8000, e = (x >>> 23 & 255) - 112;
    out[i] = e <= 0 ? (e < -10 ? s : s | ((x & 0x7fffff | 0x800000) >> (14 - e))) : e >= 31 ? s | 0x7bff : s | e << 10 | x >>> 13 & 0x3ff;
  }
  return out;
}
export function halfToFloat(src) {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i++) {
    const h = src[i], s = h & 0x8000 ? -1 : 1, e = h >> 10 & 31, f = h & 1023;
    out[i] = s * (e ? 2 ** (e - 15) * (1 + f / 1024) : f * 2 ** -24);
  }
  return out;
}

/* ---------------- 重みの取得 ---------------- */
const CACHE = 'deformer-s-f16';
export async function loadModel(base, onProgress = () => {}, signal) {
  const get = async (url, opt) => { const r = await fetch(url, { signal, ...opt }); if (!r.ok) throw new Error(`モデルを取得できません (HTTP ${r.status})。`); return r; };
  const manifest = await (await get(new URL('manifest.json', base), { cache: 'no-cache' })).json();
  if (manifest.version !== 1) throw new Error('対応していないモデルです。ページを読み直してください。');
  const bytes = new Uint8Array(manifest.bytes), cache = await globalThis.caches?.open(CACHE).catch(() => null);
  let at = 0, loaded = 0;
  await Promise.all(manifest.files.map(async info => {
    const start = at; at += info.bytes;
    const url = new URL(info.file, base); url.searchParams.set('sha', info.sha256.slice(0, 16));
    const hit = await cache?.match(url), res = hit || await get(url), part = bytes.subarray(start, start + info.bytes);
    let n = 0;
    for (const reader = res.body.getReader(); ;) {
      const { done, value } = await reader.read(); if (done) break;
      if (n + value.length > info.bytes) throw new Error('モデルの大きさが一致しません。');
      part.set(value, n); n += value.length; loaded += value.length; onProgress(loaded / manifest.bytes, !!hit);
    }
    const hash = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', part)), b => b.toString(16).padStart(2, '0')).join('');
    if (hash !== info.sha256) { await cache?.delete(url); throw new Error('モデルが壊れています。もう一度実行してください。'); }
    if (!hit) await cache?.put(url, new Response(part.slice())).catch(() => {});
  }));
  return { manifest, bytes };
}
