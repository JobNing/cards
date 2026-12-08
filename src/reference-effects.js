const rand=(a,b)=>a+Math.random()*(b-a);
const pick=arr=>arr[Math.floor(Math.random()*arr.length)];
export const SFX = {
  ctx: null, master: null, on: true,
  init() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const C = window.AudioContext || window.webkitAudioContext; if (!C) return;
    this.ctx = new C(); this.master = this.ctx.createGain(); this.master.gain.value = .55;
    const comp = this.ctx.createDynamicsCompressor(); this.master.connect(comp).connect(this.ctx.destination);
  },
  tone(f, d, { type = 'sine', v = .3, at = 0, to = null, attack = .005 } = {}) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime + at, o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (to) o.frequency.exponentialRampToValueAtTime(to, t + d);
    g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + d + .05);
  },
  noise(d, { v = .3, at = 0, f = 2000, to = null, q = 1, type = 'bandpass', attack = .005 } = {}) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime + at, len = Math.ceil(this.ctx.sampleRate * d);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate), data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    const src = this.ctx.createBufferSource(); src.buffer = buf;
    const fl = this.ctx.createBiquadFilter(); fl.type = type; fl.Q.value = q; fl.frequency.setValueAtTime(f, t);
    if (to) fl.frequency.exponentialRampToValueAtTime(to, t + d);
    const g = this.ctx.createGain(); g.gain.setValueAtTime(.0001, t); g.gain.linearRampToValueAtTime(v, t + attack); g.gain.exponentialRampToValueAtTime(.0001, t + d);
    src.connect(fl).connect(g).connect(this.master); src.start(t); src.stop(t + d + .05);
  },
  rip() { this.noise(.06, { v: .22, f: rand(2500, 5000), q: 2 }); },
  tear() { this.noise(.5, { v: .55, f: 5000, to: 900, q: .8 }); this.noise(.25, { v: .3, f: 1500, q: 2, at: .05 }); },
  whoosh() { this.noise(.9, { v: .28, f: 300, to: 5000, q: 1.5, attack: .4 }); },
  charge(i) { const f = 196 * Math.pow(1.335, i); this.tone(f, .45, { type: 'triangle', v: .22 }); this.tone(f * 2, .3, { type: 'sine', v: .1, at: .04 }); },
  deal(i) { this.noise(.07, { v: .15, f: 3000 + i * 300, q: 4 }); },
  flip() { this.noise(.12, { v: .22, f: 2600, q: 1.2 }); this.tone(880, .12, { type: 'triangle', v: .12, to: 1320 }); },
  boom() { this.tone(110, .9, { type: 'sine', v: .55, to: 35 }); this.noise(.8, { v: .35, f: 800, to: 120, type: 'lowpass' }); },
  build(dur) { const d = dur / 1000; this.tone(110, d, { type: 'sawtooth', v: .07, to: 880, attack: d * .9 }); this.noise(d, { v: .2, f: 400, to: 6000, q: 3, attack: d * .95 }); },
  upgrade() { [784, 988, 1175, 1568].forEach((f, i) => this.tone(f, .3, { type: 'square', v: .06, at: i * .05 })); },
  pop() { this.tone(520, .12, { type: 'sine', v: .2, to: 900 }); },
  reveal(k) {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5, 1568, 2093, 2637];
    for (let i = 0; i < Math.min(notes.length, 2 + k); i++) this.tone(notes[i], .5 + k * .1, { type: 'triangle', v: .14, at: i * .06 });
    if (k >= 3) { this.boom(); [261.6, 329.6, 392, 523.25].forEach(f => this.tone(f, 1.8 + k * .3, { type: 'sine', v: .09, at: .1, attack: .1 })); }
    if (k >= 4) for (let i = 0; i < 14; i++) this.tone(rand(1800, 4200), .25, { type: 'sine', v: .05, at: .2 + i * .07 });
  },
};

const fx=document.createElement('canvas');
fx.id='referenceFX';
fx.setAttribute('aria-hidden','true');
document.body.append(fx);
const fctx=fx.getContext('2d');
let W=0,H=0,playing=false;
const P = [];
const RAINBOW = ['#ff7af5', '#9ffcff', '#fff27d', '#7dffb0', '#b07aff'];
function burst(x, y, { n = 40, colors = ['#fff'], speed = 7, size = 3, life = 70, gravity = .1, type = 'spark', drag = .97, angle = 0, spread = Math.PI * 2 } = {}) {
  for (let i = 0; i < n; i++) {
    const a = angle + (Math.random() - .5) * spread, sp = speed * rand(.3, 1), l = life * rand(.6, 1.2);
    P.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: l, max: l, size: size * rand(.5, 1.3), color: pick(colors), type, gravity, drag, rot: rand(0, 6.28), vr: rand(-.3, .3) });
  }
}
function ring(x, y, color, maxR = 220, life = 45, width = 6) { P.push({ type: 'ring', x, y, color, maxR, life, max: life, width }); }
function confetti(n = 120) {
  const colors = ['#ff7aa2', '#ffd76e', '#9ffcff', '#d59bff', '#7dffb0', '#ffffff'];
  for (let i = 0; i < n; i++) P.push({ type: 'confetti', x: rand(0, W), y: rand(-H * .3, -10), vx: rand(-1.5, 1.5), vy: rand(2, 5), life: rand(140, 220), max: 200, size: rand(5, 10), color: pick(colors), rot: rand(0, 6.28), vr: rand(-.2, .2), gravity: .04, drag: .995, flip: rand(0, 6.28) });
}
function drawStar(c, x, y, r, rot) {
  c.save(); c.translate(x, y); c.rotate(rot); c.beginPath();
  for (let i = 0; i < 8; i++) { const rr = i % 2 ? r * .28 : r, a = i * Math.PI / 4; c.lineTo(Math.cos(a) * rr, Math.sin(a) * rr); }
  c.closePath(); c.fill(); c.restore();
}
function paint(){
  fctx.clearRect(0, 0, W, H);
  for (let i = P.length - 1; i >= 0; i--) {
    const p = P[i]; p.life--;
    if (p.life <= 0) { P.splice(i, 1); continue; }
    const a = Math.min(1, p.life / p.max * 1.5);
    if (p.type === 'ring') {
      const k = 1 - p.life / p.max, r = p.maxR * (1 - Math.pow(1 - k, 3));
      fctx.globalCompositeOperation = 'lighter'; fctx.strokeStyle = p.color; fctx.globalAlpha = (1 - k) * .9;
      fctx.lineWidth = p.width * (1 - k) + .5; fctx.beginPath(); fctx.arc(p.x, p.y, r, 0, 6.28); fctx.stroke();
      continue;
    }
    p.vx *= p.drag; p.vy *= p.drag; p.vy += p.gravity; p.x += p.vx; p.y += p.vy; p.rot += p.vr;
    fctx.globalAlpha = a; fctx.fillStyle = p.color;
    if (p.type === 'confetti') {
      fctx.globalCompositeOperation = 'source-over'; p.flip += .15;
      fctx.save(); fctx.translate(p.x, p.y); fctx.rotate(p.rot); fctx.scale(1, Math.cos(p.flip)); fctx.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); fctx.restore();
    } else if (p.type === 'star') {
      fctx.globalCompositeOperation = 'lighter'; drawStar(fctx, p.x, p.y, p.size * (.6 + .4 * Math.sin(p.life * .3)), p.rot);
    } else {
      fctx.globalCompositeOperation = 'lighter';
      fctx.globalAlpha = a * .25; fctx.beginPath(); fctx.arc(p.x, p.y, p.size * 3, 0, 6.28); fctx.fill();
      fctx.globalAlpha = a; fctx.beginPath(); fctx.arc(p.x, p.y, p.size, 0, 6.28); fctx.fill();
    }
  }
  fctx.globalAlpha = 1; fctx.globalCompositeOperation = 'source-over';
  if(P.length) requestAnimationFrame(paint);
  else { fctx.clearRect(0,0,W,H); playing=false; }
}
export function referenceBurst(el,k,opening=false){
  if(matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  W=innerWidth; H=innerHeight;
  if(fx.width!==W || fx.height!==H){fx.width=W;fx.height=H;}
  const r=el.getBoundingClientRect(), x=r.left+r.width/2, y=r.top+r.height/2;
  const color=['#dfe5ec','#6cc2ff','#d59bff','#ffd76e','#ff7aa2','#9ffcff'][k];
  const colors=k===5 ? RAINBOW : ['#fff',color];
  if(opening || k>=2) ring(x,y,color,k>=3?Math.max(W,H)*.6:240,55,8);
  burst(x,y,{n:opening?90+k*30:[16,30,60,240,280,320][k],colors,speed:k>=3?15:7,size:2.6,life:75,gravity:.08});
  if(k>=3){ring(x,y,'#fff',300,40,6);burst(x,y,{n:30,colors,speed:8,size:6,life:80,type:'star',gravity:.02});}
  if(k>=4) confetti(k===5?220:120);
  if(!playing){playing=true;paint();}
}
