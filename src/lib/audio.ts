/** Decode any audio or video file the browser can read, to 16 kHz mono PCM. */
export async function decodeToPcm16k(file: Blob): Promise<Float32Array> {
  const tmp = new AudioContext()
  try {
    const decoded = await tmp.decodeAudioData(await file.arrayBuffer())
    const frames = Math.max(1, Math.ceil(decoded.duration * 16000))
    const off = new OfflineAudioContext(1, frames, 16000)
    const src = off.createBufferSource()
    src.buffer = decoded
    src.connect(off.destination)
    src.start()
    const rendered = await off.startRendering()
    return rendered.getChannelData(0).slice()
  } finally {
    void tmp.close()
  }
}

export interface Mic {
  stop(): void
}

// Captures the microphone at the device's own sample rate, resamples to 16 kHz
// (linear interpolation, same method as the TinyASR demo) and sends 40 ms chunks.
const WORKLET = `class P extends AudioWorkletProcessor{constructor(){super();this.r=sampleRate/16000;this.t=0;this.p=0;this.q=0;this.o=[]}
process(i){const c=i[0][0];if(!c)return true;const r=this.r,n=c.length,x=new Float32Array(n);
for(let j=0;j<n;j++){const a=j>0?c[j-1]:this.p,b=c[j],d=j+1<n?c[j+1]:c[j];x[j]=r>=2?(a+b+d)/3:b}
let t=this.t;while(t<n-1){const k=Math.floor(t),f=t-k,a=k<0?this.q:x[k];this.o.push(a+(x[k+1]-a)*f);t+=r}
this.t=t-n;this.p=c[n-1];this.q=x[n-1];
if(this.o.length>=640){const o=Float32Array.from(this.o);this.o=[];this.port.postMessage(o,[o.buffer])}return true}}
registerProcessor("p",P)`

// raw: without browser echo cancellation / noise control (the model was trained on raw audio)
export async function openMic(onChunk: (pcm: Float32Array) => void): Promise<Mic> {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('microphone is not supported in this browser')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
  })
  const ctx = new AudioContext()
  try {
    const url = URL.createObjectURL(new Blob([WORKLET], { type: 'text/javascript' }))
    try {
      await ctx.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    const src = ctx.createMediaStreamSource(stream)
    const node = new AudioWorkletNode(ctx, 'p')
    node.port.onmessage = (ev: MessageEvent) => onChunk(ev.data as Float32Array)
    src.connect(node)
    if (ctx.state === 'suspended') await ctx.resume()
    return {
      stop() {
        try {
          node.port.onmessage = null
          src.disconnect()
          node.disconnect()
        } catch {
          /* already closed */
        }
        stream.getTracks().forEach((t) => t.stop())
        void ctx.close()
      },
    }
  } catch (e) {
    stream.getTracks().forEach((t) => t.stop())
    void ctx.close()
    throw e
  }
}
