import { SFX, referenceBurst } from './reference-effects.js';
import { pronounce, stopPronunciation } from './pronunciation.js';
import { TIERS, TIER_COLORS, chargeReveal, resetEffects, bindDetailTilt } from './card-effects.js?v=5';
import { centerShelfPack, centerShelfPupils, api, escapeHTML, wordState, wordCard, initWordApp, refreshCollection, notify, requireLogin, buildCardMarkup, packCardThumb, faceDef, cardStatusLabel } from './word-api.js?v=61';
import { loadingProgress, preloadAssets, preloadDrawAssets, finishLoading } from './loading.js?v=2';
let CARD_POOL = [];
try { loadingProgress(2, '正在连接卡片世界'); await initWordApp(); CARD_POOL = wordState.words.map((word, index) => wordCard(word, index)); }
catch (error) { document.querySelector('#wordToast').hidden = false; document.querySelector('#wordToast').textContent = '无法连接卡片服务：' + error.message; throw error; }
import { PACK_BRAND, PACK_THEMES, RARITY_META, MASCOT_CONFIG } from './cards-config.js?v=4';
import { createSoundController } from './sound.js?v=3';

const $ = (sel) => document.querySelector(sel);
const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
const rand = (min, max) => min + Math.random() * (max - min);
const pickOne = (arr) => arr[Math.floor(Math.random() * arr.length)];

const stageEl = $('#stage');
const scene = $('#scene');
const pack = $('#pack');
const packAura = $('#packAura');
const tearFlap = $('#tearFlap');
const grabZone = $('#grabZone');
const groundShadow = $('#groundShadow');
const shakeBtn = $('#shakeBtn');
const flipAllBtn = $('#flipAllBtn');
const againBtn = $('#againBtn');
const muteBtn = $('#muteBtn');
const themeModeBtn = $('#themeModeBtn');
const gestureHint = $('#gestureHint');
const liveStatus = $('#liveStatus');
const lightJet = $('#lightJet');
const jetAnchor = $('#jetAnchor');
const confettiCanvas = $('#confettiCanvas');
const ctx2d = confettiCanvas.getContext('2d');

const binderBtn = $('#binderBtn');
const binderCountEl = $('#binderCount');
const pityBadge = $('#pityBadge');
const pityTextEl = $('#pityText');
const pityPips = [...pityBadge.querySelectorAll('.pity-pip')];
const luckBtn = $('#luckBtn');
const luckLabel = $('#luckLabel');
const pullBanner = $('#pullBanner');
const bannerKicker = $('#bannerKicker');
const bannerTitle = $('#bannerTitle');
const rareShareHint = $('#rareShareHint');
let sharedRarityRank = -1;
let shareHintDismissed = false;
$('#dismissRareShare').onclick = () => { rareShareHint.hidden = true; shareHintDismissed = true; };
function showRareShareHint(def) {
  const tier = TIERS.indexOf(def.rarity);
  if (tier < TIERS.indexOf('UR') || tier <= sharedRarityRank || shareHintDismissed) return;
  sharedRarityRank = tier;
  $('#rareShareTitle').textContent = `抽到${def.rarityName}卡「${def.word}」了！`;
  rareShareHint.hidden = false;
}

const binderModal = $('#binderModal');
const binderBackdrop = $('#binderBackdrop');
const binderGrid = $('#binderGrid');
const binderStatsText = $('#binderStatsText');
const closeBinderBtn = $('#closeBinderBtn');
const resetBinderBtn = $('#resetBinderBtn');

const pouchFaces = [...pack.querySelectorAll(':scope > .pouch-face')];
const bodyLip = $('#bodyLip');
const editionTag = $('#editionTag');
const mascotSlot = $('#mascotSlot');

// 初始化品牌文案
$('#backLogo').textContent = '寄语';
$('#tearLabel').textContent = PACK_BRAND.tearHint;
$('#footLeft').textContent = PACK_BRAND.footerLeft;
$('#footRight').textContent = PACK_BRAND.footerRight;
$('#microSpec').textContent = PACK_BRAND.microSpec;
$('#backBlurb').innerHTML = PACK_BRAND.backHeadline.replace(/\n/g, '<br>');
$('#backSpec').textContent = PACK_BRAND.backSpec;

const sound = createSoundController();
SFX.on = !sound.isMuted;
for (const gesture of ['pointerdown', 'keydown']) {
  window.addEventListener(gesture, () => { if (SFX.on) SFX.init(); }, {capture:true, passive:true});
}
muteBtn.setAttribute('aria-pressed', String(sound.isMuted));
muteBtn.addEventListener('click', () => {
  const nowMuted = sound.toggleMute();
  SFX.on = !nowMuted;
  if(SFX.master) SFX.master.gain.value = nowMuted ? 0 : .55;
  muteBtn.setAttribute('aria-pressed', String(nowMuted));
});

/* ---------- 舞台灯光主题切换（默认白昼展台） ---------- */
const LIGHT_STORAGE_KEY = 'smkt-pack-lighting-v2';
function applyStudioLight(mode) {
  const next = mode === 'day' ? 'day' : 'dark';
  document.documentElement.dataset.studioLight = next;
  themeModeBtn.setAttribute('aria-label', next === 'dark' ? '切换到白昼展台' : '切换到暗房聚光');
  try {
    localStorage.setItem(LIGHT_STORAGE_KEY, next);
  } catch {}
}
try {
  const savedLight = localStorage.getItem(LIGHT_STORAGE_KEY);
  applyStudioLight(savedLight === 'dark' ? 'dark' : 'day');
} catch {
  applyStudioLight('day');
}
themeModeBtn.addEventListener('click', () => {
  sound.call('click');
  const current = document.documentElement.dataset.studioLight;
  applyStudioLight(current === 'dark' ? 'day' : 'dark');
});

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const isCoarsePointer = window.matchMedia('(pointer: coarse)').matches;

/* ---------- 图鉴存档与保底状态（localStorage 持久化） ---------- */
const STORAGE_KEY = 'smkt-pack-binder-v2';
const PITY_THRESHOLD = 3; // 每 3 包必出 Ultra / Secret

const FOIL_VARIANTS = [
  { key: 'reverse', label: '逆闪异画' },
  { key: 'prism', label: '棱镜星尘' },
];

function loadBinderState() { return wordState.state; }

let binderState = loadBinderState();
let luckArmed = false;
let currentPackRoll = null; // { entries: [{ def, foilVariant }], isGodPack, maxRank, topRarity }
let bannerHideTimer = null;
let peekAuraTimer = null;

let newWordIDs = new Set();
function saveBinderState() {}
function recordCardUnlock(def) { updateHud(); return newWordIDs.has(String(def.id)); }

function updateHud() {
  const unlockedCount = Object.keys(binderState.owned).length;
  binderCountEl.textContent = `${unlockedCount} / ${CARD_POOL.length}`;
  binderBtn.style.setProperty('--binder-pct', `${Math.round((unlockedCount / CARD_POOL.length) * 100)}%`);

  pityTextEl.textContent = `已拆 ${binderState.packsOpened} 包`;
  pityBadge.classList.remove('pity-ready');
  pityPips.forEach((pip, i) => pip.classList.toggle('active', i < Math.min(3, unlockedCount)));
  luckLabel.textContent = wordState.book.name;
  luckBtn.disabled = true;

}

function showPullBanner(kicker, title, durationMs = 2900) {
  clearTimeout(bannerHideTimer);
  bannerKicker.textContent = kicker;
  bannerTitle.textContent = title;
  pullBanner.hidden = false;
  bannerHideTimer = setTimeout(() => {
    pullBanner.hidden = true;
  }, durationMs);
}

/* ---------- 抽卡权重与欧皇包生成器 ---------- */
function makeWordRoll(defs) {
  const entries = defs.map(def => ({ def, foilVariant: null }));
  const top = [...defs].sort((a,b) => RARITY_META[b.rarity].rank - RARITY_META[a.rarity].rank)[0];
  return { entries, isGodPack: false, maxRank: RARITY_META[top?.rarity || 'N'].rank, topRarity: top?.rarity || 'N' };
}
function generatePackRoll() { return makeWordRoll(CARD_POOL.slice(0,5)); }

/* ---------- 角色表情矢量生成 ---------- */
function eyeSvg() {
  return `<svg class="rig-pupil" viewBox="0 0 24 28" aria-hidden="true">
    <ellipse cx="12" cy="14" rx="9.5" ry="11.5" fill="#1b1417"/>
    <circle cx="8.5" cy="9.5" r="3.3" fill="#ffffff"/>
    <circle cx="15.5" cy="18.2" r="1.4" fill="#ffffff" fill-opacity="0.85"/>
  </svg>`;
}

function mouthSvg() {
  return `<svg viewBox="0 0 28 14" width="100%" height="100%" aria-hidden="true">
    <path d="M4 4.5 Q14 13 24 4.5" fill="none" stroke="#1b1417" stroke-width="3.2" stroke-linecap="round"/>
  </svg>`;
}

function joyOverlaySvg(rig) {
  const lx = rig.eyeLeft.x + rig.eyeLeft.size * 0.5;
  const ly = rig.eyeLeft.y + rig.eyeLeft.size * 0.55;
  const rx = rig.eyeRight.x + rig.eyeRight.size * 0.5;
  const ry = rig.eyeRight.y + rig.eyeRight.size * 0.55;
  const mx = rig.mouth.x + rig.mouth.width * 0.5;
  const my = rig.mouth.y + 1.5;
  const r = rig.eyeLeft.size * 0.48;
  return `<svg class="rig-joy" viewBox="0 0 100 100" aria-hidden="true">
    <ellipse cx="${(lx - r * 0.9).toFixed(1)}" cy="${(ly + r * 1.05).toFixed(1)}" rx="${(r * 0.85).toFixed(1)}" ry="${(r * 0.48).toFixed(1)}" fill="#ff6b8b" fill-opacity="0.45"/>
    <ellipse cx="${(rx + r * 0.9).toFixed(1)}" cy="${(ry + r * 1.05).toFixed(1)}" rx="${(r * 0.85).toFixed(1)}" ry="${(r * 0.48).toFixed(1)}" fill="#ff6b8b" fill-opacity="0.45"/>
    <path d="M${(lx - r).toFixed(1)} ${(ly + r * 0.2).toFixed(1)} Q${lx.toFixed(1)} ${(ly - r * 1.05).toFixed(1)} ${(lx + r).toFixed(1)} ${(ly + r * 0.2).toFixed(1)}" fill="none" stroke="#1b1417" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M${(rx - r).toFixed(1)} ${(ry + r * 0.2).toFixed(1)} Q${rx.toFixed(1)} ${(ry - r * 1.05).toFixed(1)} ${(rx + r).toFixed(1)} ${(ry + r * 0.2).toFixed(1)}" fill="none" stroke="#1b1417" stroke-width="2.4" stroke-linecap="round"/>
    <path d="M${(mx - 4.2).toFixed(1)} ${my.toFixed(1)} Q${mx.toFixed(1)} ${(my + 6.2).toFixed(1)} ${(mx + 4.2).toFixed(1)} ${my.toFixed(1)} Z" fill="#d9385a" stroke="#1b1417" stroke-width="1.8" stroke-linejoin="round"/>
  </svg>`;
}

function ouchOverlaySvg(rig) {
  const lx = rig.eyeLeft.x + rig.eyeLeft.size * 0.5;
  const ly = rig.eyeLeft.y + rig.eyeLeft.size * 0.55;
  const rx = rig.eyeRight.x + rig.eyeRight.size * 0.5;
  const ry = rig.eyeRight.y + rig.eyeRight.size * 0.55;
  const mx = rig.mouth.x + rig.mouth.width * 0.5;
  const my = rig.mouth.y + 2.2;
  const s = rig.eyeLeft.size * 0.46;
  return `<svg class="rig-ouch" viewBox="0 0 100 100" aria-hidden="true">
    <path d="M${(lx - s).toFixed(1)} ${(ly - s * 0.75).toFixed(1)} L${(lx + s * 0.85).toFixed(1)} ${ly.toFixed(1)} L${(lx - s).toFixed(1)} ${(ly + s * 0.75).toFixed(1)}" fill="none" stroke="#1b1417" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M${(rx + s).toFixed(1)} ${(ry - s * 0.75).toFixed(1)} L${(rx - s * 0.85).toFixed(1)} ${ry.toFixed(1)} L${(rx + s).toFixed(1)} ${(ry + s * 0.75).toFixed(1)}" fill="none" stroke="#1b1417" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"/>
    <path d="M${(mx - 4.6).toFixed(1)} ${(my + 1.2).toFixed(1)} Q${(mx - 2.3).toFixed(1)} ${(my - 1.6).toFixed(1)} ${mx.toFixed(1)} ${(my + 1.2).toFixed(1)} T${(mx + 4.6).toFixed(1)} ${(my + 1.2).toFixed(1)}" fill="none" stroke="#1b1417" stroke-width="2.2" stroke-linecap="round"/>
  </svg>
  <svg class="rig-sweat" style="left:${rig.sweat.x}%;top:${rig.sweat.y}%;width:${rig.sweat.width}%" viewBox="0 0 20 28" aria-hidden="true">
    <path d="M10 1 C10 1 18 12 18 18.5 A8 8 0 1 1 2 18.5 C2 12 10 1 10 1 Z" fill="#5ce1ff" stroke="#1b6ca8" stroke-width="1.4"/>
    <ellipse cx="7.2" cy="17" rx="2" ry="3.2" fill="#ffffff" fill-opacity="0.8"/>
  </svg>`;
}

function buildRigMarkup(rig, { withShadow = false, withOuch = false, withJoy = false } = {}) {
  const shadow = withShadow ? `<img class="char-drop-shadow" src="${rig.image}" alt="">` : '';
  const body = `<img class="char-body" src="${rig.image}" alt="">`;
  if (rig.rigged === false) return shadow + body;

  const eyeL = `<i class="rig-eye" style="left:${rig.eyeLeft.x}%;top:${rig.eyeLeft.y}%;width:${rig.eyeLeft.size}%">${eyeSvg()}</i>`;
  const eyeR = `<i class="rig-eye" style="left:${rig.eyeRight.x}%;top:${rig.eyeRight.y}%;width:${rig.eyeRight.size}%">${eyeSvg()}</i>`;
  const mouth = `<i class="rig-mouth" style="left:${rig.mouth.x}%;top:${rig.mouth.y}%;width:${rig.mouth.width}%">${mouthSvg()}</i>`;
  const joy = withJoy ? joyOverlaySvg(rig) : '';
  const ouch = withOuch ? ouchOverlaySvg(rig) : '';
  return shadow + body + eyeL + eyeR + mouth + joy + ouch;
}

function triggerBlink(eyeElements, count = 1) {
  for (const el of eyeElements) {
    el.animate(
      [{ scale: '1 1' }, { scale: '1 0.08' }, { scale: '1 1' }],
      { duration: 165, iterations: count, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' }
    );
  }
}

// 装配封面吉祥物并预解码全部贴图
let packEyes = [], packPupils = [];
function syncBookMascot() {
 const config = wordState.book.animation;
 if (!config) throw new Error('词库缺少动画素材');
 mascotSlot.innerHTML = `<div class="book-mascot-rig">${buildRigMarkup(config,{withShadow:true,withOuch:true})}</div>`;
 mascotSlot.dataset.motion = config.motion === 'orbit' ? 'orbit' : 'float';
 mascotSlot.style.setProperty('--mascot-duration', `${Math.max(2,Math.min(10,Number(config.duration)||4))}s`);
 mascotSlot.setAttribute('aria-label', config.name);
 packEyes = [...mascotSlot.querySelectorAll('.rig-eye')];
 packPupils = [...mascotSlot.querySelectorAll('.rig-pupil')];
}
syncBookMascot();

await preloadAssets(wordState, MASCOT_CONFIG.image);

/* ---------- 阻尼弹簧求解器 ---------- */
class SpringValue {
  constructor(initial = 0, response = 0.5, bounce = 0) {
    this.x = initial;
    this.to = initial;
    this.v = 0;
    this.configure(response, bounce);
  }
  configure(response, bounce = 0) {
    const omega = (2 * Math.PI) / response;
    this.k = omega * omega;
    this.c = (4 * Math.PI * (1 - bounce)) / response;
    return this;
  }
  step(dt) {
    this.v += (this.k * (this.to - this.x) - this.c * this.v) * dt;
    this.x += this.v * dt;
  }
}

function createSpringGroup(initObj, response, bounce) {
  const out = {};
  for (const [k, val] of Object.entries(initObj)) {
    out[k] = new SpringValue(val, response, bounce);
  }
  return out;
}

/* ---------- 袋身圆润侧边切片 ---------- */
const polyFromPoints = (pts) => `polygon(${pts.map(([x, y]) => `${(+x).toFixed(2)}% ${(+y).toFixed(2)}%`).join(',')})`;
const mirrorPointsX = (pts) => pts.map(([x, y]) => [100 - x, y]);

const gussetSlices = [];
for (const sideSign of [-1, 1]) {
  for (const angleDeg of [80, 60, 40, 20, 0, -20, -40, -60, -80]) {
    const rad = (angleDeg * Math.PI) / 180;
    const depthRatio = (1 - Math.sin(rad)) / 2;
    const baseW = 4;
    const bulgeW = 5 * Math.cos(rad);
    const el = document.createElement('i');
    const curve = Array.from({ length: 13 }, (_, i) => [
      ((baseW + bulgeW * Math.pow(Math.sin((Math.PI * i) / 12), 0.8)) / (baseW + bulgeW)) * 100,
      (i / 12) * 100,
    ]);
    const shape = [[0, 0], ...curve, [0, 100]];
    const mixTone = sideSign > 0 ? `#000 ${(10 + depthRatio * 40).toFixed(0)}%` : `#fff ${(45 * (1 - depthRatio)).toFixed(0)}%`;
    const topInset = 11.5 + depthRatio * 13;

    el.className = 'gusset-slice';
    el.style.cssText =
      `${sideSign > 0 ? 'left' : 'right'}:calc(50% + var(--pack-w)*0.476 - ${baseW}px);` +
      `width:${(baseW + bulgeW).toFixed(2)}px;` +
      `top:${topInset.toFixed(2)}%;bottom:${topInset.toFixed(2)}%;` +
      `transform:translateZ(calc(var(--pack-depth)*${(Math.sin(rad) / 2).toFixed(3)}));` +
      `clip-path:${polyFromPoints(sideSign > 0 ? shape : mirrorPointsX(shape))};` +
      `background:color-mix(in srgb, var(--pack-color), ${mixTone});`;

    pack.insertBefore(el, tearFlap);
    gussetSlices.push({ el, sideSign, defaultTop: topInset });
  }
}

/* ---------- 封口随机反光折痕与底部褶皱阴影 ---------- */
const inlineSvgUrl = (inner) =>
  `url("data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'>${inner}</svg>")`;

function randomizeFoilShading(styleTarget) {
  const fmt = (n) => n.toFixed(2);
  let streaks = '';
  for (let x = 0; x < 100; ) {
    const w = rand(0.5, 2.5);
    streaks += `<rect x='${fmt(x)}' y='6.8' width='${fmt(w)}' height='${fmt(rand(3.2, 8.4))}' fill='url(%23g)' fill-opacity='${fmt(rand(0.08, 0.42))}'/>`;
    x += w + rand(0, 1.4);
  }
  let foldPath = 'M0 93.2V91.6';
  for (let x = 0; x < 100; ) {
    const w = rand(2.5, 6.8);
    const peak = x + w * rand(0.35, 0.65);
    x = Math.min(100, x + w);
    foldPath += `Q${fmt(peak)} ${fmt(rand(86.6, 90.0))} ${fmt(x)} ${fmt(rand(91.1, 91.7))}`;
  }

  styleTarget.setProperty(
    '--foil-shine',
    inlineSvgUrl(
      `<linearGradient id='g' x2='0' y2='1'><stop stop-color='%23fff' stop-opacity='.72'/><stop offset='1' stop-color='%23fff' stop-opacity='0'/></linearGradient>` +
      `<filter id='b'><feGaussianBlur stdDeviation='.28 .5'/></filter><g filter='url(%23b)'>${streaks}</g>`
    )
  );
  styleTarget.setProperty(
    '--foil-shade',
    inlineSvgUrl(`<filter id='b'><feGaussianBlur stdDeviation='.35 .24'/></filter><path d='${foldPath}V93.2Z' fill-opacity='.11' filter='url(%23b)'/>`)
  );
}

/* ---------- 96 段可偏折锯齿撕裂几何 + 12 段卷曲封条 ---------- */
const TEAR_BASE_Y = 10.6;
const TEAR_SEGMENTS = 96;
const STRIP_SLICES = isCoarsePointer ? 8 : 12;
const TEAR_MIN_Y = 8.0;
const TEAR_MAX_Y = 19.5;

const stripSegments = Array.from({ length: STRIP_SLICES }, () => {
  const el = document.createElement('div');
  el.className = 'strip-segment';
  el.hidden = true;
  el.innerHTML =
    `<div class="pouch-face front"><span class="tear-label">${PACK_BRAND.tearHint}</span><i class="foil-lip"></i><i class="curl-shade"></i></div>` +
    `<div class="pouch-face foil-lining"><i class="curl-shade"></i></div>`;
  tearFlap.append(el);
  const [frontEl, liningEl] = el.children;
  return {
    el,
    frontEl,
    liningEl,
    lipEl: frontEl.querySelector('.foil-lip'),
    frontShade: frontEl.querySelector('.curl-shade'),
    backShade: liningEl.querySelector('.curl-shade'),
    locked: false,
  };
});

let tearVertices = [];
let curlTightness = 1;

function applyVertexBend(vert, bendOffset) {
  vert[5] = bendOffset;
  vert[1] = clamp(vert[2] + bendOffset, TEAR_MIN_Y, TEAR_MAX_Y) + vert[3];
}

function generateTearLine() {
  curlTightness = rand(0.7, 1.38);
  const slope = rand(-7.0, 7.0);
  const arch = rand(-2.8, 2.8);
  const waveFreq = rand(1.6, 3.4);
  const wavePhase = rand(0, Math.PI * 2);
  const waveAmp = rand(0.3, 1.05);
  const startY = rand(10.6, 13.8);
  let drift = 0;

  tearVertices = Array.from({ length: TEAR_SEGMENTS + 1 }, (_, i) => {
    const x = (i / TEAR_SEGMENTS) * 100;
    const normX = x / 50 - 1;
    drift = clamp(drift + rand(-0.24, 0.24) + (Math.random() < 0.05 ? rand(-1.4, 1.4) : 0), -2.1, 2.1);
    const px = i > 0 && i < TEAR_SEGMENTS ? x + rand(-0.28, 0.28) : x;
    const baseY = startY + slope * normX + arch * (1 - normX * normX) + waveAmp * Math.sin(normX * waveFreq * Math.PI + wavePhase) + drift;
    const microTooth = rand(-0.4, 0.4) + (Math.random() < 0.14 ? rand(-1.15, 1.15) : 0);
    const lipWidth = Math.random() < 0.12 ? rand(1.2, 2.05) : rand(0.36, 1.08);
    const v = [px, 0, baseY, microTooth, lipWidth, 0];
    applyVertexBend(v, 0);
    return v;
  });
}

function tearYAt(xPercent) {
  const f = (clamp(xPercent, 0, 100) / 100) * TEAR_SEGMENTS;
  const idx = Math.min(TEAR_SEGMENTS - 1, Math.floor(f));
  return tearVertices[idx][1] + (tearVertices[idx + 1][1] - tearVertices[idx][1]) * (f - idx);
}

function steerRemainingTear(steerSlope, progress, dir) {
  const pivotIdx = clamp(Math.round((dir > 0 ? progress : 1 - progress) * TEAR_SEGMENTS), 0, TEAR_SEGMENTS);
  for (let i = pivotIdx + dir; i >= 0 && i <= TEAR_SEGMENTS; i += dir) {
    const dist = (Math.abs(i - pivotIdx) * 100) / TEAR_SEGMENTS;
    applyVertexBend(tearVertices[i], tearVertices[pivotIdx][5] + steerSlope * dist);
  }
}

const buildLipBand = (pts, dirSign) => [
  ...pts,
  ...pts.slice().reverse().map((q) => [q[0], q[1] + dirSign * q[4]]),
];

/* ---------- 舞台状态变量 ---------- */
const packPose = createSpringGroup({ x: 0, y: 0, rx: 0, ry: 0, rz: 0 }, 0.7, 0.28);
const pupilOffset = createSpringGroup({ x: 0, y: 0 }, 0.18, 0.3);
const tearState = {
  p: new SpringValue(0, 0.1),
  zAngle: new SpringValue(0, 0.28, 0.35),
  xAngle: new SpringValue(0, 0.3, 0.2),
  dir: 1,
  prevP: 0,
};
const squeezeSpring = new SpringValue(0, 0.3, 0.45);
const jetGlowSpring = new SpringValue(0, 0.5);

const pointer = {
  x: window.innerWidth / 2,
  y: window.innerHeight / 2,
  prevX: window.innerWidth / 2,
  inside: false,
  down: false,
  isTouch: false,
  tapped: false,
};

let stageState = 'enter';
let currentTheme = null;
let enterTimer = null;
let dragSession = null;
let didDragMove = false;
let openedByKeyboard = false;
let packFall = null;
let stripFlight = null;
let jetAnchorFrozen = { y: 0, rx: 0, ry: 0, rz: 0, sq: 0 };
let cards = [];
let zoomedCard = null;
let showcaseCard = null;
let confettiBits = [];
let sparkParticles = [];
let shockRings = [];
let confettiDirty = false;
let clockSec = 0;
let lastFrameMs = performance.now();
let openedAtSec = 0;
let dealStartedAt = 0;
let chargeStep = 1;
let dealDelay = .85;
let nextBlinkSec = 2.4;
let nextIdleNudgeSec = 5.0;
let lastShakeAtSec = -2;
let pointerShakeEnergy = 0;
let sparkCarry = 0;
let packWidth = 280;
let packHeight = 406;

function measureStage() {
  packWidth = pack.offsetWidth || 280;
  packHeight = pack.offsetHeight || 406;
  const dpr = Math.min(isCoarsePointer ? 1.5 : 2, window.devicePixelRatio || 1);
  confettiCanvas.width = Math.floor(window.innerWidth * dpr);
  confettiCanvas.height = Math.floor(window.innerHeight * dpr);
}

function updateTearClips(p) {
  const d = tearState.dir;
  const tipX = d > 0 ? p * 100 : 100 - p * 100;
  const tipY = tearYAt(tipX);
  const tipVert = [tipX, tipY, 0, 0, 0];

  const tornPart = tearVertices.filter(([x]) => (d > 0 ? x < tipX : x > tipX));
  const bodyPoly =
    d > 0
      ? [[tipX, 0], [100, 0], [100, 100], [0, 100], ...tornPart, [tipX, tipY]]
      : [[0, 0], [tipX, 0], [tipX, tipY], ...tornPart, [100, 100], [0, 100]];

  pouchFaces[0].style.clipPath = polyFromPoints(bodyPoly);
  pouchFaces[1].style.clipPath = polyFromPoints(mirrorPointsX(bodyPoly));
  bodyLip.style.clipPath = polyFromPoints(buildLipBand(d > 0 ? [...tornPart, tipVert] : [tipVert, ...tornPart], 1));

  for (const g of gussetSlices) {
    const edgeX = g.sideSign > 0 ? 100 : 0;
    if (d > 0 ? edgeX <= tipX : edgeX >= tipX) {
      g.el.style.top = Math.max(g.defaultTop, tearYAt(edgeX) + 1.4).toFixed(2) + '%';
    }
  }

  tearFlap.style.transformOrigin = `${tipX}% ${tipY}%`;
  const sliceW = 100 / STRIP_SLICES;
  const seamOverlap = 0.25;

  stripSegments.forEach((seg, idx) => {
    const lo = d > 0 ? idx * sliceW : Math.max(idx * sliceW, tipX);
    const hi = d > 0 ? Math.min((idx + 1) * sliceW, tipX) : (idx + 1) * sliceW;
    if (hi <= lo) {
      seg.el.hidden = true;
      return;
    }
    seg.el.hidden = false;
    if (!seg.locked) {
      const leftEdge = d < 0 && lo === tipX ? lo : Math.max(0, lo - seamOverlap);
      const rightEdge = d > 0 && hi === tipX ? hi : Math.min(100, hi + seamOverlap);
      const span = [
        [leftEdge, tearYAt(leftEdge), 0, 0, 0.8],
        ...tearVertices.filter((q) => q[0] > leftEdge && q[0] < rightEdge),
        [rightEdge, tearYAt(rightEdge), 0, 0, 0.8],
      ];
      const flapPoly = [[leftEdge, 0], [rightEdge, 0], ...span.slice().reverse()];
      seg.frontEl.style.clipPath = polyFromPoints(flapPoly);
      seg.liningEl.style.clipPath = polyFromPoints(mirrorPointsX(flapPoly));
      seg.lipEl.style.clipPath = polyFromPoints(buildLipBand(span, -1));
      seg.locked = d > 0 ? hi < tipX || tipX >= 100 : lo > tipX || tipX <= 0;
    }
  });

  const activeSlice = clamp(Math.floor((d > 0 ? tipX - 1e-6 : tipX) / sliceW), 0, STRIP_SLICES - 1);
  const curlBase = (2.6 + 2.6 * p) * curlTightness;
  const flutter = Math.min(1, Math.abs(tearState.p.v) * 0.4) * 1.6;
  let matrixChain = '';
  let totalAngle = 0;

  for (let n = 0, k = activeSlice; k >= 0 && k < STRIP_SLICES; n++, k -= d) {
    const hingePx = (((n ? (d > 0 ? k + 1 : k) * sliceW : tipX) / 100) * packWidth).toFixed(2);
    const degY = d * (curlBase * (0.4 + 0.3 * n) + Math.sin(clockSec * 16 + n * 0.9) * flutter);
    const degZ = (d * 0.9 * n) / 4;
    totalAngle += degY;
    matrixChain += `translateX(${hingePx}px) rotateY(${degY.toFixed(2)}deg) rotateZ(${degZ.toFixed(2)}deg) translateX(-${hingePx}px) `;

    const seg = stripSegments[k];
    seg.el.style.transform = matrixChain;
    seg.frontShade.style.opacity = Math.min(0.5, Math.abs(totalAngle) / 200).toFixed(2);
    seg.backShade.style.opacity = Math.max(0, 0.34 - Math.abs(totalAngle) / 420).toFixed(2);
  }
}

/* ---------- 袋口 32 道矢量彩虹流光 ---------- */
const RAINBOW_PALETTE = ['#ff3d6e', '#ff8a3d', '#ffd34d', '#4fd9a0', '#4fb2ff', '#8b6cff', '#ff5cc8'];
const RIBBON_COUNT = 32;
const JET_ORIGIN_Y = 107.5;
const JET_SPAN = 1500;
const JET_TIP = 36;
const JET_STEP = isCoarsePointer ? 3.5 : 2.5;

let jetEdges = [];
let jetRibbons = [];
let jetMotes = [];
let bandPaths = [];
let seamPaths = [];
let fadeStops = [];
let jetReach = 0;
let jetDrained = false;
let jetStartY = 62.5;
let jetRadius0 = 45;

const lightenHex = (hex, ratio) =>
  '#' +
  [1, 3, 5]
    .map((i) => Math.round(parseInt(hex.slice(i, i + 2), 16) * (1 - ratio) + 255 * ratio).toString(16).padStart(2, '0'))
    .join('');

function initLightJet() {
  const colorOffset = Math.floor(rand(0, 7));
  const unit = packWidth / 100;
  jetStartY = 62.5 + (((TEAR_MAX_Y - TEAR_BASE_Y) / 100) * packHeight) / unit;
  jetRadius0 = JET_ORIGIN_Y - jetStartY;

  jetEdges = Array.from({ length: RIBBON_COUNT + 1 }, (_, j) => {
    const ox = 3 + (94 * j) / RIBBON_COUNT;
    const x = 50 + ((ox - 50) * jetRadius0) / 45;
    const angle = Math.atan2(x - 50, jetRadius0) + rand(-0.012, 0.012);
    return { ox, x, ux: Math.sin(angle), uy: -Math.cos(angle), phase: j * 0.35 + rand(-0.1, 0.1), r: Math.hypot(x - 50, jetRadius0) };
  });

  jetRibbons = Array.from({ length: RIBBON_COUNT }, (_, j) => {
    const r = (jetEdges[j].r + jetEdges[j + 1].r) / 2;
    return {
      midX: (jetEdges[j].ox + jetEdges[j + 1].ox) / 2,
      gradX: (jetEdges[j].x + jetEdges[j + 1].x) / 2,
      r,
      maxLen: 0,
      color: RAINBOW_PALETTE[(j + colorOffset) % 7],
      active: false,
      len: 0,
      growth: new SpringValue(0, 0.4, prefersReducedMotion ? 0 : 0.3),
    };
  });

  lightJet.innerHTML = `<defs>
    <radialGradient id="jetMote"><stop offset=".2" stop-color="#fff"/><stop offset=".45" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    ${jetRibbons
      .map((b, j) => {
        const ux = (jetEdges[j].ux + jetEdges[j + 1].ux) / 2;
        const uy = (jetEdges[j].uy + jetEdges[j + 1].uy) / 2;
        const hotDist = 26 + jetStartY - 62.5;
        return `<linearGradient id="jb${j}" gradientUnits="userSpaceOnUse" x1="${b.gradX.toFixed(2)}" y1="${jetStartY}" x2="${(b.gradX + ux * hotDist).toFixed(2)}" y2="${(jetStartY + uy * hotDist).toFixed(2)}"><stop stop-color="${lightenHex(b.color, 0.7)}"/><stop offset="1" stop-color="${b.color}"/></linearGradient>`;
      })
      .join('')}
    <radialGradient id="jetFadeGrad" gradientUnits="userSpaceOnUse" cx="50" cy="${jetStartY + jetRadius0}" r="${JET_SPAN}">
      <stop stop-color="#fff" stop-opacity="0"/><stop stop-color="#fff"/><stop stop-color="#fff"/><stop stop-color="#fff" stop-opacity="0"/>
    </radialGradient>
    <mask id="jetFadeMask" maskUnits="userSpaceOnUse"><rect fill="url(#jetFadeGrad)"/></mask>
    <filter id="jetBloom" filterUnits="userSpaceOnUse"><feGaussianBlur stdDeviation="2.4"/><feMerge><feMergeNode/><feMergeNode in="SourceGraphic"/></feMerge></filter>
  </defs>
  <g${isCoarsePointer ? '' : ' filter="url(#jetBloom)"'}>
    <g${isCoarsePointer ? '' : ' mask="url(#jetFadeMask)"'}>
      ${jetRibbons.map((_, j) => `<path class="jet-band" fill="url(#jb${j})"/>`).join('')}
      ${isCoarsePointer ? '' : `<g fill="none" stroke="#fff" stroke-opacity=".68" stroke-width=".4">${'<path class="jet-seam"/>'.repeat(RIBBON_COUNT + 1)}</g>`}
      ${'<circle class="jet-spark" fill="url(#jetMote)"/>'.repeat(10)}
    </g>
  </g>`;

  bandPaths = [...lightJet.querySelectorAll('.jet-band')];
  seamPaths = [...lightJet.querySelectorAll('.jet-seam')];
  fadeStops = [...lightJet.querySelectorAll('#jetFadeGrad stop')];
  jetMotes = [...lightJet.querySelectorAll('.jet-spark')].map((el) => ({
    el,
    bandIdx: -1,
    u: Math.random(),
    v: rand(0.2, 0.8),
    speed: rand(0.3, 0.5),
    radius: rand(1.6, 3.0),
  }));

  fitLightJetBounds();
}

function fitLightJetBounds() {
  const unit = packWidth / 100;
  const topRoom = 2.5 + (window.innerHeight / 2 - packHeight * (0.5 - TEAR_BASE_Y / 100)) / unit;
  const halfSpanW = Math.min(window.innerWidth / 2 / unit, topRoom * 1.2 + 60) + 20;
  jetReach = prefersReducedMotion ? 45 + topRoom * 0.6 : (45 + topRoom) * Math.hypot(47 / 45, 1) + JET_TIP + 20;
  for (const b of jetRibbons) b.maxLen = jetReach - b.r;

  const bbox = { x: 50 - halfSpanW, y: 32.5 - topRoom, width: 2 * halfSpanW, height: topRoom + 60 };
  for (const el of lightJet.querySelectorAll('#jetFadeMask, #jetFadeMask rect, #jetBloom')) {
    for (const [k, val] of Object.entries(bbox)) el.setAttribute(k, val.toFixed(1));
  }
}

function stepLightJet(dt) {
  const animT = prefersReducedMotion ? 0 : clockSec;
  const tipX = tearState.dir > 0 ? tearState.p.x * 100 : 100 - tearState.p.x * 100;
  const sway = Math.sin(animT * 0.9) * 1.5;
  const released = !prefersReducedMotion && (stageState === 'open' || stageState === 'spread');
  const elapsed = clockSec - openedAtSec;
  const unit = packWidth / 100;
  const rzRad = (jetAnchorFrozen.rz * Math.PI) / 180;
  const screenRoof = 60 + ((-window.innerHeight / 2 - jetAnchorFrozen.y) / Math.cos(rzRad) + packHeight * (0.5 - TEAR_BASE_Y / 100)) / unit;

  const fullThrow = ((jetStartY + jetRadius0 - screenRoof) * jetRibbons[0].r) / jetRadius0 + JET_TIP + 20;
  const farDist = released ? jetReach + (fullThrow - jetReach) * (1 - Math.pow(1 - Math.min(1, elapsed / 0.5), 2)) : jetReach;
  const tailDist = jetRadius0 - 5 + (released ? (fullThrow + 21 - jetRadius0) * Math.pow(clamp((elapsed - 0.35) / 0.55, 0, 1), 2) : 0);
  const waveCarry = released ? (45 * elapsed * elapsed) / (elapsed + 0.25) : 0;

  for (const b of jetRibbons) {
    if (stageState === 'idle' && tearState.p.x > 0 && (tearState.dir > 0 ? b.midX < tipX : b.midX > tipX)) {
      b.active = true;
    }
    b.growth.to = b.active ? 1 : 0;
    b.len = b.maxLen * Math.max(0, b.growth.x) + farDist - jetReach;
  }

  if (!isCoarsePointer) {
    [tailDist - 16, tailDist, farDist - JET_TIP, farDist].forEach((val, idx) => {
      fadeStops[idx]?.setAttribute('offset', clamp(Math.min(val, farDist) / JET_SPAN, 0, 1).toFixed(4));
    });
  }

  const pointAlongEdge = (edgeIdx, dist) => {
    const e = jetEdges[edgeIdx];
    const k = Math.min(1, dist / 90);
    const wave = (0.4 + 2 * k) * Math.sin(((dist - waveCarry) / 22 - animT * 1.4) * Math.PI * 2 + e.phase) + sway * k;
    return [e.x + e.ux * dist - e.uy * wave, jetStartY + e.uy * dist + e.ux * wave];
  };

  const leadPad = isCoarsePointer ? 0 : 20;
  const maxSide = window.innerWidth / 2 / unit + 14;
  const snap = (n) => Math.round(n * 20) / 20;

  const sampledEdges = jetEdges.map((e, j) => {
    const stopLimit = Math.min((jetStartY - screenRoof) / -e.uy, (maxSide - Math.abs(e.x - 50)) / Math.abs(e.ux)) + 24;
    const len = Math.min(Math.max(jetRibbons[j - 1]?.len || 0, jetRibbons[j]?.len || 0), stopLimit);
    const iStart = Math.max(0, Math.floor((tailDist - leadPad - e.r) / JET_STEP));
    const pts = [];
    if (len > iStart * JET_STEP) {
      for (let i = iStart; ; i++) {
        const d = Math.min(i * JET_STEP, len);
        const [px, py] = pointAlongEdge(j, d);
        pts.push(`${snap(px)} ${snap(py)}`);
        if (d >= len) break;
      }
    }
    return { iStart, pts };
  });

  const slicePts = (edgeObj, len) => edgeObj.pts.slice(0, Math.max(0, Math.ceil(len / JET_STEP) - edgeObj.iStart + 1));

  jetRibbons.forEach((b, j) => {
    const leftPts = slicePts(sampledEdges[j], b.len);
    const rightPts = slicePts(sampledEdges[j + 1], b.len);
    bandPaths[j].setAttribute('d', leftPts.length > 1 && rightPts.length > 1 ? `M${leftPts.join('L')}L${rightPts.slice().reverse().join('L')}Z` : '');
  });

  seamPaths.forEach((el, j) => {
    el.setAttribute('d', sampledEdges[j].pts.length > 1 ? `M${sampledEdges[j].pts.join('L')}` : '');
  });

  jetDrained = released && elapsed > 0.92;

  const activeIndices = jetRibbons.flatMap((b, j) => (b.active ? [j] : []));
  for (const m of jetMotes) {
    if (!prefersReducedMotion) m.u += dt * m.speed;
    if (m.u > 1 || !jetRibbons[m.bandIdx]?.active) {
      if (m.u > 1) m.u -= 1;
      if (!activeIndices.length) {
        m.el.setAttribute('opacity', '0');
        continue;
      }
      m.bandIdx = activeIndices[Math.floor(rand(0, activeIndices.length))];
    }
    const len = jetRibbons[m.bandIdx].len;
    const d0 = Math.max(0, tailDist - jetEdges[m.bandIdx].r);
    const dist = d0 + m.u * (len - d0);
    const [x1, y1] = pointAlongEdge(m.bandIdx, dist);
    const [x2, y2] = pointAlongEdge(m.bandIdx + 1, dist);
    m.el.setAttribute('cx', (x1 + (x2 - x1) * m.v).toFixed(2));
    m.el.setAttribute('cy', (y1 + (y2 - y1) * m.v).toFixed(2));
    m.el.setAttribute('r', (m.radius * (0.6 + m.u * 0.7)).toFixed(2));
    m.el.setAttribute('opacity', (Math.sin(Math.PI * m.u) * Math.min(1, len / 20)).toFixed(2));
  }
}

/* ---------- Canvas 2D 纸屑、撕口火花与翻牌冲击波 ---------- */
const CONFETTI_SHAPES = [new Path2D(), new Path2D(), new Path2D('M0-6 1.3-1.3 6 0 1.3 1.3 0 6-1.3 1.3-6 0-1.3-1.3Z')];
CONFETTI_SHAPES[0].arc(0, 0, 4.4, 0, Math.PI * 2);
CONFETTI_SHAPES[1].roundRect(-3.4, -6, 6.8, 12, 2);

const STAR_SPARK_PATH = new Path2D('M0-7 1.4-1.4 7 0 1.4 1.4 0 7-1.4 1.4-7 0-1.4-1.4Z');

function stageToScreen(x, y, z = 0) {
  const persp = 1400 / Math.max(200, 1400 - z);
  return [
    window.innerWidth / 2 + x * persp,
    window.innerHeight * 0.4 + (window.innerHeight * 0.1 + y) * persp,
    persp,
  ];
}

function preloadConfettiPool(isGodPack = false) {
  confettiBits = [];
  const count = isCoarsePointer ? 120 : isGodPack ? 260 : 210;
  const colors = isGodPack
    ? ['#ffd454', '#fff4b8', '#ff66dc', '#5ce6ff', '#a288ff', '#ffffff']
    : [...RAINBOW_PALETTE, '#ffffff'];
  for (let i = 0; i < count; i++) {
    confettiBits.push({ shapeIdx: i % 3, color: colors[i % colors.length] });
  }
}

function packLocalToStage(lx, ly, lz) {
  const deg = Math.PI / 180;
  const cx = Math.cos(packPose.rx.x * deg), sx = Math.sin(packPose.rx.x * deg);
  const cy = Math.cos(packPose.ry.x * deg), sy = Math.sin(packPose.ry.x * deg);
  const cz = Math.cos(packPose.rz.x * deg), sz = Math.sin(packPose.rz.x * deg);
  const x0 = ((lx - 50) / 100) * packWidth;
  const y0 = ((ly - 50) / 100) * packHeight;
  const x1 = x0 * cz - y0 * sz;
  const y1 = x0 * sz + y0 * cz;
  const x2 = x1 * cy + lz * sy;
  const z2 = -x1 * sy + lz * cy;
  return [x2 + packPose.x.x, y1 * cx - z2 * sx + packPose.y.x + (packFall ? packFall.y : 0), y1 * sx + z2 * cx];
}

function launchConfetti() {
  confettiBits.forEach((bit, i) => {
    if (bit.age !== undefined) return;
    const lx = rand(6, 94);
    const termVel = 260 + 400 * Math.pow(Math.random(), 1.5);
    Object.assign(bit, {
      insidePouch: true,
      lx,
      ly: tearYAt(lx) + rand(1, 16),
      lz: rand(4.5, 7.0),
      upSpeed: rand(900, 2550),
      spreadAngle: ((lx - 50) / 50 + rand(-0.5, 0.5)) * clamp(window.innerWidth / 1000, 0.5, 1),
      burstSpeed: rand(520, 2650),
      rot: rand(0, 360),
      spin: rand(-700, 700),
      dragCoeff: 2600 / (termVel * termVel),
      flutterAmp: rand(900, 2500),
      driftX: Math.sign(lx - 50) * rand(-180, 880),
      scale: rand(0.9, 1.85),
      phase: rand(0, Math.PI * 2),
      age: i < 48 ? 0 : -rand(0, 0.22),
      x: 0,
      y: 0,
      z: 0,
    });
  });
}

function emitScreenSparks(sx, sy, { count = 12, colors = ['#ffffff'], speedMin = 120, speedMax = 420, gravity = 680, lifeMin = 0.28, lifeMax = 0.62, scaleMin = 0.55, scaleMax = 1.25 } = {}) {
  if (prefersReducedMotion) return;
  for (let i = 0; i < count; i++) {
    const ang = rand(0, Math.PI * 2);
    const spd = rand(speedMin, speedMax);
    sparkParticles.push({
      x: sx,
      y: sy,
      vx: Math.cos(ang) * spd,
      vy: Math.sin(ang) * spd - rand(20, 90),
      gravity,
      age: 0,
      life: rand(lifeMin, lifeMax),
      scale: rand(scaleMin, scaleMax),
      rot: rand(0, Math.PI * 2),
      spin: rand(-8, 8),
      color: pickOne(colors),
    });
  }
}

function spawnFlipBurst(cardObj) {
  if (prefersReducedMotion) return;
  const rarity = cardObj.def.rarity;
  const meta = RARITY_META[rarity];
  if (meta.rank <= 1 && !cardObj.foilVariant) return;

  const [sx, sy, persp] = stageToScreen(cardObj.pose.x.x, cardObj.pose.y.x, cardObj.pose.z.x + 24);
  const baseRadius = packWidth * 0.34 * persp;

  if (rarity === 'LR' || rarity === 'UR') {
    ['#ff5cd6', '#ffd454', '#5ce6ff'].forEach((col, i) => {
      shockRings.push({ x: sx, y: sy, r0: baseRadius * 0.35, r1: baseRadius * (2.5 + i * 0.45), age: -i * 0.055, life: 0.58, color: col, width: 4.5 - i * 0.8 });
    });
    emitScreenSparks(sx, sy, {
      count: isCoarsePointer ? 34 : 58,
      colors: ['#ffd454', '#ff66dc', '#5ce6ff', '#ffffff', '#a98cff'],
      speedMin: 180,
      speedMax: 660,
      gravity: 520,
      lifeMin: 0.42,
      lifeMax: 0.88,
      scaleMin: 0.8,
      scaleMax: 1.65,
    });
  } else if (rarity === 'SSR') {
    ['#ffd454', '#ffffff'].forEach((col, i) => {
      shockRings.push({ x: sx, y: sy, r0: baseRadius * 0.35, r1: baseRadius * (2.15 + i * 0.35), age: -i * 0.05, life: 0.5, color: col, width: 4 - i });
    });
    emitScreenSparks(sx, sy, {
      count: isCoarsePointer ? 24 : 40,
      colors: ['#ffd454', '#fff3b0', '#ff9e44', '#ffffff'],
      speedMin: 160,
      speedMax: 540,
      gravity: 560,
      lifeMin: 0.36,
      lifeMax: 0.75,
      scaleMin: 0.7,
      scaleMax: 1.45,
    });
  } else {
    const col = meta.shockColor || '#5ce6ff';
    shockRings.push({ x: sx, y: sy, r0: baseRadius * 0.35, r1: baseRadius * 1.75, age: 0, life: 0.42, color: col, width: 3 });
    emitScreenSparks(sx, sy, {
      count: rarity === 'SR' ? 24 : 15,
      colors: [col, '#ffffff'],
      speedMin: 120,
      speedMax: 400,
      gravity: 620,
      lifeMin: 0.3,
      lifeMax: 0.6,
      scaleMin: 0.6,
      scaleMax: 1.2,
    });
  }
}

function triggerStageImpact(rarity) {
  if (prefersReducedMotion) return;
  const cls = rarity === 'LR' || rarity === 'UR' ? 'impact-secret' : rarity === 'SSR' ? 'impact-ultra' : '';
  if (!cls) return;
  stageEl.classList.remove('impact-ultra', 'impact-secret');
  void stageEl.offsetWidth;
  stageEl.classList.add(cls);
}

/* ---------- 摇一摇验包（拆封前透视最高稀有度气息） ---------- */
const PEEK_RARITY_NAMES = {
  common: '常规卡包',
  rare: '稀有微光',
  holo: '全息虹彩',
  ultra: '超稀有金光',
  secret: '秘藏幻彩神迹',
};

async function showDrawProgress(book) {
  const meter = $('#tierProgress');
  meter.hidden = false;
  if (!wordState.user) {
    meter.textContent = '登录后查看你的保底进度。';
    return;
  }
  meter.textContent = '正在读取保底进度…';
  try {
    const progress = await api(`draw-progress?book=${encodeURIComponent(book.id)}`);
    meter.textContent = progress.available
      ? `最多再抽 ${progress.cardsUntilGuarantee} 张（${progress.packsUntilGuarantee} 包），必得超稀有或更高品质卡。`
      : '当前卡包暂无可用的品质保底。';
  } catch (error) {
    meter.textContent = error.message;
  }
}

async function shakePackPeek() {
  const names = ['普通','稀有','超稀有','史诗','传说','神话'];
  $('#guideBook').textContent = wordState.book.name;
  $('#tierOdds').replaceChildren();
  $('#tierPity').textContent = '';
  $('#tierProgress').hidden = true;
  $('#tierGuide').showModal();
  try {
    const { weights, softPityPack, softPityStep, hardPityPack } = await api('draw-rules');
    const total = weights.reduce((sum, weight) => sum + weight, 0);
    $('#tierOdds').innerHTML = TIERS.map((tier, index) =>
      `<tr><th>${tier} · ${names[index]}</th><td>${(100 * weights[index] / total).toFixed(3)}%</td></tr>`).join('');
    if (hardPityPack) {
      showDrawProgress(wordState.book);
      $('#tierPity').textContent = `同一分类连续未获得超稀有或更高品质时，第 ${softPityPack} 包起，普通或稀有的最后一张卡有 ${softPityStep / 100}% 的补偿概率，之后每包增加 ${softPityStep / 100} 个百分点。第 ${hardPityPack} 包触发硬保底，补偿卡为超稀有或史诗，取决于卡池供应。`;
    }
  } catch (error) {
    $('#guideBook').textContent = error.message;
  }
}

/* ---------- 双面卡牌构建、螺旋出包与悬念翻牌 ---------- */

const smoothStep = (a, b, x) => {
  const k = clamp((x - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};

function computeFanSlot(cardObj) {
  const total = cards.length || 5;
  const columns = Math.min(total, innerWidth < 720 ? 2 : 3);
  const rows = Math.ceil(total / columns);
  const gap = innerWidth < 720 ? 10 : 18;
  const base = cardObj.el.offsetWidth || packWidth * .84;
  const width = Math.max(50, Math.min(225, (innerWidth - 32 - gap * (columns - 1)) / columns,
    (innerHeight - 170 - gap * (rows - 1)) / (rows * 1.4)));
  const row = Math.floor(cardObj.idx / columns);
  const inRow = Math.min(columns, total - row * columns);
  return { x:(cardObj.idx % columns - (inRow - 1) / 2) * (width + gap),
    y:(row - (rows - 1) / 2) * (width * 1.4 + gap), z:0, rz:0, s:width / base };
}

function updateDockButtons() {
  if (stageState !== 'spread') return;
  const unrevealed = cards.filter((c) => !c.revealed);
  if (unrevealed.length > 0) {
    flipAllBtn.hidden = false;
    flipAllBtn.textContent = `一键翻开 (${unrevealed.length})`;
    againBtn.hidden = false;
    againBtn.classList.remove('primary');
    againBtn.classList.add('secondary');
  } else {
    flipAllBtn.hidden = true;
    againBtn.hidden = false;
    againBtn.classList.remove('secondary');
    againBtn.classList.add('primary');
  }
}

let revealQueue = Promise.resolve();
let revealEpoch = 0;
function flipCard(cardObj, options = {}) {
 if (!cardObj || cardObj.revealed || cardObj.revealQueued) return;
 cardObj.revealQueued = true;
 const epoch = revealEpoch;
 revealQueue = revealQueue.then(async () => {
  if (epoch !== revealEpoch || !cards.includes(cardObj)) return;
  const tier = TIERS.indexOf(cardObj.def.rarity);
  if (!prefersReducedMotion && tier >= 3) SFX.build([1100, 1500, 2000][tier - 3]);
  if (tier === 2) SFX.charge(2);
  const ok = await chargeReveal(cardObj.el, cardObj.def.rarity, () => SFX.upgrade());
  if (ok && epoch === revealEpoch && cards.includes(cardObj)) finishCardReveal(cardObj,options);
 }).catch(error => { notify('翻卡效果加载失败，请重试'); console.error(error); cardObj.revealQueued = false; });
 return revealQueue;
}
function finishCardReveal(cardObj, { silentBanner = false } = {}) {
  if (!cardObj || cardObj.revealed) return;
  cardObj.revealed = true;
  cardObj.flippedAt = clockSec;
  cardObj.el.classList.remove('unrevealed');
  cardObj.el.classList.add('revealed');

  const { def, foilVariant } = cardObj;
  const rank = RARITY_META[def.rarity].rank;
  const isNew = recordCardUnlock(def, foilVariant);

  if (isNew && cardObj.newBadgeEl) {
    cardObj.newBadgeEl.hidden = false;
  }

  cardObj.el.setAttribute(
    'aria-label',
    `${def.name}，${def.rarityLabel}${foilVariant ? ' · ' + foilVariant.label : ''}${def.serial ? `，编号 ${def.serial}` : ''}。点击可放大检视。`
  );

  cardObj.flip.configure(rank >= 4 ? 0.58 : 0.44, 0.25);
  cardObj.flip.to = 0;

  if (!prefersReducedMotion) {
    cardObj.pose.z.v += rank >= 4 ? 540 : 280;
    cardObj.pose.y.v -= rank >= 4 ? 250 : 135;
  } else {
    cardObj.flip.x = 0;
    cardObj.el.classList.add('front-visible');
  }

  const tier = TIERS.indexOf(def.rarity);
  if (tier < 2) SFX.flip();
  if (tier > 0) SFX.reveal(tier);
  referenceBurst(cardObj.el, tier);
  triggerStageImpact(def.rarity);
  showRareShareHint(def);

  if (!silentBanner && rank >= 4) {
    showPullBanner(
      def.rarity === 'LR' || def.rarity === 'UR' ? 'SECRET RARE DISCOVERED' : 'ULTRA RARE HIT',
      `${def.rarity} · ${def.rarityName}觉醒 · ${def.name}`
    );
  }

  updateDockButtons();
}

function spawnPackCards() {
  zoomedCard = null;
  dismissShowcaseCard();

  const entries = currentPackRoll.entries;
  const maxTearY = Math.max(...tearVertices.map((q) => q[1]));

  cards = entries.map((entry, idx) => {
    const { def, foilVariant } = entry;
    const meta = RARITY_META[def.rarity];
    const el = document.createElement('div');
    el.className = `card tier-${def.rarity} rarity-${def.visualRarity} unrevealed${foilVariant ? ` variant-${foilVariant.key}` : ''}`;
    el.style.setProperty('--card-frame-bg', def.frameBg);
    el.style.setProperty('--card-plaque-bg', def.plaqueBg || 'rgba(20, 20, 28, 0.92)');
    el.style.setProperty('--card-edge-color', def.edgeColor);
    el.style.setProperty('--card-text-color', def.textColor);
    el.style.setProperty('--card-window-bg', def.windowBg);
    el.style.setProperty('--aura-color', meta.aura);
    el.innerHTML = buildCardMarkup(def, { foilVariant });
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', '未翻开的神秘卡牌，点击翻开揭晓。');
    el.style.zIndex = String(entries.length - idx);
    el.tabIndex = 0;
    if (!prefersReducedMotion) el.style.opacity = '0';

    const cardObj = {
      el,
      def,
      foilVariant,
      idx,
      slot: entries.length - 1 - idx,
      faceEl: el.querySelector('.card-face'),
      newBadgeEl: el.querySelector('.new-badge'),
      eyes: [...el.querySelectorAll('.rig-eye')],
      nextBlink: clockSec + rand(0.8, 3.2),
      phase: 'inside',
      revealed: false,
      frontShown: false,
      flippedAt: -10,
      autoFlipScheduled: false,
      hovered: false,
      wasHovered: false,
      kbFocused: false,
      hx: 0.5,
      hy: 0.5,
      touchHoldUntil: 0,
      flip: new SpringValue(180, 0.46, 0.24),
      pose: createSpringGroup(
        {
          x: packPose.x.x,
          y: packPose.y.x + packHeight * ((maxTearY + 39.0) / 100 - 0.5),
          z: 3.5 - idx * 1.75,
          rx: 0,
          ry: 0,
          rz: packPose.rz.x,
          s: 0.94,
        },
        0.55,
        0.22
      ),
    };

    el.addEventListener('focus', () => {
      cardObj.kbFocused = el.matches(':focus-visible');
    });
    el.addEventListener('blur', () => {
      cardObj.kbFocused = false;
    });
    el.addEventListener('click', (e) => {
      if (cardObj.phase !== 'fanned') return;
      e.stopPropagation();
      if (!cardObj.revealed) {
        flipCard(cardObj);
        return;
      }
      if (clockSec - cardObj.flippedAt < 0.24) return;
      sound.call('click');
      openWordDetail(cardObj.def);
    });

    return cardObj;
  });

  for (const c of cards.slice().reverse()) scene.append(c.el);

  if (prefersReducedMotion) {
    for (const c of cards) {
      c.phase = 'fanned';
      c.fan = computeFanSlot(c);
      c.el.classList.add('settled');
      for (const [k, val] of Object.entries(c.fan)) {
        c.pose[k].x = c.pose[k].to = val;
      }

    }
  }
}

function beginCardDeal() {
  dealStartedAt = clockSec;
  SFX.whoosh();
  referenceBurst(stageEl, TIERS.indexOf(currentPackRoll.topRarity), true);
  scene.classList.add('flat');
  for (const c of cards) {
    c.phase = 'dealing';
    c.fan = computeFanSlot(c);
    c.dealAt = clockSec + .26 + c.idx * .095;
    c.dealAngle = rand(-30,30);
    c.el.style.opacity = '0';
  }
}

function stepCardDeal(c) {
  const elapsed = clockSec - c.dealAt;
  if (elapsed < 0) return;
  if (!c.dealStarted) { SFX.deal(c.idx); c.dealStarted = true; }
  const u = Math.min(1, elapsed / .8);
  const t = 1 + 2.4 * (u - 1) ** 3 + 1.4 * (u - 1) ** 2;
  for (const axis of ['x','y','z']) c.pose[axis].x = c.pose[axis].to = c.fan[axis] * t;
  c.pose.rz.x = c.pose.rz.to = c.dealAngle * (1 - t);
  c.pose.s.x = c.pose.s.to = c.fan.s * (.35 + .65 * t);
  c.el.style.opacity = String(Math.min(1,elapsed / .25));
  if (u === 1) { c.phase = 'fanned'; c.el.classList.add('settled'); }
}

function hitTestHoveredCard() {
  if (showcaseCard) {
    const cardW = packWidth * 0.84 * 1.35;
    const cardH = cardW * 1.4;
    showcaseCard.hx = clamp((pointer.x - window.innerWidth / 2) / cardW + 0.5, 0, 1);
    showcaseCard.hy = clamp((pointer.y - window.innerHeight * 0.46) / cardH + 0.5, 0, 1);
    return showcaseCard;
  }

  if (zoomedCard) {
    const cardW = packWidth * 0.84 * 1.38;
    const cardH = cardW * 1.4;
    const hx = (pointer.x - window.innerWidth / 2) / cardW + 0.5;
    const hy = (pointer.y - window.innerHeight * 0.46) / cardH + 0.5;
    zoomedCard.hx = clamp(hx, 0, 1);
    zoomedCard.hy = clamp(hy, 0, 1);
    return zoomedCard;
  }

  let picked = null;
  for (const c of cards) {
    if (c.phase !== 'fanned') continue;
    const f = c.fan;
    const persp = 1400 / (1400 - f.z);
    const rad = (f.rz * Math.PI) / 180;
    const cos = Math.cos(rad);
    const sin = Math.sin(rad);
    const w = packWidth * 0.84 * f.s * persp;
    const h = w * 1.4;
    const dx = pointer.x - (window.innerWidth / 2 + f.x * persp);
    const dy = pointer.y - (window.innerHeight * 0.4 + (window.innerHeight * 0.1 + f.y) * persp);
    const hx = (dx * cos + dy * sin) / w + 0.5;
    const hy = (dy * cos - dx * sin) / h + 0.5;
    if (hx >= 0 && hx <= 1 && hy >= 0 && hy <= 1 && (!picked || f.z >= picked.fan.z)) {
      picked = c;
      c.hx = hx;
      c.hy = hy;
    }
  }
  return picked;
}

/* ---------- Reference-style word details, matching the current studio palette ---------- */
let detailReturnFocus = null;
function closeWordDetail() { const d=$('#wordDetail'); if(d.open){d.close();stopPronunciation();detailReturnFocus?.focus({preventScroll:true});} }
function openWordDetail(def, collection = binderState) {
 if (!def) return;
 detailReturnFocus = document.activeElement;
 const e=escapeHTML,dialog=$('#wordDetail');
 const newWord=newWordIDs.has(String(def.id));
 $('#detailCard').innerHTML=`<div class="card detail-preview tier-${def.rarity} rarity-${def.visualRarity} revealed front-visible" style="--card-frame-bg:${def.frameBg};--card-window-bg:${def.windowBg};--card-edge-color:${def.edgeColor};--tier-color:${TIER_COLORS[TIERS.indexOf(def.rarity)]}">${buildCardMarkup(def,{showNew:newWord})}</div>`;
 const initial = name => e([...(name || '?')][0]);
 const owned = collection.owned[def.id]?.count || 0;
 const note = def.mineFirst && !def.firstNote && /^\d+$/.test(String(def.id))
   ? `<form id="firstNoteForm" class="dt-note-form"><label for="firstNoteText">你是第一个刷到这张卡的人，可以留一句话给后来的人</label><textarea id="firstNoteText" name="message" maxlength="80" required placeholder="只能留一次，想好再写"></textarea><div><small id="firstNoteCount">0 / 80</small><button type="submit">留下这句话</button></div></form>`
   : '';
 const author = def.shareProfile
   ? `<section class="dt-person"><img src="${e(def.authorAvatar)}" alt=""><div><small>作者 · 已公开资料</small><strong>${e(def.author || '作者')}</strong>${def.socialAccount ? `<p>社交账号 · ${e(def.socialAccount)}</p>` : ''}${def.authorBio ? `<p>${e(def.authorBio)}</p>` : ''}</div></section><p class="dt-caution">对方公开了个人信息。如果要联系，请先核实身份。不要转账、借钱，不要提供验证码或银行卡信息，以免遭受财产损失。</p>`
   : `<section class="dt-person"><b aria-hidden="true">${initial(def.author || '广场')}</b><div><small>作者</small><strong>${e(def.author || '广场')}</strong></div></section>`;
 const first = `<section class="dt-person is-first"><b aria-hidden="true">★</b><div><small>第一位刷到的人</small><strong>${e(def.firstFinder || '还没有人')}${def.mineFirst ? ' · 就是你' : ''}</strong></div></section>`;
 const firstNote = def.firstNote ? `<blockquote class="dt-note"><p>${e(def.firstNote)}</p><cite>${e(def.firstFinder || '第一位')} 留下的话</cite></blockquote>` : '';
 const statusChip = def.status === 'pending' ? `<span class="dt-chip">${def.newCategory ? '分类审核中' : '审核中'}</span>` : def.status === 'rejected' ? '<span class="dt-chip">未通过</span>' : '';
 $('#detailInfo').innerHTML = `<div class="dt-tags"><span class="dt-tier">${def.rarity} · ${def.rarityName}<i>${'★'.repeat(TIERS.indexOf(def.rarity)+1)}</i></span><span class="dt-chip">${e(def.phonetic || wordState.book.name)}</span>${def.city ? `<span class="dt-chip">${e(def.city)}</span>` : ''}${statusChip}${newWord ? '<span class="dt-chip is-new">NEW</span>' : ''}${owned ? `<span class="dt-chip">已收集 ×${owned}</span>` : ''}</div>
   <h2 id="detailTitle">${e(def.word)}</h2>
   <p class="dt-body">${e(def.meaning)}</p>
   ${def.builtIn ? `<p class="dt-caution">${def.categoryName === '社交' ? '系统生成 · 配图与介绍为虚构示例，非真实用户资料。' : '系统生成 · 创作示例。'}</p>` : ''}
   <div class="dt-people">${author}${first}</div>
   ${firstNote}${note}
   <footer class="dt-foot"><span>${def.serial ? `NO. ${e(def.serial)}` : ''}</span><span>寄语 · SOCIAL CARD</span></footer>`;
 $('#firstNoteText')?.addEventListener('input', event => { $('#firstNoteCount').textContent = `${[...event.target.value].length} / 80`; });
 $('#firstNoteForm')?.addEventListener('submit', async event => {
   event.preventDefault();
   const message = event.target.message.value.trim();
   try {
     const saved = await api('card-note', { id: Number(def.id), message });
     Object.assign(def, saved);
     notify('这句话会跟着这张卡');
     openWordDetail(def, collection);
   } catch (error) { notify(error.message); }
 });
 dialog.style.setProperty('--tier-color',TIER_COLORS[TIERS.indexOf(def.rarity)]);
 $('#detailInfo').querySelectorAll('[data-say]').forEach(button=>button.onclick=()=>{
 pronounce(button.dataset.say, notify);
 });
 bindDetailTilt($('#detailCard .card'));
 if (!dialog.open) dialog.showModal();
}
$('#closeWordDetail').onclick=closeWordDetail;
$('#wordDetail').addEventListener('click',event=>{if(event.target===$('#wordDetail'))closeWordDetail()});
$('#wordDetail').addEventListener('close',()=>stopPronunciation());

/* ---------- 图鉴弹窗渲染与 3D 独立检视 ---------- */
function spawnShowcaseCard(def, foilLabel = null) {
  dismissShowcaseCard();
  const foilVariant = FOIL_VARIANTS.find((f) => f.label === foilLabel) || null;
  const el = document.createElement('div');
  el.className = `card tier-${def.rarity} rarity-${def.visualRarity} settled revealed front-visible${foilVariant ? ` variant-${foilVariant.key}` : ''}`;
  el.style.setProperty('--card-frame-bg', def.frameBg);
  el.style.setProperty('--card-plaque-bg', def.plaqueBg || 'rgba(20, 20, 28, 0.92)');
  el.style.setProperty('--card-edge-color', def.edgeColor);
  el.style.setProperty('--card-text-color', def.textColor);
  el.style.setProperty('--card-window-bg', def.windowBg);
  el.innerHTML = buildCardMarkup(def, { foilVariant });
  el.style.zIndex = '45';
  scene.append(el);

  showcaseCard = {
    el,
    def,
    faceEl: el.querySelector('.card-face'),
    hx: 0.5,
    hy: 0.5,
    pose: createSpringGroup({ x: 0, y: 24, z: 60, rx: 0, ry: -24, rz: 0, s: 0.85 }, 0.48, 0.24),
  };
  showcaseCard.pose.y.to = -window.innerHeight * 0.03;
  showcaseCard.pose.z.to = 270;
  showcaseCard.pose.ry.to = 0;
  showcaseCard.pose.s.to = Math.min(1.32, (window.innerWidth * 0.78) / (packWidth * 0.84));

  el.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.call('click');
    dismissShowcaseCard();
  });
}

function dismissShowcaseCard() {
  if (!showcaseCard) return;
  showcaseCard.el.remove();
  showcaseCard = null;
}

const binderSources = document.querySelector('.binder-sources');
const binderCategory = $('#binderCategory');
const binderCategoryMenu = $('#binderCategoryMenu');
const binderCollectionTools = $('#binderCollectionTools');
const binderCollectionCounts = $('#binderCollectionCounts');
const binderShowUncollected = $('#binderShowUncollected');
let binderPack = null;
let binderPackLoading = false;
let binderPackRequest = 0;
let binderView = { source: 'owned', category: '', tier: '', query: '', personal: false, showUncollected: true };

function binderEntries() {
  const q = binderView.query.toLowerCase();
  const { category, tier } = binderView;
  if (binderView.source === 'owned') {
    if (binderPackLoading) return [];
    const cards = binderPack?.cards || CARD_POOL;
    const { owned } = binderPack?.state || binderState;
    return cards.filter(def => {
      if (tier && def.rarity !== tier) return false;
      if (!owned[def.id]) {
        return binderView.showUncollected && (!q || def.serial.toLowerCase().includes(q));
      }
      if (!q) return true;
      return `${def.word} ${def.meaning} ${def.phonetic || ''} ${def.author || ''} ${def.firstFinder || ''} ${def.serial}`.toLowerCase().includes(q);
    }).map(def => ({
      def,
      locked: !owned[def.id],
      count: owned[def.id]?.count || 0,
      badge: '',
      source: 'owned',
    }));
  }
  return (wordState.overview?.[binderView.source] || []).filter(item => {
    if (category && category !== item.category) return false;
    if (tier && (item.rarity || 'N') !== tier) return false;
    if (!q) return true;
    return `${item.title || ''} ${item.body || ''} ${item.category || ''} ${item.author || ''} ${item.note || ''} ${item.phonetic || ''}`.toLowerCase().includes(q);
  }).map(item => ({
    def: faceDef(item, binderView.source),
    locked: false,
    count: 0,
    badge: cardStatusLabel(item),
    source: binderView.source,
  }));
}

function syncBinderTools() {
  binderShowUncollected.checked = binderView.showUncollected;
  binderSources.querySelectorAll('[data-binder-source]').forEach(button => {
    button.hidden = !wordState.user;
    button.setAttribute('aria-pressed', String(button.dataset.binderSource === binderView.source));
  });
  const search = $('#binderSearch');
  if (search && search.value !== binderView.query) search.value = binderView.query;
  document.querySelectorAll('[data-binder-tier]').forEach(button => {
    button.setAttribute('aria-pressed', String((button.dataset.binderTier || '') === binderView.tier));
  });
}

function renderBinderGrid() {
  const entries = binderEntries();
  const categories = new Set(wordState.books.map(book => book.name));
  for (const source of ['created', 'firsts']) {
    for (const card of wordState.overview?.[source] || []) {
      if (binderView.source !== 'owned' && card.category) categories.add(card.category);
    }
  }
  const defaultCategory = '全部卡包';
  $('#binderCategoryLabel').textContent = binderView.category || defaultCategory;
  const options = binderView.source === 'owned' ? [...categories] : ['', ...categories];
  binderCategory.replaceChildren(...options.map(name => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.category = name;
    button.textContent = name || defaultCategory;
    button.setAttribute('aria-pressed', String(name === binderView.category));
    return button;
  }));
  const filteredView = Boolean(binderView.query || binderView.tier || (binderView.source === 'owned' ? !binderView.showUncollected : binderView.category));
  const titles = { owned: `${binderView.category || wordState.book.name} · 我的卡片`, created: '我创建的', firsts: '首位获得' };
  $('#binderTitle').textContent = binderView.personal ? '我的集卡' : titles[binderView.source];
  binderCollectionTools.hidden = binderView.source !== 'owned';
  if (binderView.source === 'owned') {
    const collection = binderPack?.state || binderState;
    const cardCount = (binderPack?.cards || CARD_POOL).length;
    const unlockedCount = (binderPack?.cards || CARD_POOL).filter(card => collection.owned[card.id]).length;
    binderCollectionCounts.textContent = binderPackLoading ? '' : `已获得 ${unlockedCount} 张 · 未获得 ${cardCount - unlockedCount} 张`;
    const totalCards = Object.values(collection.owned).reduce((sum, rec) => sum + rec.count, 0);
    const filtered = filteredView ? ` · 显示 ${entries.length} 张` : '';
    binderStatsText.textContent = `图鉴进度 ${unlockedCount} / ${cardCount} · 已拆 ${collection.packsOpened} 包 · 累计收录 ${totalCards} 张${filtered}`;
  } else {
    const total = (wordState.overview?.[binderView.source] || []).length;
    binderStatsText.textContent = filteredView ? `显示 ${entries.length} / ${total} 张` : `共 ${total} 张`;
  }
  if (binderPackLoading && binderView.source === 'owned') {
    binderStatsText.textContent = '正在加载卡包…';
    binderGrid.innerHTML = '<p class="binder-empty">正在加载卡片…</p>';
    return;
  }
  binderGrid.innerHTML = entries.length
    ? entries.map(entry => packCardThumb(entry.def, entry)).join('')
    : `<p class="binder-empty">${filteredView ? '没有符合条件的卡片' : '这里还没有卡片'}</p>`;
}

function openBinder(personal = false) {
  sound.call('click');
  binderPackRequest++;
  binderPack = null;
  binderPackLoading = false;
  const defaultBook = wordState.books.find(book => book.code === 'SOCIAL' || book.name === '社交') || wordState.book;
  binderView = { source: 'owned', category: defaultBook.name, tier: '', query: '', personal, showUncollected: true };
  syncBinderTools();
  selectBinderPack();
  binderModal.hidden = false;
  if (!personal && wordState.user) window.dispatchEvent(new Event('requestoverview'));
}

function closeBinder() {
  if (binderModal.hidden) return;
  binderCategoryMenu.open = false;
  binderModal.hidden = true;
}

binderBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  dismissShowcaseCard();
  openBinder();
});

closeBinderBtn.addEventListener('click', () => {
  sound.call('click');
  closeBinder();
});

binderBackdrop.addEventListener('click', closeBinder);

binderGrid.addEventListener('click', (e) => {
  const slotBtn = e.target.closest('.pack-card-thumb:not(.is-locked)');
  if (!slotBtn || slotBtn.disabled) return;
  const id = slotBtn.dataset.cardId;
  let def;
  if (binderView.source === 'owned') {
    def = (binderPack?.cards || CARD_POOL).find(card => card.id === id);
  } else {
    const item = (wordState.overview?.[binderView.source] || []).find(it => String(it.id) === id);
    if (item) def = faceDef(item, binderView.source);
  }
  if (!def) return;
  sound.call('click');
  closeBinder();
  openWordDetail(def, binderView.source === 'owned' ? binderPack?.state : undefined);
});

$('#binderSearch')?.addEventListener('input', (event) => {
  binderView.query = event.target.value.trim();
  renderBinderGrid();
});
document.querySelector('.binder-tiers')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-binder-tier]');
  if (!button) return;
  binderView.tier = button.dataset.binderTier || '';
  syncBinderTools();
  renderBinderGrid();
});
async function selectBinderPack() {
  const request = ++binderPackRequest;
  binderPack = null;
  const book = binderView.source === 'owned'
    ? wordState.books.find(item => item.name === binderView.category && item.id !== wordState.book.id)
    : null;
  binderPackLoading = Boolean(book);
  renderBinderGrid();
  if (!book) return;
  try {
    const [words, state] = await Promise.all([
      api(`words?book=${book.id}`),
      api(`collection?book=${book.id}`),
    ]);
    if (request !== binderPackRequest) return;
    binderPack = { book, cards: words.map((word, index) => wordCard(word, index, book)), state };
  } catch (error) {
    if (request !== binderPackRequest) return;
    binderView.category = wordState.book.name;
    notify(error.message);
  } finally {
    if (request === binderPackRequest) {
      binderPackLoading = false;
      renderBinderGrid();
    }
  }
}

binderShowUncollected.addEventListener('change', () => {
  binderView.showUncollected = binderShowUncollected.checked;
  renderBinderGrid();
});
binderCategory.addEventListener('click', event => {
  const option = event.target.closest('[data-category]');
  if (!option) return;
  binderView.category = option.dataset.category;
  binderCategoryMenu.open = false;
  binderCategoryMenu.querySelector('summary').focus();
  selectBinderPack();
});
document.addEventListener('click', event => {
  if (!binderCategoryMenu.contains(event.target)) binderCategoryMenu.open = false;
});
binderCategoryMenu.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !binderCategoryMenu.open) return;
  event.stopPropagation();
  binderCategoryMenu.open = false;
  binderCategoryMenu.querySelector('summary').focus();
});
binderSources.addEventListener('click', event => {
  const button = event.target.closest('[data-binder-source]');
  if (!button) return;
  binderView.source = button.dataset.binderSource;
  if (binderView.source === 'owned' && !wordState.books.some(book => book.name === binderView.category)) {
    binderView.category = (wordState.books.find(book => book.name === '社交') || wordState.book).name;
  }
  syncBinderTools();
  selectBinderPack();
});
window.addEventListener('openmycollection', () => openBinder(true));
window.addEventListener('overviewchange', () => {
  if (!binderModal.hidden) renderBinderGrid();
});

function syncPackGodVisual() {
  const isGod = Boolean(currentPackRoll?.isGodPack);
  pack.classList.toggle('god-pack', isGod);
  packAura.classList.toggle('god-mode', isGod && (stageState === 'enter' || stageState === 'idle'));
  editionTag.textContent = `${wordState.book.code} · ${CARD_POOL.length} CARDS`;
  $('#brandLogo').textContent = wordState.book.name;
  $('#footLeft').textContent = wordState.book.total + ' 张卡';
  $('#footRight').textContent = '5 SOCIAL CARDS';
  $('#microSpec').textContent = 'CREATE · MEET · LEAVE A NOTE';
  $('#backBlurb').textContent = `${wordState.book.name} · ${CARD_POOL.length} 张卡`;
  $('#backSpec').textContent = '普通卡很容易遇见 · 第一位可以留言';
}

/* ---------- 新卡包入场与撕包事件 ---------- */
function enterFreshPack(options = {}) {
  rareShareHint.hidden = true;
  sharedRarityRank = -1;
  shareHintDismissed = false;
  const quiet = options.quiet === true;
  window.__packTearActive = false;
  $('#packShelf').hidden = false;
  revealEpoch++; revealQueue = Promise.resolve(); resetEffects(); closeWordDetail();
  stageState = 'enter';
  zoomedCard = null;
  dismissShowcaseCard();
  pullBanner.hidden = true;

  const shelfPack = wordState.book ? document.querySelector(`#packShelf [data-book="${wordState.book.id}"]`) : null;
  if (shelfPack) {
    const shelfStyle = getComputedStyle(shelfPack);
    pack.style.setProperty('--pack-color', shelfStyle.getPropertyValue('--pack-color').trim());
    pack.style.setProperty('--pack-highlight', shelfStyle.getPropertyValue('--pack-highlight').trim());
    pack.style.setProperty('--pack-shadow', shelfStyle.getPropertyValue('--pack-shadow').trim());
  } else {
    const candidates = PACK_THEMES.filter((t) => t !== currentTheme);
    currentTheme = candidates[Math.floor(rand(0, candidates.length))];
    pack.style.setProperty('--pack-color', currentTheme.color);
    pack.style.setProperty('--pack-highlight', currentTheme.highlight);
    pack.style.setProperty('--pack-shadow', currentTheme.shadow);
    randomizeFoilShading(pack.style);
  }

  currentPackRoll = generatePackRoll({ forceGod: luckArmed });
  generateTearLine();
  syncPackGodVisual();
  updateHud();

  gestureHint.textContent = CARD_POOL.length < 5 ? '本卡包至少需要 5 张卡片才能拆包' : '左右滑动选包 · 点击拆包，或横向撕开顶部封口';
  gestureHint.classList.remove('hidden');
  shakeBtn.hidden = false;
  flipAllBtn.hidden = true;
  againBtn.hidden = true;

  for (const f of pouchFaces) f.style.clipPath = '';
  bodyLip.style.clipPath = '';
  for (const seg of stripSegments) {
    seg.el.hidden = true;
    seg.locked = false;
    seg.el.style.transform = '';
  }
  for (const g of gussetSlices) g.el.style.top = g.defaultTop + '%';

  tearFlap.className = 'tear-flap';
  tearFlap.style.transform = '';
  lightJet.style.cssText = '';
  pack.style.visibility = '';
  jetAnchor.style.visibility = '';
  pack.classList.remove('tearing', 'wincing', 'tugging');
  scene.classList.remove('flat');

  initLightJet();
  if (!quiet && !prefersReducedMotion) {
    preloadConfettiPool(currentPackRoll.isGodPack);
    sound.call('packArrive');
  }

  grabZone.disabled = CARD_POOL.length < 5;
  packFall = null;
  stripFlight = null;
  dragSession = null;
  dealStartedAt = 0;
  tearState.prevP = 0;
  tearState.dir = 1;

  for (const s of [tearState.p, tearState.zAngle, tearState.xAngle, squeezeSpring, jetGlowSpring, ...Object.values(packPose)]) {
    s.x = s.to = s.v = 0;
  }
  for (const s of Object.values(packPose)) s.configure(quiet ? 0.35 : 0.7, 0.28);

  if (!quiet && !prefersReducedMotion) {
    packPose.x.x = window.innerWidth * 0.62;
    packPose.y.x = -50;
    packPose.ry.x = -200;
    packPose.rz.x = 16;
  }

  clearTimeout(enterTimer);
  if (quiet) {
    stageState = 'idle';
    return;
  }
  enterTimer = setTimeout(() => {
    stageState = 'idle';
  }, prefersReducedMotion ? 0 : 900);
}

function activateTearingFeedback() {
  gestureHint.classList.add('hidden');
  shakeBtn.hidden = true;
  packAura.classList.remove('active', 'god-mode');
  if (!pack.classList.contains('wincing')) SFX.rip();
  tearFlap.classList.add('visible');
  pack.classList.remove('tugging');
  pack.classList.add('tearing', 'wincing');
}

function autoCompleteTear(responseSec) {
  tearState.p.configure(responseSec);
  tearState.p.to = 1;
  tearState.zAngle.to = rand(14, 30);
  tearState.xAngle.to = -rand(20, 44);
}

let drawPending = false;
let drawRequestID = null;
async function triggerPackBurst() {
  if (wordState.loading || drawPending || stageState === 'open' || stageState === 'spread') return;
  if (!requireLogin()) { tearState.p.to = 0; tearState.p.x = 0; return; }
  drawPending = true;
  $('#packShelf').disabled = true; $('#accountBtn').disabled = true; $('#logoutBtn').disabled = true;
  grabZone.disabled = true;
  drawRequestID ||= crypto.randomUUID();
  try {
    const result = await api('draw', { bookId: wordState.book.id, requestId: drawRequestID });
    liveStatus.textContent = '正在加载本次抽到的卡片';
    await preloadDrawAssets(result.words, (_ratio, done, total) => {
      liveStatus.textContent = `正在加载本次抽到的卡片 ${done} / ${total}`;
    });
    currentPackRoll = makeWordRoll(result.words.map(w => {
      const existing = CARD_POOL.find(card => String(card.id) === String(w.id));
      const card = wordCard(w);
      if (existing && !card.builtIn && !w.serial) card.serial = existing.serial;
      return card;
    }));
    newWordIDs = new Set(result.newIds.map(String));
    // Draw is already committed. Keep the animation usable even if a subsequent sync fails.
    for (const w of result.words) { const id = String(w.id); const prev = binderState.owned[id] || { count: 0, foils: [] }; binderState.owned[id] = { ...prev, count: prev.count + 1 }; }
    binderState.packsOpened += 1;
    drawRequestID = null;
    finishPackBurst();
  } catch (error) {
    tearState.p.to = 0; tearState.p.x = 0; grabZone.disabled = false;
    window.__packTearActive = false;
    notify(error.status === 429 ? error.message : error.message + '，请重新撕包');
    if (error.status === 401) { wordState.user = null; requireLogin(); }
  } finally { drawPending = false; $('#packShelf').disabled = false; $('#accountBtn').disabled = false; $('#logoutBtn').disabled = false; }
}
function finishPackBurst() {
  window.__packTearActive = false;
  $('#packShelf').hidden = true;
  if (dragSession && grabZone.hasPointerCapture(dragSession.id)) {
    grabZone.releasePointerCapture(dragSession.id);
  }
  stageState = 'open';
  openedAtSec = clockSec;
  dragSession = null;
  shakeBtn.hidden = true;
  packAura.classList.remove('active', 'god-mode');

  updateHud();

  tearState.p.x = tearState.p.to = 1;
  updateTearClips(1);
  grabZone.disabled = true;

  if (currentPackRoll.isGodPack) {
    showPullBanner('GOD PACK TRIGGERED', '欧皇全闪包降临 · 5 张全高罕悬念卡', 3600);
  }

  liveStatus.textContent = `${wordState.book.name} 卡包已拆开，点击卡背揭晓卡片。`;
  packPose.rx.configure(0.3);
  packPose.ry.configure(0.3);
  packPose.rx.to = 0;
  packPose.ry.to = 0;

  if (prefersReducedMotion) {
    pack.style.visibility = 'hidden';
    jetAnchor.style.visibility = 'hidden';
    tearFlap.className = 'tear-flap';
  } else {
    stripFlight = {
      x: 0,
      y: 0,
      vx: tearState.dir * 245,
      vy: -1880,
      rz: tearState.zAngle.x,
      vrz: 520,
      rx: tearState.xAngle.x,
      vrx: -320,
    };
    packPose.y.v += 320;
    packPose.rz.v -= tearState.dir * 40;

  }

  spawnPackCards();
  sound.call('setRip', 0);
  const tier = Math.max(...cards.map(card => TIERS.indexOf(card.def.rarity)));
  SFX.tear();
  chargeStep = 1;
  dealDelay = .85 + (prefersReducedMotion ? 0 : Math.max(0, tier - 1) * .5);
  if (prefersReducedMotion) {
    for (const c of cards) sound.call('cardLand', c.slot);
  }
}

/* ---------- 指针、横扫翻牌与键盘交互 ---------- */
shakeBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  dismissShowcaseCard();
  shakePackPeek();
});

flipAllBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.call('click');
  const pending = cards
    .filter((c) => !c.revealed)
    .sort((a, b) => RARITY_META[a.def.rarity].rank - RARITY_META[b.def.rarity].rank);
  pending.forEach((c, idx) => {
    setTimeout(() => {
      if (cards.includes(c) && !c.revealed) flipCard(c);
    }, idx * 145);
  });
});

let swipeStart = null;
let suppressTapUntil = 0;
stageEl.addEventListener('pointerdown', event => {
  if (event.button !== 0 || !['idle','enter'].includes(stageState) || drawPending || wordState.loading) return;
  const onPack = event.target === grabZone;
  const rect = grabZone.getBoundingClientRect();
  if (onPack && event.clientY < rect.top + rect.height * .26) return;
  swipeStart = { id:event.pointerId, x:event.clientX, y:event.clientY };
  if (onPack) {
    event.stopPropagation();
    grabZone.setPointerCapture(event.pointerId);
  }
}, true);
stageEl.addEventListener('pointercancel', () => swipeStart = null);
stageEl.addEventListener('pointerup', event => {
  if (!swipeStart || swipeStart.id !== event.pointerId) return;
  const dx = event.clientX - swipeStart.x, dy = event.clientY - swipeStart.y;
  swipeStart = null;
  if (Math.abs(dx) < 30 || Math.abs(dx) <= Math.abs(dy)) return;
  suppressTapUntil = performance.now() + 400;
});
stageEl.addEventListener('click', event => {
  if (event.detail && performance.now() < suppressTapUntil) event.stopImmediatePropagation();
}, true);

function startTearDrag(e) {
  if (CARD_POOL.length < 5) return false;
  openedByKeyboard = false;
  dismissShowcaseCard();
  if (e.button !== 0 || dragSession || drawPending || wordState.loading) return false;
  if (!requireLogin()) return false;
  if (stageState === 'enter') {
    clearTimeout(enterTimer);
    stageState = 'idle';
    squeezeSpring.v -= 6;
    for (const s of Object.values(packPose)) {
      s.x = s.to = s.v = 0;
      s.configure(0.28, 0.25);
    }
  }
  if (stageState !== 'idle') return false;
  try { grabZone.setPointerCapture(e.pointerId); } catch (err) { /* 手势从轮播卡包转来时，窗口监听仍能接住移动 */ }
  sound.call('grab');
  dragSession = {
    id: e.pointerId,
    x0: e.clientX,
    y0: e.clientY,
    p0: tearState.p.to,
    moved: false,
    dy: 0,
    steer: 0,
  };
  window.__packTearActive = true;
  return true;
}
window.beginPackTear = startTearDrag;
grabZone.addEventListener('pointerdown', startTearDrag);

window.addEventListener('pointermove', (e) => {
  if (!dragSession || e.pointerId !== dragSession.id || stageState !== 'idle') return;
  if (e.pointerType === 'mouse' && !e.buttons) {
    endDrag(e);
    return;
  }

  const dx = e.clientX - dragSession.x0;
  let dy = e.clientY - dragSession.y0;

  if (!dragSession.moved) {
    if (Math.hypot(dx, dy) < 6) return;
    dragSession.moved = true;
    tearState.p.configure(0.1);
    pack.classList.add('tugging');
  }

  if (tearState.p.to === 0) {
    dragSession.dy = dy;
    if (Math.abs(dx) < 8 || Math.abs(dx) < Math.abs(dy) * 0.5) return;
    tearState.dir = dx < 0 ? -1 : 1;
    dragSession.y0 = e.clientY;
    dy = 0;
  }

  activateTearingFeedback();
  const deltaP = (dragSession.p0 ? Math.abs(dx) : dx * tearState.dir) / (packWidth * 0.85);
  tearState.p.to = clamp(dragSession.p0 + deltaP, tearState.p.to, 1);
  tearState.zAngle.to = 6 + tearState.p.to * 14 + clamp(-dy * 0.16, -6, 22);
  tearState.xAngle.to = -(8 + tearState.p.to * 22) - clamp(-dy * 0.2, 0, 24);

  const targetSteer = clamp(dy / Math.max(60, Math.abs(dx)), -0.7, 0.7) * (packWidth / packHeight);
  dragSession.steer += (targetSteer - dragSession.steer) * 0.3;
  steerRemainingTear(dragSession.steer, tearState.p.x, tearState.dir);
});

function endDrag(e) {
  if (!dragSession || (e.pointerId !== undefined && e.pointerId !== dragSession.id)) return;
  didDragMove = dragSession.moved;
  dragSession = null;
  const completing = didDragMove && stageState === 'idle' && tearState.p.to > 0.54;
  if (!completing) window.__packTearActive = false;
  if (!didDragMove || stageState !== 'idle') return;

  if (tearState.p.to > 0.54) {
    autoCompleteTear(0.18);
    return;
  }
  sound.call(pack.classList.contains('wincing') ? 'relief' : 'boing');
  pack.classList.remove('tearing', 'wincing', 'tugging');
  tearState.zAngle.to = 3 + tearState.p.to * 10;
  tearState.xAngle.to = -tearState.p.to * 14;
}

for (const evt of ['pointerup', 'pointercancel']) window.addEventListener(evt, endDrag);
grabZone.addEventListener('lostpointercapture', endDrag);

function revealTearingPack() {
  window.__packTearActive = true;
  const scene = document.querySelector('#scene');
  if (scene) scene.style.visibility = '';
  document.querySelector('#packShelf .shelf-pack[aria-pressed="true"]')?.style.setProperty('visibility', 'hidden');
}

grabZone.addEventListener('click', (e) => {
  if (didDragMove && e.detail) {
    didDragMove = false;
    return;
  }
  if (stageState !== 'idle' || !requireLogin()) return;
  openedByKeyboard = e.detail === 0;
  if (!tearState.p.to) tearState.dir = Math.random() < 0.5 ? -1 : 1;
  revealTearingPack();
  activateTearingFeedback();
  autoCompleteTear(tearState.p.to ? 0.18 : 0.52);
});

window.addEventListener('click', () => {
  if (showcaseCard) dismissShowcaseCard();
  if (zoomedCard) zoomedCard = null;
});

window.addEventListener('pointermove', (e) => {
  const vx = Math.abs(e.clientX - pointer.prevX);
  pointer.prevX = e.clientX;
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.inside = true;
  pointer.isTouch = e.pointerType !== 'mouse';

  // 未拆封时快速左右晃动指针自动触发摇包验包
  if (stageState === 'idle' && !dragSession && tearState.p.to === 0 && binderModal.hidden) {
    if (vx > 34) {
      pointerShakeEnergy += vx;
      if (pointerShakeEnergy > 290) {
        pointerShakeEnergy = 0;
        // Word packs are selected by vocabulary library; no rarity peek on pointer motion.
      }
    }
  }

  // 扇形阶段按住指针横扫滑过未翻开卡牌即可丝滑连翻
  if (stageState === 'spread' && pointer.down && !zoomedCard && binderModal.hidden) {
    const hit = hitTestHoveredCard();
    if (hit && hit.phase === 'fanned' && !hit.revealed) {
      flipCard(hit);
    }
  }
});

window.addEventListener('pointerdown', (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.prevX = e.clientX;
  pointer.inside = true;
  pointer.down = true;
  pointer.isTouch = e.pointerType !== 'mouse';
  pointer.tapped = true;
});

window.addEventListener('pointerup', () => {
  pointer.down = false;
});
window.addEventListener('pointercancel', () => {
  pointer.down = false;
});

document.documentElement.addEventListener('pointerleave', () => {
  pointer.inside = false;
  pointer.down = false;
});

window.addEventListener('blur', (e) => {
  endDrag(e);
  pointer.inside = false;
  pointer.down = false;
});

window.addEventListener('resize', () => {
  if (!window.innerWidth || !window.innerHeight) return;
  measureStage();
  fitLightJetBounds();
  if (stageState === 'idle' && tearState.p.x > 0) {
    updateTearClips(Math.min(1, tearState.p.x));
  }
  for (const c of cards) {
    if (c.fan) c.fan = computeFanSlot(c);
  }
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!binderModal.hidden) {
      closeBinder();
      return;
    }
    if (showcaseCard) {
      dismissShowcaseCard();
      return;
    }
    if (zoomedCard) {
      zoomedCard = null;
      return;
    }
  }
  if (e.target.closest('input, textarea') || stageState !== 'spread' || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return;
  const step = e.key === 'ArrowLeft' ? -1 : 1;
  const focused = cards.find((c) => c.el === document.activeElement);
  const nextSlot = focused ? clamp(focused.slot + step, 0, cards.length - 1) : step > 0 ? 0 : cards.length - 1;
  cards.find((c) => c.slot === nextSlot)?.el.focus({ preventScroll: true });
  e.preventDefault();
});

againBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  sound.call('click');
  for (const c of cards) c.el.remove();
  cards = [];
  zoomedCard = null;
  flipAllBtn.hidden = true;
  againBtn.hidden = true;
  enterFreshPack();
  if (openedByKeyboard) grabZone.focus();
});

/* ---------- 主渲染循环 ---------- */
let springCards, springShowcase, springRibbons;
let allSprings = [];
function tick(nowMs) {
  const dt = Math.min(0.05, (nowMs - lastFrameMs) / 1000);
  lastFrameMs = nowMs;
  clockSec += dt;
  pointerShakeEnergy *= Math.exp(-dt * 4.5);

  const motionScale = prefersReducedMotion ? 0 : 1;
  const isBeingTorn = pack.classList.contains('tearing');
  const verticalTug =
    motionScale && dragSession?.moved && !tearState.p.to
      ? Math.sign(dragSession.dy) * 170 * (1 - 1 / (1 + Math.abs(dragSession.dy) / 170))
      : 0;

  squeezeSpring.to = verticalTug ? -Math.abs(verticalTug) / 90 : isBeingTorn && stageState === 'idle' ? motionScale : 0;

  if (stageState === 'enter' || stageState === 'idle') {
    const dragDamp = dragSession?.moved ? 0.25 : 1;
    const tiltFactor = dragDamp * (prefersReducedMotion ? 0.5 : 1);
    const nx = pointer.inside ? clamp((pointer.x / window.innerWidth) * 2 - 1, -1, 1) : 0;
    const ny = pointer.inside ? clamp((pointer.y / window.innerHeight) * 2 - 1, -1, 1) : 0;

    packPose.y.to = Math.sin(clockSec * 1.4) * 7 * motionScale + verticalTug;
    packPose.ry.to = nx * 22 * tiltFactor;
    packPose.rx.to = -ny * 16 * tiltFactor - squeezeSpring.x * 6;
    packPose.rz.to = Math.sin(clockSec * 0.9) * 1.6 * motionScale - (isBeingTorn && tearState.p.x > 0 ? tearState.dir * tearState.p.x * 3 : 0);

    if (stageState === 'idle' && !dragSession && tearState.p.to < 1 && motionScale && clockSec > nextIdleNudgeSec) {
      packPose.rz.v += (Math.random() < 0.5 ? -1 : 1) * 68;
      if (tearState.p.to > 0) tearState.zAngle.v += 115;
      nextIdleNudgeSec = clockSec + rand(4.2, 7.0);
    }
  }

  if (clockSec > nextBlinkSec) {
    nextBlinkSec = clockSec + rand(2.2, 5.4);
    if (motionScale && !isBeingTorn) triggerBlink(packEyes);
  }

  // 中间这本卡包的瞳孔跟随指针。选包时看见的是轮播副本，撕包时才换成真正的卡包。
  if (pointer.inside) {
    const gazePack = window.__packTearActive || !centerShelfPack ? pack : centerShelfPack;
    const rect = gazePack.getBoundingClientRect();
    const dx = pointer.x - (rect.width ? rect.left + rect.width / 2 : window.innerWidth / 2);
    const dy = pointer.y - (rect.height ? rect.top + rect.height * 0.42 : window.innerHeight / 2);
    const dist = Math.hypot(dx, dy) || 1;
    const maxShift = Math.min(1, dist / 260) * packWidth * 0.035;
    pupilOffset.x.to = (dx / dist) * maxShift;
    pupilOffset.y.to = (dy / dist) * maxShift;
  } else {
    pupilOffset.x.to = pupilOffset.y.to = 0;
  }

  // 240Hz 子步进更新全部弹簧
  if (springCards !== cards || springShowcase !== showcaseCard || springRibbons !== jetRibbons) {
    springCards = cards;
    springShowcase = showcaseCard;
    springRibbons = jetRibbons;
    allSprings = [
      ...Object.values(packPose),
      ...Object.values(pupilOffset),
      tearState.p,
      tearState.zAngle,
      tearState.xAngle,
      squeezeSpring,
      jetGlowSpring,
      ...jetRibbons.map((r) => r.growth),
      ...cards.flatMap((c) => [...Object.values(c.pose), c.flip]),
      ...(showcaseCard ? Object.values(showcaseCard.pose) : []),
    ];
  }
  const substeps = Math.max(1, Math.ceil(dt * 240));
  const subDt = dt / substeps;
  for (let s = 0; s < substeps; s++) {
    for (const sp of allSprings) sp.step(subDt);
  }

  // 撕裂推进、铝箔裂口星火与音效联动
  if (stageState === 'idle' && tearState.p.x > 0) {
    const p = Math.min(1, tearState.p.x);
    const dp = p - tearState.prevP;
    tearState.prevP = p;

    sound.call('setRip', dp > 0 ? Math.pow(dp / Math.max(dt, 0.004) / 4, 0.6) : 0);

    if (dp > 0 && motionScale) {
      packPose.rz.v += rand(-1, 1) * Math.min(dp, 0.02) * 880;
      packPose.y.v += dp * 410;
      tearState.zAngle.v += dp * 290;
      squeezeSpring.v += dp * 19;
      for (const b of jetRibbons) if (b.active) b.growth.v += dp * 6;

      // 沿撕裂尖端实时迸射铝箔金属与虹彩火花
      sparkCarry += dp * 46;
      const emitCount = Math.min(6, Math.floor(sparkCarry));
      if (emitCount > 0) {
        sparkCarry -= emitCount;
        const tipX = tearState.dir > 0 ? p * 100 : 100 - p * 100;
        const tipY = tearYAt(tipX);
        const [wx, wy, wz] = packLocalToStage(tipX, tipY, 8);
        const [sx, sy] = stageToScreen(wx, wy, wz);
        emitScreenSparks(sx, sy, {
          count: emitCount,
          colors: ['#ffffff', '#dce8ff', '#ffd454', '#5ce6ff', '#ff66dc'],
          speedMin: 70,
          speedMax: 250,
          gravity: 640,
          lifeMin: 0.18,
          lifeMax: 0.42,
          scaleMin: 0.45,
          scaleMax: 0.95,
        });
      }
    }

    if (dp > 0 || Math.abs(tearState.p.v) > 0.001) {
      updateTearClips(p);
    }

    const breeze = dragSession ? 0 : motionScale * (Math.sin(clockSec * 5.3) + Math.sin(clockSec * 8.7) * 0.5);
    tearFlap.style.transform = `rotateZ(${(tearState.zAngle.x + breeze) * tearState.dir}deg) rotateX(${tearState.xAngle.x + breeze * 1.5}deg)`;

    if (p > 0.985 && tearState.p.to >= 1) {
      triggerPackBurst();
    }
  }

  // 彩虹光流步进
  jetGlowSpring.to =
    (stageState === 'idle' && tearState.p.x > 0) || ((stageState === 'open' || stageState === 'spread') && !prefersReducedMotion && !jetDrained)
      ? 1
      : 0;
  if (jetGlowSpring.x > 0.003 || jetGlowSpring.to) {
    lightJet.style.opacity = jetGlowSpring.x.toFixed(3);
    stepLightJet(dt);
  }

  // 撕断封口条抛物线飞走
  if (stripFlight) {
    stripFlight.vy += 2600 * dt;
    stripFlight.x += stripFlight.vx * dt;
    stripFlight.y += stripFlight.vy * dt;
    stripFlight.rz += stripFlight.vrz * dt;
    stripFlight.rx += stripFlight.vrx * dt;
    tearFlap.style.transform = `translate3d(${stripFlight.x}px, ${stripFlight.y}px, 0) rotateZ(${stripFlight.rz * tearState.dir}deg) rotateX(${stripFlight.rx}deg)`;
    if (clockSec - openedAtSec > 1.6) {
      stripFlight = null;
      tearFlap.className = 'tear-flap';
    }
  }

  // 空铝箔袋反冲坠落
  if (stageState === 'open' && !packFall && !prefersReducedMotion && clockSec - openedAtSec > dealDelay - .35) {
    packFall = { y: 0, v: (1500 * packHeight) / 420 };
  }
  if (packFall && packFall.y < window.innerHeight) {
    packFall.v += 2800 * dt;
    packFall.y += packFall.v * dt;
    packPose.rz.to = tearState.dir * 9;
  }

  if (pack.style.visibility !== 'hidden') {
    const fallY = packFall ? packFall.y : 0;
    pack.style.transform =
      `translate3d(${packPose.x.x}px, ${packPose.y.x + fallY}px, 0) ` +
      `rotateX(${packPose.rx.x}deg) rotateY(${packPose.ry.x}deg) rotateZ(${packPose.rz.x}deg) ` +
      `scale3d(${1 + 0.03 * squeezeSpring.x}, ${1 - 0.06 * squeezeSpring.x}, 1)`;

    if (!packFall) {
      pack.style.setProperty('--glint-x', clamp(-packPose.ry.x * 0.12, -1.5, 3).toFixed(2));
      pack.style.setProperty('--glint-op', clamp(0.8 - packPose.ry.x * 0.012, 0.45, 1).toFixed(2));
      pack.style.setProperty('--shine-pos', clamp(50 + packPose.ry.x * 1.2, 20, 80).toFixed(1));
      pack.style.setProperty('--shine-op', clamp(0.85 + packPose.rx.x * 0.015, 0.5, 1).toFixed(2));
      pack.style.setProperty('--hue-shift', clamp(packPose.ry.x * 1.2 + packPose.rx.x * 0.8, -22, 22).toFixed(1));
      for (const pEl of packPupils) {
        pEl.style.transform = `translate(${pupilOffset.x.x}px, ${pupilOffset.y.x}px)`;
      }
    }
    if (fallY > window.innerHeight) pack.style.visibility = 'hidden';
  }

  if (!packFall && centerShelfPack) {
    const gaze = `translate(${pupilOffset.x.x}px, ${pupilOffset.y.x}px)`;
    centerShelfPupils.forEach(pEl => {
      pEl.style.transform = gaze;
    });
  }

  if (!packFall) {
    jetAnchorFrozen = { y: packPose.y.x, rx: packPose.rx.x, ry: packPose.ry.x, rz: packPose.rz.x, sq: squeezeSpring.x };
    jetAnchor.style.transform = pack.style.transform;
  } else if (Math.abs(jetAnchorFrozen.rz) + Math.abs(jetAnchorFrozen.rx) + Math.abs(jetAnchorFrozen.sq) > 0.01) {
    const decay = Math.exp(-dt / 0.05);
    jetAnchorFrozen.rz *= decay;
    jetAnchorFrozen.rx *= decay;
    jetAnchorFrozen.ry *= decay;
    jetAnchorFrozen.sq *= decay;
    jetAnchor.style.transform =
      `translate3d(${packPose.x.x}px, ${jetAnchorFrozen.y}px, 0) ` +
      `rotateX(${jetAnchorFrozen.rx}deg) rotateY(${jetAnchorFrozen.ry}deg) rotateZ(${jetAnchorFrozen.rz}deg) ` +
      `scale3d(${1 + 0.03 * jetAnchorFrozen.sq}, ${1 - 0.06 * jetAnchorFrozen.sq}, 1)`;
  }

  groundShadow.style.transform = `translate3d(${packPose.x.x}px, ${packHeight / 2 + 26}px, 0) scale(${1 - packPose.y.x / 300})`;
  groundShadow.style.opacity = String(
    stageState === 'enter' || stageState === 'idle'
      ? clamp(1 - Math.abs(packPose.x.x) / 300, 0, 1)
      : packFall
        ? clamp(1 - packFall.y / 160, 0, 1)
        : 0
  );

  // 卡牌出包、螺旋与扇形交互
  if (stageState === 'open' && !dealStartedAt && prefersReducedMotion) {
    dealStartedAt = clockSec;
    scene.classList.add('flat');
  }
  if (stageState === 'open' && !dealStartedAt && !prefersReducedMotion &&
      chargeStep < TIERS.indexOf(currentPackRoll.topRarity) && clockSec - openedAtSec > .45 + (chargeStep - 1) * .5) {
    SFX.charge(++chargeStep);
    packAura.style.setProperty('--tier-color', TIER_COLORS[chargeStep]);
    referenceBurst(pack, 1);
  }
  if (stageState === 'open' && !dealStartedAt && !prefersReducedMotion && cards.length && clockSec - openedAtSec > dealDelay) {
    beginCardDeal();
  }
  for (const c of cards) if (c.phase === 'dealing') stepCardDeal(c);

  [...cards].sort((a, b) => a.pose.z.x - b.pose.z.x).forEach((c, rankIdx) => {
    c.depthRank = rankIdx + 1;
  });

  const hoveredTarget = binderModal.hidden && (pointer.inside || pointer.tapped) ? hitTestHoveredCard() : null;
  const isPortraitLayout = window.innerHeight > window.innerWidth * 1.15;
  pointer.tapped = false;

  for (const c of cards) {
    const p = c.pose;
    // 翻面跨过 90 度瞬间弹出 3D 角色立绘
    if (!c.frontShown && c.flip.x < 90) {
      c.frontShown = true;
      c.el.classList.add('front-visible');
    }

    if (c.phase === 'fanned') {
      const isZoomed = zoomedCard === c;
      if (c === hoveredTarget) {
        c.touchHoldUntil = clockSec + (pointer.isTouch ? 1.1 : 0);
      }
      const active = isZoomed || c === hoveredTarget || clockSec < c.touchHoldUntil || c.kbFocused;
      c.hovered = active;

      if (c.kbFocused && c !== hoveredTarget) {
        c.hx = 0.5 + Math.sin(clockSec * 1.7) * 0.22 * motionScale;
        c.hy = 0.5 + Math.cos(clockSec * 1.3) * 0.16 * motionScale;
      }

      if (active !== c.wasHovered) {
        c.wasHovered = active;
        c.el.classList.toggle('hovered', active);
        if (active) {
          if (!c.revealed && RARITY_META[c.def.rarity].rank >= 2) {
            sound.call('cardTease', c.def.visualRarity, c.slot);
          } else {
            sound.call('cardHover', c.slot);
          }
        }
      }

      if (motionScale && c.revealed && clockSec > c.nextBlink) {
        c.nextBlink = clockSec + rand(2.2, 5.4);
        triggerBlink(c.eyes, Math.random() < 0.25 ? 2 : 1);
      }

      const f = c.fan;
      const idleWave = clockSec * 0.8 + c.idx * 1.9;
      // 未翻开高罕卡在悬停时带有细微蓄力震颤
      const suspenseTremor =
        !c.revealed && active && motionScale && RARITY_META[c.def.rarity].rank >= 3
          ? Math.sin(clockSec * 44) * (RARITY_META[c.def.rarity].rank - 1.5) * 0.55
          : 0;

      if (isZoomed) {
        p.x.to = 0;
        p.y.to = -window.innerHeight * 0.04;
        p.z.to = 260;
        p.rz.to = 0;
        p.s.to = Math.min(1.32, (window.innerWidth * 0.78) / (packWidth * 0.84));
        p.rx.to = (0.5 - c.hy) * 32;
        p.ry.to = (c.hx - 0.5) * 36;
      } else if (zoomedCard || showcaseCard) {
        p.x.to = f.x * 1.06;
        p.y.to = f.y + 18;
        p.z.to = f.z - 80;
        p.rz.to = f.rz;
        p.s.to = f.s * 0.92;
        p.rx.to = 0;
        p.ry.to = 0;
      } else {
        const tiltSign = c.revealed ? 1 : -1;
        p.x.to = f.x;
        p.s.to = f.s;
        p.y.to = f.y + (active ? -18 : Math.sin(idleWave * 1.2) * 5 * motionScale);
        p.z.to = f.z + (active ? 115 : 0);
        p.rz.to = (active ? f.rz * 0.3 : f.rz) + suspenseTremor;
        p.rx.to = active ? (0.5 - c.hy) * 32 : Math.cos(idleWave * 0.9) * 4 * motionScale;
        p.ry.to = active ? (c.hx - 0.5) * 36 * tiltSign : Math.sin(idleWave) * 8 * motionScale;
      }
    }

    const isFree = c.phase === 'fanned' || c.phase === 'dealing';
    const rx = isFree ? p.rx.x - clamp(p.y.v * 0.006, -8, 8) : packPose.rx.x;
    const tiltRy = isFree ? p.ry.x + clamp(p.x.v * 0.008, -12, 12) : packPose.ry.x;
    const totalRy = tiltRy + c.flip.x;

    c.el.style.transform =
      `translate3d(${p.x.x}px, ${p.y.x}px, ${p.z.x}px) ` +
      `rotateZ(${p.rz.x}deg) rotateX(${rx}deg) rotateY(${totalRy}deg) scale(${p.s.x})`;

    if (isFree) {
      c.elevated = zoomedCard === c || (!zoomedCard && (c.hovered || (c.elevated && p.z.x > c.fan.z + 30)));
    }
    c.el.style.zIndex = String(zoomedCard === c ? 20 : c.elevated ? 10 : c.phase === 'dealing' || isPortraitLayout ? c.depthRank : cards.length - c.idx);

    if (c.phase === 'fanned' && c.frontShown) {
      const nx = clamp(tiltRy / 24, -1, 1);
      const ny = clamp(rx / 24, -1, 1);
      c.faceEl.style.setProperty('--px', (50 + nx * 50).toFixed(1));
      c.faceEl.style.setProperty('--py', (50 - ny * 50).toFixed(1));
      c.faceEl.style.setProperty('--hyp', Math.min(1, Math.hypot(nx, ny)).toFixed(3));
    }
  }

  // 图鉴独立 3D 展示卡更新
  if (showcaseCard) {
    const sp = showcaseCard.pose;
    const active = hoveredTarget === showcaseCard;
    sp.rx.to = active ? (0.5 - showcaseCard.hy) * 32 : Math.cos(clockSec * 1.1) * 6 * motionScale;
    sp.ry.to = active ? (showcaseCard.hx - 0.5) * 36 : Math.sin(clockSec * 0.9) * 14 * motionScale;
    showcaseCard.el.style.transform =
      `translate3d(${sp.x.x}px, ${sp.y.x}px, ${sp.z.x}px) ` +
      `rotateX(${sp.rx.x}deg) rotateY(${sp.ry.x}deg) scale(${sp.s.x})`;
    const nx = clamp(sp.ry.x / 24, -1, 1);
    const ny = clamp(sp.rx.x / 24, -1, 1);
    showcaseCard.faceEl.style.setProperty('--px', (50 + nx * 50).toFixed(1));
    showcaseCard.faceEl.style.setProperty('--py', (50 - ny * 50).toFixed(1));
    showcaseCard.faceEl.style.setProperty('--hyp', Math.min(1, Math.hypot(nx, ny)).toFixed(3));
  }

  if (stageState === 'open' && dealStartedAt && cards.every(c => c.phase === 'fanned')) {
    stageState = 'spread';
    updateDockButtons();
    if (openedByKeyboard) (flipAllBtn.hidden ? againBtn : flipAllBtn).focus();
  }

  // 绘制纸屑、火花与翻牌冲击波
  if (confettiDirty) {
    ctx2d.setTransform(1, 0, 0, 1, 0, 0);
    ctx2d.clearRect(0, 0, confettiCanvas.width, confettiCanvas.height);
    confettiDirty = false;
  }

  const dpr = confettiCanvas.width / window.innerWidth;
  const originX = window.innerWidth / 2;
  const originY = window.innerHeight * 0.4;
  const deg = Math.PI / 180;

  // 1. 冲击波扩散光环
  if (shockRings.length) {
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    shockRings = shockRings.filter((ring) => {
      ring.age += dt;
      if (ring.age < 0) return true;
      const u = ring.age / ring.life;
      if (u >= 1) return false;
      const ease = 1 - Math.pow(1 - u, 3);
      const r = ring.r0 + (ring.r1 - ring.r0) * ease;
      ctx2d.save();
      ctx2d.globalAlpha = Math.pow(1 - u, 1.6) * 0.9;
      ctx2d.strokeStyle = ring.color;
      ctx2d.lineWidth = Math.max(0.5, ring.width * (1 - u * 0.7));
      ctx2d.beginPath();
      ctx2d.arc(ring.x, ring.y, r, 0, Math.PI * 2);
      ctx2d.stroke();
      ctx2d.restore();
      confettiDirty = true;
      return true;
    });
  }

  // 2. 四芒星火花粒子
  if (sparkParticles.length) {
    sparkParticles = sparkParticles.filter((sp) => {
      sp.age += dt;
      if (sp.age >= sp.life) return false;
      sp.vy += sp.gravity * dt;
      sp.vx *= 1 - Math.min(0.9, 2.4 * dt);
      sp.x += sp.vx * dt;
      sp.y += sp.vy * dt;
      sp.rot += sp.spin * dt;
      const u = sp.age / sp.life;
      const k = dpr * sp.scale * (1 - u * 0.65);
      const cr = Math.cos(sp.rot);
      const sr = Math.sin(sp.rot);
      ctx2d.setTransform(k * cr, k * sr, -k * sr, k * cr, sp.x * dpr, sp.y * dpr);
      ctx2d.globalAlpha = Math.pow(1 - u, 1.25);
      ctx2d.fillStyle = sp.color;
      ctx2d.fill(STAR_SPARK_PATH);
      ctx2d.globalAlpha = 1;
      confettiDirty = true;
      return true;
    });
  }

  // 3. 3D 翻滚彩纸屑
  confettiBits = confettiBits.filter((b) => {
    if (b.age === undefined || (b.age += dt) < 0) return true;
    if (b.insidePouch) {
      b.ly -= (b.upSpeed * dt / packHeight) * 100;
      b.rot += b.spin * dt;
      if (b.ly > tearYAt(b.lx)) return true;
      [b.x, b.y, b.z] = packLocalToStage(b.lx, b.ly, b.lz);
      b.insidePouch = false;
      b.age = 0;
      b.rot0 = b.rot;
      b.vx = Math.sin(b.spreadAngle) * b.burstSpeed;
      b.vy = -Math.cos(b.spreadAngle) * b.burstSpeed;
      b.vz = rand(0, 160);
    }

    b.z += b.vz * dt;
    b.vy += 2600 * dt;
    b.vx += (Math.sin(b.phase) * b.flutterAmp + b.driftX) * dt;

    const speed = Math.hypot(b.vx, b.vy);
    const dragFactor = 1 / (1 + b.dragCoeff * Math.min(1, 0.06 + b.age / 0.45) * speed * dt);
    const tumbleRate = 0.35 + speed / 800;

    b.vx *= dragFactor;
    b.vy *= dragFactor;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.rot += b.spin * tumbleRate * dt;
    b.phase += 7 * tumbleRate * dt;

    if (b.y >= window.innerHeight / 2 + 40) return false;

    const persp = 1400 / (1400 - b.z);
    const k = dpr * persp * b.scale;
    const cr = Math.cos(b.rot * deg);
    const sr = Math.sin(b.rot * deg);
    const foreshorten = Math.cos((b.rot - b.rot0) * 0.7 * deg);

    ctx2d.setTransform(k * cr, k * sr, -k * sr * foreshorten, k * cr * foreshorten, (originX + b.x * persp) * dpr, (originY + (window.innerHeight * 0.1 + b.y) * persp) * dpr);
    ctx2d.fillStyle = b.color;
    ctx2d.fill(CONFETTI_SHAPES[b.shapeIdx]);
    confettiDirty = true;
    return true;
  });

  requestAnimationFrame(tick);
}

measureStage();
enterFreshPack();
window.addEventListener('socialcards', () => { CARD_POOL = wordState.words.map((word, index) => wordCard(word, index)); syncPackGodVisual(); });
window.addEventListener('packshelfsound', event => {
  const { kind, value } = event.detail || {};
  if (kind === 'tick') sound.call('shelfTick', value);
  else if (kind === 'glide') sound.call('shelfGlide', value || 0);
  else if (kind === 'settle') sound.call('shelfSettle', value);
});
window.addEventListener('wordbookchange', () => {
  if (drawPending) return;
  for (const c of cards) c.el.remove();
  cards = []; closeBinder();
  CARD_POOL = wordState.words.map((word, index) => wordCard(word, index));
  syncBookMascot();
  binderState = wordState.state;
  drawRequestID = null;
  enterFreshPack({ quiet: true });
  $('#binderTitle').textContent = wordState.book.name + ' · 我的卡片';
});
$('#binderTitle').textContent = wordState.book.name + ' · 我的卡片';
requestAnimationFrame(tick);

// 从创业主页的账号入口进入时，打开现有登录 / 个人资料界面。
finishLoading();
if (window.location.hash === '#account') {
  document.querySelector('#accountBtn').click();
  history.replaceState(null, '', window.location.pathname + window.location.search);
}
