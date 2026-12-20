// DeFormer uses a centered, normalized rectangular-window STFT. The ONNX
// network only sees packed real/imaginary stereo spectrograms.
import { fft } from '../js/dsp-util.js';
export const RATE=44100, SEGMENT=176400, FFT=4096, HOP=1024, BINS=FFT/2+1;
const pad=HOP-SEGMENT%HOP, PADDED=SEGMENT+pad+(((SEGMENT+pad)/HOP)%2===0?HOP:0);
export const FRAMES=PADDED/HOP+1, PLANE=BINS*FRAMES;
const root=Math.sqrt(FFT);
function reflect(i){return i<0?-i:i>=PADDED?2*PADDED-2-i:i;}
export function stft(left,right,start=0){
  const output=new Float32Array(4*PLANE),re=new Float64Array(FFT),im=new Float64Array(FFT);
  for(let channel=0;channel<2;channel++){
    const input=channel?right:left;
    for(let frame=0;frame<FRAMES;frame++){
      const origin=frame*HOP-FFT/2;
      for(let j=0;j<FFT;j++){const i=reflect(origin+j);re[j]=i<SEGMENT?(input[start+i]??0):0;im[j]=0;}
      fft(re,im);
      for(let k=0;k<BINS;k++){const at=k*FRAMES+frame;output[channel*2*PLANE+at]=re[k]/root;output[(channel*2+1)*PLANE+at]=im[k]/root;}
    }
  }
  return output;
}
export function istftMono(spec,slot){
  const wave=new Float32Array(SEGMENT),norm=new Uint8Array(SEGMENT),re=new Float64Array(FFT),im=new Float64Array(FFT),base=slot*4*PLANE;
  for(let frame=0;frame<FRAMES;frame++){
    for(let k=0;k<BINS;k++){
      const at=base+k*FRAMES+frame;re[k]=(spec[at]+spec[at+2*PLANE])*.5;im[k]=(spec[at+PLANE]+spec[at+3*PLANE])*.5;
      if(k>0&&k<FFT/2){re[FFT-k]=re[k];im[FFT-k]=-im[k];}
    }
    im[0]=im[FFT/2]=0;fft(re,im,true);
    const origin=frame*HOP-FFT/2;
    for(let j=Math.max(0,-origin);j<FFT&&origin+j<SEGMENT;j++){wave[origin+j]+=re[j]*root;norm[origin+j]++;}
  }
  for(let i=0;i<SEGMENT;i++)wave[i]/=norm[i]||1;
  return wave;
}
export function windowStarts(length){const n=Math.max(length,SEGMENT),hop=SEGMENT/2,starts=[];for(let p=0;p+SEGMENT<=n;p+=hop)starts.push(p);if(starts.at(-1)+SEGMENT<n)starts.push(n-SEGMENT);return starts;}
