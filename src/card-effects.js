// Reveal choreography adapted from the reference: charge, escalating hints, flash, rings, starburst.
export const TIERS = ['N','R','SR','SSR','UR','LR'];
export const TIER_COLORS = ['#b8ccc3','#95c7ee','#b6a1e1','#ebce86','#eaa3bc','#a4eee1'];
let generation = 0;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export function resetEffects() { generation++; document.querySelectorAll('.reveal-particle,.reveal-ring,.reveal-flash').forEach(e=>e.remove()); document.querySelector('.scene')?.classList.remove('reveal-focus'); }
function center(el) { const r=el.getBoundingClientRect(); return [r.left+r.width/2,r.top+r.height/2]; }
function ring(el,color,size=300) { const [x,y]=center(el); const node=document.createElement('i');node.className='reveal-ring';node.style.cssText=`left:${x}px;top:${y}px;--fx-color:${color};--ring-size:${size}px`;document.body.append(node);setTimeout(()=>node.remove(),900); }
function particles(el,color,count,inward=false) { const [x,y]=center(el);for(let i=0;i<count;i++){const a=Math.random()*Math.PI*2,d=70+Math.random()*140;const node=document.createElement('i');node.className='reveal-particle'+(inward?' inward':'');node.style.cssText=`left:${x}px;top:${y}px;--dx:${Math.cos(a)*d}px;--dy:${Math.sin(a)*d}px;--fx-color:${i%4===0?'#f5f6de':color};--particle-size:${i%6===0?6:3}px;animation-delay:${Math.random()*.12}s`;document.body.append(node);setTimeout(()=>node.remove(),1100);}}
export async function chargeReveal(el,tier,onUpgrade) {
 const token=generation,k=TIERS.indexOf(tier);const valid=()=>generation===token&&el.isConnected;
 if(reduced()||k<1)return valid();
 const color=TIER_COLORS[k];const scene=document.querySelector('.scene');
 el.classList.add('fx-charging');el.style.setProperty('--tier-color',color);
 if(k>=3)scene?.classList.add('reveal-focus');
 let label=el.querySelector('.tier-charge-label');
 if(!label){label=document.createElement('span');label.className='tier-charge-label';el.append(label)}
 const duration=[0,130,380,1100,1500,2000][k];
 let current=k>=3?k-2:k;
 el.dataset.hint=TIERS[current];label.textContent=k>=3?`${TIERS[current]} · 能量汇聚`:tier;
 particles(el,TIER_COLORS[current],k>=3?22:8,true);
 if(k>=3){
  await wait(duration*.4);if(!valid())return false;
  while(current<k){current++;el.dataset.hint=TIERS[current];el.style.setProperty('--tier-color',TIER_COLORS[current]);label.textContent=`${TIERS[current]} · ${current===k?'品质觉醒':'升级中…'}`;ring(el,TIER_COLORS[current],180+current*22);particles(el,TIER_COLORS[current],12,true);onUpgrade?.(TIERS[current]);await wait(duration*.55/2);if(!valid())return false;}
 }else{await wait(duration);if(!valid())return false;}
 el.classList.remove('fx-charging');scene?.classList.remove('reveal-focus');
 if(k>=3){const [x,y]=center(el);const flash=document.createElement('i');flash.className='reveal-flash';flash.style.cssText=`--fx-color:${color};--flash-x:${x}px;--flash-y:${y}px`;document.body.append(flash);setTimeout(()=>flash.remove(),950);}
 ring(el,color,k>=3?Math.min(innerWidth,innerHeight)*.8:220);particles(el,color,[12,20,35,65,90,120][k]);label.textContent='';return valid();
}
export function bindDetailTilt(card) {
  card.addEventListener('pointermove', event => {
    if (reduced()) return;
    const bounds = card.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width;
    const y = (event.clientY - bounds.top) / bounds.height;
    card.style.transform = `perspective(900px) rotateX(${(.5-y)*18}deg) rotateY(${(x-.5)*22}deg)`;
    card.style.setProperty('--px', String(x * 100));
    card.style.setProperty('--py', String(y * 100));
  });
  card.addEventListener('pointerleave', () => {
    card.style.transform = '';
    card.style.removeProperty('--px');
    card.style.removeProperty('--py');
  });
}
