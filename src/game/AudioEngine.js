// 尘隼行动 — WebAudio 程序化音效（无外部音频资源）
export class AudioEngine {
constructor(){this.ctx=null;this.master=null;this.volume=0.7;}
setVolume(v){this.volume=v;if(this.master)this.master.gain.value=v;}
resume(){if(this.ctx&&this.ctx.state==='suspended')this.ctx.resume();}
init(){if(this.ctx)return;const AC=window.AudioContext||window.webkitAudioContext;this.ctx=new AC();
this.master=this.ctx.createGain();this.master.gain.value=this.volume;const comp=this.ctx.createDynamicsCompressor();
comp.threshold.value=-14;comp.ratio.value=5;comp.attack.value=0.003;comp.release.value=0.2;
this.master.connect(comp);comp.connect(this.ctx.destination);
const len=this.ctx.sampleRate;const buf=this.ctx.createBuffer(1,len,this.ctx.sampleRate);const d=buf.getChannelData(0);
for(let i=0;i<len;i++)d[i]=Math.random()*2-1;this.noise=buf;this._wind();}
_noise(dur,freq,q,gain,type='lowpass',when=0,to=0){const c=this.ctx;const s=c.createBufferSource();s.buffer=this.noise;s.loop=true;const f=c.createBiquadFilter();f.type=type;
f.frequency.setValueAtTime(freq,when);if(to)f.frequency.exponentialRampToValueAtTime(Math.max(40,to),when+dur);f.Q.value=q;
const g=c.createGain();g.gain.setValueAtTime(0.0001,when);g.gain.exponentialRampToValueAtTime(Math.max(0.0002,gain),when+0.004);g.gain.exponentialRampToValueAtTime(0.0001,when+dur);
s.connect(f);f.connect(g);g.connect(this.master);s.start(when);s.stop(when+dur+0.03);}
_tone(type,f0,f1,dur,gain,when=0){const c=this.ctx;const o=c.createOscillator();o.type=type;o.frequency.setValueAtTime(f0,when);o.frequency.exponentialRampToValueAtTime(Math.max(20,f1),when+dur);
const g=c.createGain();g.gain.setValueAtTime(0.0001,when);g.gain.exponentialRampToValueAtTime(gain,when+0.005);g.gain.exponentialRampToValueAtTime(0.0001,when+dur);o.connect(g);g.connect(this.master);o.start(when);o.stop(when+dur+0.02);}
_wind(){const c=this.ctx;const s=c.createBufferSource();s.buffer=this.noise;s.loop=true;const f=c.createBiquadFilter();f.type='bandpass';f.frequency.value=380;f.Q.value=0.5;
const g=c.createGain();g.gain.value=0.05;const l=c.createOscillator();l.frequency.value=0.09;const lg=c.createGain();lg.gain.value=0.03;l.connect(lg);lg.connect(g.gain);l.start();s.connect(f);f.connect(g);g.connect(this.master);s.start();}
shot(w='rifle',remote=false,dist=10){if(!this.ctx)return;const t=this.ctx.currentTime;const a=remote?Math.min(1,16/Math.max(5,dist))*0.5:1;
if(w==='dmr'){this._noise(0.45,1500,0.6,0.9*a,'lowpass',t,200);this._tone('sine',150,40,0.26,0.7*a,t);this._tone('square',240,60,0.06,0.16*a,t);}
else{this._noise(0.24,2200,0.7,0.62*a,'lowpass',t,340);this._tone('sine',170,52,0.14,0.55*a,t);this._tone('triangle',900,160,0.035,0.1*a,t);}}
hit(head=false,kill=false){if(!this.ctx)return;const t=this.ctx.currentTime;this._tone('square',head?1500:1000,head?2100:1300,0.05,0.14,t);if(kill){this._tone('triangle',700,300,0.18,0.22,t);this._noise(0.1,900,1,0.2,'bandpass',t);}}
hurt(){if(!this.ctx)return;const t=this.ctx.currentTime;this._noise(0.16,480,0.8,0.55,'lowpass',t,180);this._tone('sine',120,55,0.16,0.35,t);}
reload(dur=2){if(!this.ctx)return;const t=this.ctx.currentTime;
this._noise(0.035,2600,2,0.22,'bandpass',t+0.12);this._noise(0.05,900,1.5,0.25,'bandpass',t+dur*0.52);this._noise(0.04,3200,2,0.24,'bandpass',t+dur*0.82);}
empty(){if(!this.ctx)return;this._noise(0.025,3000,3,0.22,'bandpass',this.ctx.currentTime);}
switch(){if(!this.ctx)return;const t=this.ctx.currentTime;this._noise(0.06,1100,1.2,0.18,'bandpass',t);this._noise(0.04,2200,2,0.12,'bandpass',t+0.14);}
step(v=1){if(!this.ctx)return;this._noise(0.075,300+Math.random()*160,0.8,0.13*v,'lowpass',this.ctx.currentTime);}
death(){if(!this.ctx)return;const t=this.ctx.currentTime;this._tone('sawtooth',260,70,0.55,0.24,t);this._noise(0.3,400,0.7,0.4,'lowpass',t,120);}
respawn(){if(!this.ctx)return;const t=this.ctx.currentTime;this._tone('triangle',520,780,0.12,0.16,t);this._tone('triangle',780,1040,0.16,0.14,t+0.11);}
beep(high=false){if(!this.ctx)return;this._tone('square',high?1200:760,high?1200:760,0.09,0.16,this.ctx.currentTime);}
ui(){if(!this.ctx)return;this._tone('triangle',660,880,0.06,0.12,this.ctx.currentTime);}
}
