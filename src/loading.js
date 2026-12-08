import { clips } from './speech-clips.js';

const root = document.documentElement;
const panel = document.querySelector('#assetLoader');
const bar = document.querySelector('#assetProgress');
const percent = document.querySelector('#assetPercent');
const message = document.querySelector('#assetMessage');
let failed = false;

export function loadingProgress(value, text) {
  if (failed) return;
  bar.value = value;
  percent.textContent = Math.floor(value) + '%';
  message.textContent = text;
}

export function failLoading() {
  failed = true;
  message.textContent = '加载未完成，请检查网络后重试';
  document.querySelector('#assetRetry').hidden = false;
}

export function finishLoading() {
  loadingProgress(100, '准备好了');
  for (const el of document.body.children) {
    if (el.dataset.loadingInert === 'true') {
      el.inert = false;
      delete el.dataset.loadingInert;
    }
  }
  root.removeAttribute('data-app-loading');
  document.body.removeAttribute('aria-busy');
  panel.remove();
}

async function batch(items, task) {
  let next = 0;
  let stopped = false;
  await Promise.all(Array.from({ length: Math.min(8, items.length) }, async () => {
    while (!stopped && next < items.length) {
      try { await task(items[next++]); }
      catch (error) { stopped = true; throw error; }
    }
  }));
}

async function loadImage(src) {
  const image = new Image();
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('图片加载超时')), 45000);
    image.onload = () => { clearTimeout(timer); resolve(); };
    image.onerror = () => { clearTimeout(timer); reject(new Error('图片加载失败')); };
    image.src = src;
  });
  await image.decode();
}

export async function preloadDrawAssets(words, onProgress = () => {}) {
  const sources = [...new Set(words.map(word => word.image).filter(Boolean))];
  const audio = new Set(words.flatMap(word => [clips[word.word], clips[word.example]]).filter(Boolean));
  const jobs = sources.map(src => () => loadImage(src));
  for (const src of audio) jobs.push(async () => {
    const res = await fetch(src, { signal: AbortSignal.timeout(45000) });
    if (!res.ok) throw new Error('音频加载失败');
    await res.arrayBuffer();
  });
  let done = 0;
  await batch(jobs, async job => {
    await job();
    onProgress(++done / jobs.length, done, jobs.length);
  });
}

export async function preloadAssets(state, mascotImage) {
  // Card photos stay in MySQL until the user actually draws a card.
  const sources = new Set([mascotImage]);
  for (const book of state.books) {
    const animation = typeof book.animation === 'string' ? JSON.parse(book.animation) : book.animation;
    sources.add(animation?.image || `/api/book-animation/${book.id}`);
  }
  for (const image of document.images) {
    if (image.getAttribute('src') && !image.src.includes('/api/card-image/')) sources.add(image.currentSrc || image.src);
  }
  const jobs = [...sources].filter(Boolean).map(src => () => loadImage(src));
  jobs.push(() => document.fonts.ready);
  let done = 0;
  await batch(jobs, async job => {
    await job();
    loadingProgress(5 + (++done / jobs.length) * 93, `正在准备展台素材 ${done} / ${jobs.length}`);
  });
}
