import { createRegionPicker } from './region-picker.js?v=2';
import { TIERS, TIER_COLORS } from './card-effects.js?v=4';
import { avatarSvg } from './avatar.js?v=1';
import { mountAuth } from './auth.js?v=1';
const avatarURL = svg => 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg || '');
const portraitSrc = user => user ? `/api/avatar?v=${user.avatarRev || 1}` : avatarURL(avatarSvg('prism-guest'));
export async function api(path, data) {
  const formData = typeof FormData !== 'undefined' && data instanceof FormData;
  const res = await fetch('/api/' + path, { method: data === undefined ? 'GET' : 'POST', credentials: 'same-origin', headers: data === undefined || formData ? {} : { 'Content-Type': 'application/json' }, body: data === undefined ? undefined : formData ? data : JSON.stringify(data) });
  const value = await res.json().catch(() => ({ error: '服务响应异常，请稍后重试' }));
  if (!res.ok) { const error = new Error(value.error || '请求失败'); error.status = res.status; throw error; }
  return value;
}
export const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export const wordState = { loading: false, user: null, book: null, books: [], words: [], state: { owned: {}, packsOpened: 0, pitySinceUltra: 0 } };
export function wordCard(word, index = 0, book = wordState.book) {
  const colors = {N:['#244b58','#b8ccc3'],R:['#23485d','#95c7ee'],SR:['#403650','#b6a1e1'],SSR:['#69512a','#ebce86'],UR:['#613c4c','#eaa3bc'],LR:['#234f49','#a4eee1']};
  const aliases={common:'N',rare:'R',holo:'SR',ultra:'SSR',secret:'LR'};
  const rarity = colors[word.rarity] ? word.rarity : (aliases[word.rarity]||'N');
  const [base, accent] = colors[rarity];
  return { ...word, categoryName: word.category || book?.name, id: String(word.id), name: escapeHTML(word.word), tag: escapeHTML(book?.code || ''), trait: escapeHTML(word.meaning), serial: word.builtIn ? '' : String(word.serial || String(index + 1).padStart(3,'0')).split('/')[0], rarity, rarityMark: '✦'.repeat(TIERS.indexOf(rarity)+1), rarityLabel: rarity, rarityName: ({N:'普通',R:'稀有',SR:'超稀有',SSR:'史诗',UR:'传说',LR:'神话'})[rarity], visualRarity: ({N:'common',R:'rare',SR:'holo',SSR:'ultra',UR:'secret',LR:'secret'})[rarity], frameBg: `linear-gradient(145deg, ${accent}, ${base} 45%, ${accent})`, plaqueBg: '#101b26', edgeColor: accent, textColor: '#f4f4f0', windowBg: `radial-gradient(ellipse at 30% 20%, ${base}, #0b1420)`, character: { image: 'assets/characters/mascot.png', rigged: false } };
}
export function buildCardMarkup(def, { showNew = false } = {}) {
  const e = escapeHTML;
  const tier = TIERS.includes(def.rarity) ? def.rarity : 'N';
  const category = def.categoryName || def.phonetic || wordState.book?.name || '';
  const builtInPortrait = def.builtIn && category === '社交' && def.image;
  const imageURL = def.image;
  const hue = Array.from(def.word || '').reduce((h, ch) => (h * 31 + ch.codePointAt(0)) % 360, 0);
  const surface = `surface r-${tier} h-${tier}`;
  return `<div class="card-back reference-skin"><div class="${surface}"><div class="back"><div class="back-in">
    <div class="back-pattern"></div><div class="back-emblem"><span>寄语</span></div></div></div></div></div>
    <div class="card-face reference-skin"><div class="${surface}"><div class="face"><div class="face-in">
      <div class="art${imageURL ? ' loaded' : ''}${builtInPortrait ? ' builtin-portrait' : ''}" style="--h:${hue}">
        ${imageURL ? `<img alt="" draggable="false" src="${e(imageURL)}">` : ''}
        <div class="art-tint"></div><span class="new-badge" ${showNew ? '' : 'hidden'}>NEW!</span>
      </div>
      <div class="gem"><b class="${tier.length >= 3 ? 'l3' : ''}">${tier}</b></div>
      <div class="dtag" title="${e(def.city || category)}">${e(def.city || category)}</div>
      <div class="plate-w"><div class="plate"><div class="word" style="--len:${Math.max(1, [...def.word].length)}">${e(def.word)}</div></div></div>
      <div class="text"><div class="mean">${e(def.meaning.length > 256 ? def.meaning.slice(0,256) + '…' : def.meaning)}</div><div class="ex"><p> ${def.builtIn ? '系统生成' : `作者 ${e(def.author || '广场')}`}</p>
      <p class="zh">首位获得 ${e(def.firstFinder || '暂无')}${def.firstNote ? ' · ' + e(def.firstNote) : ''}</p></div></div>
      <div class="foot"><span class="stars">${'★'.repeat(TIERS.indexOf(tier) + 1)}</span><span>${e(def.rarityName)}${def.serial ? ` · NO. ${e(def.serial)}` : ''}</span></div>
      <div class="frame-line">${'<i class="cn"></i>'.repeat(4)}</div></div>
      <div class="holo"></div><div class="glare"></div></div></div></div>`;
}
export function cardStatusLabel(item) {
  if (!item) return '';
  if (item.newCategory) return item.status === 'rejected' ? '未通过' : '分类审核中';
  if (item.status === 'pending') return '审核中';
  if (item.status === 'rejected') return '未通过';
  return '';
}
export function faceDef(item, kind = '') {
  const index = wordState.words.findIndex(word => String(word.id) === String(item?.id));
  if (index >= 0 && item?.status !== 'pending' && item?.status !== 'rejected' && !item?.newCategory) {
    const def = wordCard(wordState.words[index], index);
    if (kind === 'firsts' && !def.firstNote) def.mineFirst = true;
    return def;
  }
  const user = wordState.user;
  const request = String(item?.id || '').startsWith('request');
  return wordCard({
    id: item?.id, category: item?.category,
    word: item?.title || item?.word || '',
    meaning: item?.body || item?.meaning || '',
    phonetic: item?.phonetic || item?.category || '',
    rarity: item?.rarity || 'N',
    author: item?.author || (kind === 'created' ? (user?.nickname || user?.username || '我') : '广场'),
    city:item?.city, socialAccount:item?.socialAccount,
    authorBio: item?.authorBio || '',
    shareProfile: Boolean(item?.shareProfile),
    authorAvatar: item?.shareProfile && !request ? `/api/card-author/${item.id}` : '',
    image: item?.image || '',
    firstFinder: item?.firstFinder || (kind === 'firsts' ? (user?.nickname || user?.username || '') : ''),
    firstNote: item?.note || item?.firstNote || '',
    mineFirst: (kind === 'firsts' && !item?.note && !request) || Boolean(item?.mineFirst),
    status: item?.status || '',
    newCategory: Boolean(item?.newCategory),
    serial: Number.isFinite(Number(item?.id)) ? String(item.id).padStart(3, '0') : '',
  }, Math.max(index, 0));
}
export function packCardThumb(def, { locked = false, count = 0, badge = '', source = '' } = {}) {
  const tier = TIER_COLORS[TIERS.indexOf(def.rarity)] || TIER_COLORS[0];
  const shell = `<div class="card tier-${def.rarity} rarity-${def.visualRarity} ${locked ? 'unrevealed' : 'revealed front-visible'}" style="--card-frame-bg:${def.frameBg};--card-window-bg:${def.windowBg};--card-edge-color:${def.edgeColor};--card-plaque-bg:${def.plaqueBg || '#101b26'};--card-text-color:${def.textColor || '#f4f4f0'};--tier-color:${tier}">${buildCardMarkup(locked ? { ...def, image: '' } : def)}</div>`;
  const extra = `${count > 1 ? `<span class="pack-card-count">×${count}</span>` : ''}${badge ? `<span class="pack-card-badge">${escapeHTML(badge)}</span>` : ''}${locked ? `<span class="pack-card-lock">未收集</span>${def.serial ? `<span class="pack-card-serial">NO. ${escapeHTML(def.serial)}</span>` : ''}` : ''}`;
  return `<button type="button" class="pack-card-thumb${locked ? ' is-locked' : ''}${badge === '未通过' ? ' is-rejected' : ''}" data-source="${escapeHTML(source)}" data-card-id="${escapeHTML(def.id)}" ${locked ? 'disabled' : ''} aria-label="${escapeHTML(locked ? '未收集 ' + (def.serial || '') : def.word)}">${shell}${extra}</button>`;
}
export function notify(message) { const el = document.querySelector('#wordToast'); el.textContent = message; el.hidden = false; clearTimeout(notify.timer); notify.timer = setTimeout(() => el.hidden = true, 5000); }
const faceEye = `<svg class="rig-pupil" viewBox="0 0 24 28" aria-hidden="true"><ellipse cx="12" cy="14" rx="9.5" ry="11.5" fill="#1b1417"/><circle cx="8.5" cy="9.5" r="3.3" fill="#ffffff"/><circle cx="15.5" cy="18.2" r="1.4" fill="#ffffff" fill-opacity="0.85"/></svg>`;
const faceMouth = `<svg viewBox="0 0 28 14" width="100%" height="100%" aria-hidden="true"><path d="M4 4.5 Q14 13 24 4.5" fill="none" stroke="#1b1417" stroke-width="3.2" stroke-linecap="round"/></svg>`;
function packFaceMarkup(animation, bookId) {
  const src = animation?.image || `/api/book-animation/${bookId}`;
  const body = `<img class="char-body" src="${src}" alt="">`;
  if (!animation?.eyeLeft || !animation?.eyeRight || !animation?.mouth) return `<div class="book-mascot-rig">${body}</div>`;
  const eye = (part) => `<i class="rig-eye" style="left:${part.x}%;top:${part.y}%;width:${part.size}%">${faceEye}</i>`;
  const mouth = `<i class="rig-mouth" style="left:${animation.mouth.x}%;top:${animation.mouth.y}%;width:${animation.mouth.width}%">${faceMouth}</i>`;
  return `<div class="book-mascot-rig">${body}${eye(animation.eyeLeft)}${eye(animation.eyeRight)}${mouth}</div>`;
}
export let centerShelfPack = null;
export let centerShelfPupils = [];

export async function initWordApp() {
  const selector = document.querySelector('#packShelf');
  wordState.books = await api('books');
  if (!wordState.books.length) throw new Error('暂时没有可用分类');
  const packColors = [['#1e38dc','#7ba2ff','#081042'],['#cc292b','#ff8566','#3d070c'],['#5928db','#b594ff','#180742'],['#0b7d5e','#63ebb9','#04291f'],['#c42b74','#ff91c7','#3d0823'],['#1d2336','#8a9bc4','#070912']];
  wordState.books.forEach((book, index) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'shelf-pack';
    button.setAttribute('aria-hidden', 'false');
    button.dataset.book = String(book.id);
    button.dataset.index = String(index);
    const [color, highlight, shadow] = packColors[index % packColors.length];
    button.style.setProperty('--pack-color', color);
    button.style.setProperty('--pack-highlight', highlight);
    button.style.setProperty('--pack-shadow', shadow);
    const face = document.querySelector('#pack .pouch-face.front').cloneNode(true);
    face.querySelector('#brandLogo').textContent = book.name;
    face.querySelector('#editionTag').textContent = book.code;
    face.querySelector('#footLeft').textContent = book.total + ' 张卡';
    face.querySelector('#footRight').textContent = '5 WORD CARDS';
    const slot = face.querySelector('#mascotSlot');
    const animation = typeof book.animation === 'string' ? JSON.parse(book.animation) : book.animation;
    slot.dataset.motion = animation?.motion === 'orbit' ? 'orbit' : 'float';
    slot.style.setProperty('--mascot-duration', `${Math.max(2, Math.min(10, Number(animation?.duration) || 4))}s`);
    slot.innerHTML = packFaceMarkup(animation, book.id);
    face.querySelectorAll('[id]').forEach(node => node.removeAttribute('id'));
    const replica = document.createElement('div');
    replica.className = 'shelf-pack-replica';
    replica.append(face);
    button.setAttribute('aria-label','选择' + book.name);
    button.append(replica);
    selector.append(button);
  });
  const items = [...selector.querySelectorAll('.shelf-pack')];
  const pupils = items.map(item => item.querySelectorAll('.rig-pupil'));
  const packElement = document.querySelector('#pack');
  let packWidth = packElement.offsetWidth || 260;
  new ResizeObserver(() => { packWidth = packElement.offsetWidth || 260; }).observe(packElement);
  const scene = document.querySelector('#scene');
  const stage = document.querySelector('#stage');
  const arc = document.createElement('div');
  arc.className = 'pack-arc';
  arc.innerHTML = '<svg viewBox="0 0 360 72" aria-hidden="true"><path class="pack-arc-glow" d="M24 58 Q180 6 336 58"/><path class="pack-arc-track" d="M24 58 Q180 6 336 58"/><circle class="pack-arc-thumb" r="6" cx="180" cy="58"/></svg>';
  selector.append(arc);
  const arcSvg = arc.querySelector('svg');
  const arcThumb = arc.querySelector('.pack-arc-thumb');
  const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let selected = 0;
  let progress = 0;
  let target = 0;
  let velocity = 0;
  let dragging = false;
  let scrubbing = false;
  let pointer = null;
  let suppressClick = false;
  let lastFrame = performance.now();
  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
  const spacingOf = () => {
    return Math.min(window.innerWidth * 0.3, Math.max(packWidth * 0.86, 132));
  };
  function cover(offset, spacing) {
    const distance = Math.abs(offset);
    const edge = window.innerWidth < 740 ? 0.52 : 0.64;
    const scale = Math.max(0.36, 1 - Math.min(distance, 1) * (1 - edge) - Math.max(0, distance - 1) * 0.08);
    const span = Math.min(distance, 1) * spacing + Math.max(0, distance - 1) * spacing * 0.64;
    return {
      scale,
      x: Math.sign(offset) * span,
      y: distance * 16,
      z: distance < 1 ? -distance * 30 : -30 - (distance - 1) * 110,
      rot: clamp(-offset * 24, -38, 38),
      opacity: distance > 3.15 ? 0 : 1 - Math.max(0, distance - 2.15) * 0.55,
    };
  }
  function placeThumb() {
    const count = Math.max(items.length - 1, 1);
    const t = items.length < 2 ? 0.5 : clamp(progress / count, 0, 1);
    const p0 = { x: 24, y: 58 }, p1 = { x: 180, y: 6 }, p2 = { x: 336, y: 58 };
    const u = 1 - t;
    arcThumb.setAttribute('cx', u * u * p0.x + 2 * u * t * p1.x + t * t * p2.x);
    arcThumb.setAttribute('cy', u * u * p0.y + 2 * u * t * p1.y + t * t * p2.y);
  }
  function markSelected() {
    selected = Math.max(0, wordState.books.findIndex(book => book.id === wordState.book.id));
    items.forEach((item, index) => {
      item.hidden = false;
      item.setAttribute('aria-pressed', String(index === selected));
    });
    if (!dragging && !scrubbing) target = selected;
    if (!markSelected.ready) { progress = target = selected; velocity = 0; markSelected.ready = true; }
  }
  let previousProgress;
  let previousSpacing;
  let previousNarrow;
  let poses = [];
  function layout(now) {
    const dt = Math.min(0.034, (now - lastFrame) / 1000 || 0.016);
    lastFrame = now;
    const maxIndex = Math.max(items.length - 1, 0);
    if (reducedMotion && !dragging && !scrubbing) {
      progress = target;
      velocity = 0;
    } else if (!reducedMotion) {
      const chasing = dragging || scrubbing;
      const stiffness = chasing ? 340 : 108;
      const damping = chasing ? 36 : 21;
      velocity += (target - progress) * stiffness * dt;
      velocity *= Math.exp(-damping * dt);
      progress += velocity * dt;
      if (!chasing && Math.abs(target - progress) < 0.03 && Math.abs(velocity) < 0.22) { progress = target; velocity = 0; }
    }
    progress = clamp(progress, -0.28, maxIndex + 0.28);
    if (scene) scene.style.visibility = selector.hidden || window.__packTearActive ? '' : 'hidden';
    const time = now / 1000;
    const spacing = spacingOf();
    const narrow = window.innerWidth < 740;
    const poseChanged = progress !== previousProgress || spacing !== previousSpacing || narrow !== previousNarrow;
    if (poseChanged) poses = items.map((_, index) => cover(index - progress, spacing));
    centerShelfPack = null;
    items.forEach((item, index) => {
      const offset = index - progress;
      const pose = poses[index];
      const away = Math.abs(offset);
      const bob = !reducedMotion && away > 0.22 ? Math.sin(time * 1.55 + index * 0.85) * 7 : 0;
      const sway = !reducedMotion && away > 0.22 ? Math.sin(time * 1.05 + index) * 3.2 : 0;
      item.style.transform = `translate3d(${pose.x}px, ${pose.y + bob}px, ${pose.z}px) rotateY(${pose.rot + sway}deg) scale(${pose.scale})`;
      if (poseChanged) {
        item.style.opacity = String(pose.opacity);
        item.style.zIndex = String(Math.round(400 / (away + 0.12)));
      }
      const centered = away < 0.45;
      if (centered) {
        centerShelfPack = item;
        centerShelfPupils = pupils[index];
      }
      if (item.classList.contains('is-center') !== centered) {
        item.classList.toggle('is-center', centered);
        if (!centered) pupils[index].forEach(pupil => { pupil.style.transform = ''; });
      }
      item.style.visibility = window.__packTearActive && away < 0.4 ? 'hidden' : 'visible';
    });
    if (!reducedMotion && (!layout.nextBlink || now > layout.nextBlink)) {
      layout.nextBlink = now + 1800 + Math.random() * 2400;
      const blinker = items[Math.floor(Math.random() * items.length)];
      blinker?.querySelectorAll('.rig-eye').forEach(eye => eye.animate(
        [{ scale: '1 1' }, { scale: '1 0.08' }, { scale: '1 1' }],
        { duration: 165, easing: 'cubic-bezier(0.77, 0, 0.175, 1)' }
      ));
    }
    if (progress !== previousProgress) placeThumb();
    previousProgress = progress;
    previousSpacing = spacing;
    previousNarrow = narrow;
    if (arc.hidden !== selector.hidden) arc.hidden = selector.hidden;
    const detent = Math.round(progress);
    const moving = dragging || scrubbing || Math.abs(velocity) > 0.08;
    if (layout.detent == null) layout.detent = detent;
    if (moving) layout.moved = true;
    if (layout.moved && detent !== layout.detent && now - (layout.tickAt || 0) > 80) {
      const dir = detent > layout.detent ? 1 : -1;
      layout.detent = detent;
      layout.tickAt = now;
      shelfSound('tick', { dir, index: clamp(detent, 0, maxIndex) });
    }
    if (layout.moved && moving && now - (layout.glideAt || 0) > 60) {
      layout.glideAt = now;
      shelfSound('glide', Math.abs(velocity) || (dragging ? 0.7 : 0.35));
    }
    const resting = !dragging && !scrubbing && Math.abs(velocity) < 0.018 && Math.abs(progress - target) < 0.012;
    if (resting) {
      if (!layout.resting && layout.moved) shelfSound('settle', { index: clamp(Math.round(progress), 0, maxIndex) });
      layout.resting = true;
      layout.detent = Math.round(progress);
    } else if (moving) layout.resting = false;
    if (!dragging && !scrubbing && !wordState.loading && Math.abs(velocity) < 0.05 && Math.abs(progress - target) < 0.02) {
      const index = clamp(Math.round(progress), 0, maxIndex);
      if (index !== selected) switchTo(index);
    }
    requestAnimationFrame(layout);
  }
  function shelfSound(kind, value) {
    window.dispatchEvent(new CustomEvent('packshelfsound', { detail: { kind, value } }));
  }
  const saved = localStorage.getItem('wordprism-book');
  await selectBook(wordState.books.find(book => String(book.id) === saved)?.id ?? wordState.books[0].id);
  markSelected();
  try { wordState.user = await api('me'); } catch (e) { if (e.status !== 401) throw e; }
  if (wordState.user) await refreshCollection();
  updateAccount();
  const invite = new URLSearchParams(location.search).get('invite') || '';
  const studioAuth = mountAuth({
    invite,
    onSuccess: async user => {
      wordState.user = user;
      await refreshCollection();
      updateAccount();
      window.dispatchEvent(new Event('wordbookchange'));
      notify('登录成功，收藏将自动保存到账号');
    },
  });
  openAuthDialog = () => studioAuth.open(studioAuth.resume());
  if (invite && !wordState.user) studioAuth.open('register');
  const profileDialog = document.querySelector('#profileDialog');
  const me = { data: null };
  let avatarPreviewURL = '';
  const fillProfile = () => {
    const user = wordState.user;
    if (!user) return;
    document.querySelector('#profileAvatar').src = portraitSrc(user);
    document.querySelector('#avatarPreview').src = avatarPreviewURL || portraitSrc(user);
    document.querySelector('#profileName').textContent = user.nickname || user.username;
    document.querySelector('#profileBio').textContent = user.bio || '还没有简介，写一句让别人认识你';
    document.querySelector('#profileBio').classList.toggle('is-empty', !user.bio);
    document.querySelector('#profileHandle').textContent = '@' + user.username + (me.data?.joined ? ` · ${me.data.joined} 加入` : '');
    document.querySelector('#meBinderMeta').textContent = `${wordState.book.name} · ${Object.keys(wordState.state.owned || {}).length} / ${wordState.words.length}`;
    document.querySelector('#meAdminAction').hidden = !user.isAdmin;
    const profileForm = document.querySelector('#profileForm');
    profileForm.nickname.value = user.nickname || user.username;
    profileForm.bio.value = user.bio || '';
    document.querySelector('#bioCount').textContent = `${[...profileForm.bio.value].length} / 80`;
  };
  const countUp = (selector, value) => {
    const el = document.querySelector(selector);
    const start = Number(el.textContent) || 0;
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || start === value) { el.textContent = value; return; }
    const began = performance.now();
    const step = now => {
      const t = Math.min(1, (now - began) / 650);
      el.textContent = String(Math.round(start + (value - start) * (1 - Math.pow(1 - t, 3))));
      if (t < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  };
  const loadOverview = async () => {
    try {
      const userId = wordState.user?.id;
      const data = await api('me/overview');
      if (!wordState.user || wordState.user.id !== userId) return;
      me.data = data;
      wordState.overview = me.data;
      const s = me.data.stats;
      countUp('#meStatCollected', s.collected);
      countUp('#meStatPacks', s.packs);
      countUp('#meStatCreated', s.approved);
      countUp('#meStatFirsts', s.firsts);
      fillProfile();
      window.dispatchEvent(new Event('overviewchange'));
    } catch (e) { notify(e.message); }
  };
  const loadRemainingPacks = async () => {
    const stat = document.querySelector('#meStatRemaining');
    const userId = wordState.user?.id;
    stat.textContent = '—';
    stat.removeAttribute('title');
    try {
      const tasks = await api('tasks');
      if (wordState.user?.id !== userId) return;
      stat.textContent = String(tasks.daily + tasks.bonus);
      stat.title = `免费 ${tasks.daily} 包，额外 ${tasks.bonus} 包`;
    } catch {
      if (wordState.user?.id === userId) stat.title = '暂时无法读取开包次数';
    }
  };
  window.addEventListener('requestoverview', loadOverview);
  const showMeView = name => {
    profileDialog.querySelectorAll('[data-me-view]').forEach(view => {
      const active = view.dataset.meView === name;
      view.hidden = !active;
      if (active) view.classList.add('is-entering'), requestAnimationFrame(() => requestAnimationFrame(() => view.classList.remove('is-entering')));
    });
    profileDialog.dataset.view = name;
  };
  profileDialog.addEventListener('click', event => {
    if (event.target === profileDialog) { profileDialog.close(); return; }
    const go = event.target.closest('[data-me-go]');
    if (go) { showMeView(go.dataset.meGo); return; }
    if (event.target.closest('[data-me-back]')) { showMeView('home'); return; }
    if (event.target.closest('[data-me-collection]')) {
      profileDialog.close();
      window.dispatchEvent(new Event('openmycollection'));
      return;
    }
    const action = event.target.closest('[data-me-action]')?.dataset.meAction;
    if (!action) return;
    profileDialog.close();
    if (action === 'admin') { location.assign('/admin.html'); return; }
    if (action === 'tasks') { openTasks(); return; }
    document.querySelector({ create: '#createCardBtn', binder: '#binderBtn', odds: '#shakeBtn' }[action])?.click();
  });
  const tasksDialog = document.querySelector('#tasksDialog');
  const inviteURL = document.querySelector('#inviteURL');
  const copyInvite = document.querySelector('#copyInvite');
  async function openTasks() {
    const balance = document.querySelector('#taskBalance');
    balance.textContent = '正在加载';
    inviteURL.value = '';
    copyInvite.disabled = true;
    document.querySelector('#followMissionList').replaceChildren();
    tasksDialog.showModal();
    try {
      const task = await api('tasks');
      balance.textContent = `今日免费剩余 ${task.daily} 次 · 额外 ${task.bonus} 次 · 已邀请 ${task.invites} 人`;
      inviteURL.value = new URL('/?invite=' + encodeURIComponent(task.code), location.origin).href;
      copyInvite.disabled = false;
      renderFollowMissions(task.followMissions);
      document.querySelector('#publishRewardCount').textContent = `已获得 ${task.publishedRewards} 张卡片的发布奖励，共 ${task.publishedRewards * task.publishReward} 次开包。`;
    } catch (error) { balance.textContent = error.message; }
  }
  function renderFollowMissions(missions) {
    const mobile = matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent);
    document.querySelector('#followMissionList').innerHTML = missions.map(m => `<section class="task-card" data-follow-platform="${escapeHTML(m.platform)}">
      <div class="task-card-head"><h3>关注开发者${escapeHTML(m.name)}</h3><span class="task-reward">+${m.reward} 次开包</span></div>
      <p class="task-help">每个账号仅限一次${m.granted ? ' · 已发放奖励' : m.code ? ' · 等待开发者确认' : ''}</p>
      <ol class="task-steps"><li>点击链接或扫码，关注开发者的${escapeHTML(m.name)}账号。</li><li>生成专属口令并复制；手机端请长按口令手动复制。</li><li>在${escapeHTML(m.name)}私信开发者发送口令，开发者核实后会将 10 次开包发放到你的账号。</li></ol>
      <div class="task-follow-actions"><a class="me-chip-btn" href="${escapeHTML(m.url)}" target="_blank" rel="noopener noreferrer">前往${escapeHTML(m.name)}关注 ↗</a><details><summary>扫码关注</summary><img src="${escapeHTML(m.qr)}" alt="开发者${escapeHTML(m.name)}二维码" loading="lazy" width="180" height="180"></details></div>
      ${m.code ? `<label class="task-code-label">你的专属口令<input class="task-code" aria-label="${escapeHTML(m.name)}任务口令" readonly value="${escapeHTML(m.code)}"></label><button type="button" class="me-chip-btn" data-copy-follow>${mobile ? '选中口令，手动复制' : '复制口令'}</button><p class="task-copy-status task-help" role="status">${mobile ? '手机端请长按口令，选择“复制”，然后到私信中粘贴发送。' : '复制后请在对应平台私信开发者，口令无需发送给其他人。'}</p>` : `<button type="button" class="me-chip-btn" data-generate-follow>生成专属口令</button>`}
      ${m.granted ? '<p class="task-completed">已完成 · 已赠送 10 次开包</p>' : ''}
    </section>`).join('');
  }
  document.querySelector('#followMissionList').onclick = async event => {
    const card = event.target.closest('[data-follow-platform]');
    if (!card) return;
    const generate = event.target.closest('[data-generate-follow]');
    if (generate) {
      generate.disabled = true;
      try { await api('tasks/follow', {platform:card.dataset.followPlatform}); const task = await api('tasks'); renderFollowMissions(task.followMissions); }
      catch (error) { notify(error.message); generate.disabled = false; }
    }
    if (event.target.closest('[data-copy-follow]')) {
      const input = card.querySelector('.task-code');
      const status = card.querySelector('.task-copy-status');
      const manual = () => { input.focus(); input.select(); input.setSelectionRange(0,input.value.length); status.textContent = '请长按已选中的口令，选择“复制”，再粘贴到私信发送给开发者。'; };
      if (matchMedia('(pointer: coarse)').matches || /Android|iPhone|iPad/i.test(navigator.userAgent)) { manual(); return; }
      try { await navigator.clipboard.writeText(input.value); status.textContent = '口令已复制，请到对应平台私信开发者发送。'; }
      catch { manual(); }
    }
  };
  document.querySelector('#taskPublishCard').onclick = () => {
    tasksDialog.close();
    document.querySelector('#profileDialog').close();
    document.querySelector('#createCardBtn').click();
  };
  copyInvite.onclick = async () => {
    try { await navigator.clipboard.writeText(inviteURL.value); notify('邀请链接已复制'); }
    catch { inviteURL.select(); }
  };
  document.querySelector('#profileForm').bio.addEventListener('input', event => {
    document.querySelector('#bioCount').textContent = `${[...event.target.value].length} / 80`;
  });
  document.querySelector('#avatarForm').file.addEventListener('change', event => {
    if (avatarPreviewURL) URL.revokeObjectURL(avatarPreviewURL);
    const file = event.target.files[0];
    avatarPreviewURL = file ? URL.createObjectURL(file) : '';
    document.querySelector('#avatarPreview').src = avatarPreviewURL || portraitSrc(wordState.user);
    document.querySelector('#avatarForm').classList.toggle('has-file', Boolean(file));
  });
  document.querySelector('#accountBtn').onclick = () => {
    if (!wordState.user) { openAuthDialog(); return; }
    fillProfile();
    showMeView('home');
    profileDialog.showModal();
    loadOverview();
    loadRemainingPacks();
  };
  window.addEventListener('wordbookchange', () => { if (profileDialog.open) fillProfile(); });
  document.querySelector('#profileForm').onsubmit = async event => {
    event.preventDefault();
    const profileForm = event.target;
    const error = document.querySelector('#profileError');
    error.textContent = '';
    profileForm.querySelector('button').disabled = true;
    try {
      wordState.user = await api('profile', { nickname: profileForm.nickname.value, bio: profileForm.bio.value });
      fillProfile();
      updateAccount();
      showMeView('home');
      notify('资料已保存');
    } catch (e) { error.textContent = e.message; }
    finally { profileForm.querySelector('button').disabled = false; }
  };
  document.querySelector('#avatarForm').onsubmit = async event => {
    event.preventDefault();
    const avatarForm = event.target;
    const error = document.querySelector('#avatarError');
    error.textContent = '';
    const file = avatarForm.file.files[0];
    if (!file) { error.textContent = '请选择一张图片'; return; }
    if (file.size > 2 * 1024 * 1024) { error.textContent = '头像需小于 2MB'; return; }
    const body = new FormData();
    body.append('file', file);
    avatarForm.querySelector('button').disabled = true;
    try {
      wordState.user = await api('avatar', body);
      avatarForm.reset();
      avatarForm.classList.remove('has-file');
      if (avatarPreviewURL) URL.revokeObjectURL(avatarPreviewURL);
      avatarPreviewURL = '';
      fillProfile();
      updateAccount();
      showMeView('home');
      notify('头像已更新');
    } catch (e) { error.textContent = e.message; }
    finally { avatarForm.querySelector('button').disabled = false; }
  };
  document.querySelector('#passwordForm').onsubmit = async event => {
    event.preventDefault();
    const passwordForm = event.target;
    const error = document.querySelector('#passwordError');
    error.textContent = '';
    if (passwordForm.newPassword.value !== passwordForm.confirmPassword.value) { error.textContent = '两次输入的新密码不一致'; return; }
    passwordForm.querySelector('button').disabled = true;
    try {
      await api('password', { currentPassword: passwordForm.currentPassword.value, newPassword: passwordForm.newPassword.value });
      passwordForm.reset();
      showMeView('home');
      notify('密码已修改');
    } catch (e) { error.textContent = e.message; }
    finally { passwordForm.querySelector('button').disabled = false; }
  };
  document.querySelector('#profileClose').onclick = () => document.querySelector('#profileDialog').close();
  document.querySelector('#logoutBtn').onclick = async () => { try { await api('logout', {}); wordState.user = null; wordState.overview = null; me.data = null; wordState.state = { owned: {}, packsOpened: 0, pitySinceUltra: 0 }; const profile = document.querySelector('#profileDialog'); if (profile.open) profile.close(); updateAccount(); window.dispatchEvent(new Event('wordbookchange')); notify('已退出登录'); } catch (e) { notify(e.message); } };
  async function switchTo(index) {
    const item = items[index];
    if (!item || selector.disabled || wordState.loading || item.dataset.book === String(wordState.book?.id)) return;
    const previous = { book: wordState.book, words: wordState.words, state: wordState.state };
    wordState.loading = true; selector.disabled = true;
    document.querySelector('#accountBtn').disabled = true;
    document.querySelector('#logoutBtn').disabled = true;
    try {
      await selectBook(item.dataset.book);
      if (wordState.user) await refreshCollection();
      window.dispatchEvent(new Event('wordbookchange'));
    } catch (e) {
      Object.assign(wordState, previous);
      localStorage.setItem('wordprism-book', String(previous.book.id));
      document.querySelector('#bookDescription').textContent = previous.book.description;
      notify(e.message);
    } finally {
      markSelected();
      wordState.loading = false; selector.disabled = false;
      document.querySelector('#accountBtn').disabled = false;
      document.querySelector('#logoutBtn').disabled = false;
    }
  }
  selector.onclick = event => {
    if (suppressClick) { suppressClick = false; return; }
    const item = event.target.closest('.shelf-pack');
    if (!item || selector.disabled || wordState.loading) return;
    const index = Number(item.dataset.index);
    if (index === selected && Math.abs(index - progress) < 0.35) {
      document.querySelector('#grabZone').click();
      return;
    }
    if (Math.abs(index - progress) > 0.4) { target = index; velocity = 0; return; }
    switchTo(index);
  };
  const centeredSeal = event => {
    const pack = event.target.closest?.('.shelf-pack');
    if (!pack || Math.abs(Number(pack.dataset.index) - progress) >= 0.4) return false;
    const rect = pack.getBoundingClientRect();
    return event.clientY < rect.top + rect.height * 0.26;
  };
  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0 || selector.hidden || selector.disabled || wordState.loading) return;
    if (event.target === document.querySelector('#grabZone') || event.target.closest('.pack-arc')) return;
    if (centeredSeal(event)) {
      if (scene) scene.style.visibility = '';
      if (!window.beginPackTear?.(event) && scene && !selector.hidden) scene.style.visibility = 'hidden';
      return;
    }
    pointer = { id: event.pointerId, x: event.clientX, origin: progress, moved: false, lastX: event.clientX, lastT: performance.now(), flick: 0 };
  });
  window.addEventListener('pointermove', event => {
    if (!pointer || pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    if (Math.abs(dx) > 6) { pointer.moved = true; dragging = true; }
    if (!pointer.moved) return;
    const now = performance.now();
    pointer.flick = (event.clientX - pointer.lastX) / Math.max(16, now - pointer.lastT);
    pointer.lastX = event.clientX;
    pointer.lastT = now;
    const maxIndex = Math.max(items.length - 1, 0);
    target = clamp(pointer.origin - dx / spacingOf(), -0.28, maxIndex + 0.28);
  });
  const endDrag = event => {
    if (!pointer || (event.pointerId !== undefined && pointer.id !== event.pointerId)) return;
    const moved = pointer.moved;
    const flick = pointer.flick || 0;
    pointer = null;
    dragging = false;
    if (!moved) return;
    suppressClick = true;
    const maxIndex = Math.max(items.length - 1, 0);
    const desired = target;
    velocity = clamp(-flick * 9, -1.6, 1.6);
    target = clamp(Math.round(desired + velocity * 0.42), 0, maxIndex);
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  stage.addEventListener('wheel', event => {
    if (selector.hidden || selector.disabled || wordState.loading) return;
    const delta = Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (!delta) return;
    event.preventDefault();
    const maxIndex = Math.max(items.length - 1, 0);
    target = clamp(target + delta / 760, 0, maxIndex);
  }, { passive: false });
  const scrubTo = event => {
    const rect = arcSvg.getBoundingClientRect();
    const t = clamp((event.clientX - rect.left) / rect.width, 0.06, 0.94);
    const maxIndex = Math.max(items.length - 1, 0);
    target = ((t - 0.06) / 0.88) * maxIndex;
  };
  arc.addEventListener('pointerdown', event => {
    if (selector.disabled || wordState.loading) return;
    scrubbing = true;
    scrubTo(event);
    arc.setPointerCapture(event.pointerId);
  });
  arc.addEventListener('pointermove', event => { if (scrubbing && arc.hasPointerCapture(event.pointerId)) scrubTo(event); });
  const endScrub = () => {
    if (!scrubbing) return;
    scrubbing = false;
    target = clamp(Math.round(progress), 0, Math.max(items.length - 1, 0));
  };
  arc.addEventListener('pointerup', endScrub);
  arc.addEventListener('pointercancel', endScrub);
  const composer = document.querySelector('#composerDialog');
  document.querySelector('#composerClose').onclick = () => composer.close();
  composer.addEventListener('click', event => { if (event.target === composer) composer.close(); });
  const cardPrompts = {
    社交: ['想让别人怎么认识你？写个交友暗号，或留一句最像你的自我介绍。','我慢热，但聊到猫就停不下来。你手机里也有猫的照片吗？'],
    知识: ['留一个你忍不住想讲给别人听的冷知识。越具体，越容易记住。','章鱼有三颗心脏，其中两颗专门把血送去鳃。'],
    城市: ['选一座城市，把它当作收信人。你最想对它说哪句话？','成都，谢谢你。刚搬来的那天，是巷口那把竹椅让我觉得可以慢慢来。'],
    愿望: ['写下你的心愿。试着说说，愿望成真的那一刻会是什么样。','希望明年春天，能陪妈妈坐一次她念叨了很久的海边小火车。'],
    留言: ['把一直没说出口的话留在这里。可以写给一段遗憾，也可以写给喜欢过却没能在一起的人。','毕业那天我说一路顺风，其实还想问一句：以后还能一起等车吗？'],
  };
  const categoryTones = ['#e46a8c', '#5f8dee', '#3fb27f', '#e2b04a', '#9a7be6', '#46b8c8', '#e0875a'];
  const createForm = document.querySelector('#createCardForm');
  const regionPicker = createRegionPicker(document.querySelector('#cityField'), createForm.cityCode, api);
  let cardPreviewURL = '';
  const chosenCategory = () => createForm.querySelector('input[name="category"]:checked');
  const applying = () => chosenCategory()?.value === 'new';
  const chars = value => [...value.trim()].length;
  const syncCardComposer = () => {
    const chip = chosenCategory();
    const name = applying() ? (createForm.newCategory.value.trim() || '新分类') : (chip?.dataset.name || '');
    document.querySelector('#cardHint').textContent = applying()
      ? '先说清楚这个分类要收集什么，再写一张能代表它的卡。'
      : cardPrompts[name]?.[0] || '写一条和这个分类有关的具体内容，让别人一看就明白你在说什么。';
    createForm.body.placeholder = cardPrompts[name] ? '例如：' + cardPrompts[name][1] : '写下你想留给别人的一句话';
    const isCity = !applying() && name === '城市';
    document.querySelector('#cityField').hidden = !isCity;
    regionPicker.setEnabled(isCity);
    document.querySelector('#applyFields').hidden = !applying();
    const social = name === '社交' && !applying();
    document.querySelector('#shareField').hidden = !social;
    if (!social) createForm.shareProfile.value = '0';
    createForm.socialAccount.disabled = !social || createForm.shareProfile.value !== '1';
    document.querySelector('#socialAccountField').hidden = createForm.socialAccount.disabled;
    document.querySelector('#shareWarning').hidden = !(social && createForm.shareProfile.value === '1');
    document.querySelector('#titleCount').textContent = `${chars(createForm.title.value)} / 10`;
    document.querySelector('#reasonCount').textContent = `${chars(createForm.reason.value)} / 80`;
    const preview = wordCard({
      id: 'preview', word: createForm.title.value.trim() || '卡片标题',
      meaning: createForm.body.value.trim() || '写下你想放在卡上的内容',
      city:isCity && createForm.cityCode.value ? regionPicker.selectedPath() : '',
      category: name || '社交', author: wordState.user?.nickname || '我',
      image: cardPreviewURL, serial: '—', rarity: 'N',
    });
    const previewCard = document.querySelector('#composerCard');
    previewCard.innerHTML = buildCardMarkup(preview);
    previewCard.querySelector('.gem b').textContent = '?';
    previewCard.querySelector('.foot').textContent = '提交后揭晓等级';
    const submit = document.querySelector('#composerSubmit');
    submit.disabled = !createForm.agreed.checked;
    submit.textContent = applying() ? '同意协议，提交分类和卡片' : '同意协议并提交审核';
  };
  const agreement = document.querySelector('#publishAgreement');
  const consent = createForm.elements.agreed;
  consent.addEventListener('click', event => {
    if (!consent.checked) return;
    event.preventDefault();
    agreement.returnValue = '';
    agreement.showModal();
  });
  agreement.addEventListener('close', () => {
    consent.checked = agreement.returnValue === 'accept';
    syncCardComposer();
    consent.focus();
  });
  createForm.addEventListener('input', syncCardComposer);
  createForm.addEventListener('change', syncCardComposer);
  const clearCardImage = () => {
    if (cardPreviewURL) URL.revokeObjectURL(cardPreviewURL);
    cardPreviewURL = '';
    createForm.file.value = '';
    document.querySelector('#cardImageClear').hidden = true;
    document.querySelector('#dropLabel').textContent = '添加配图';
    syncCardComposer();
  };
  document.querySelector('#cardImageClear').onclick = clearCardImage;
  createForm.file.addEventListener('change', () => {
    const file = createForm.file.files[0];
    const error = document.querySelector('#cardError');
    if (!file) return clearCardImage();
    if (file.size > 2 * 1024 * 1024) { error.textContent = '图片需小于 2MB'; return clearCardImage(); }
    error.textContent = '';
    if (cardPreviewURL) URL.revokeObjectURL(cardPreviewURL);
    cardPreviewURL = URL.createObjectURL(file);
    document.querySelector('#cardImageClear').hidden = false;
    document.querySelector('#dropLabel').textContent = '更换配图';
    syncCardComposer();
  });
  document.querySelector('#createCardBtn').onclick = async () => {
    if (!requireLogin()) return;
    try {
      const [categories] = await Promise.all([api('categories'), regionPicker.loadInitial()]);
      const current = createForm.querySelector('input[name="category"]:checked')?.value;
      const chip = (value, label, tone, extra = '') => `<label class="composer-cat${extra}" style="--tone:${tone}"><input type="radio" name="category" value="${value}" data-name="${escapeHTML(label)}" data-tone="${tone}"><span>${escapeHTML(label)}</span></label>`;
      document.querySelector('#cardCategories').innerHTML = categories.map((item, index) => chip(item.id, item.name, categoryTones[index % categoryTones.length])).join('')
        + chip('new', '＋ 申请新分类', '#8a8f8c', ' is-apply');
      const inputs = [...createForm.querySelectorAll('input[name="category"]')];
      (inputs.find(input => input.value === current) || inputs.find(input => input.value === String(wordState.book.id)) || inputs[0]).checked = true;
      document.querySelector('#cardError').textContent = '';
      syncCardComposer();
      composer.showModal();
      composer.querySelector('.composer-layout').scrollTop = 0;
      composer.querySelector('.composer-scroll').scrollTop = 0;
    } catch (error) { notify(error.message); }
  };
  document.querySelector('#adminBtn').onclick = () => location.assign('/admin.html');
  createForm.onsubmit = async event => {
    event.preventDefault();
    const form = event.target;
    if (form.inert) return;
    const error = document.querySelector('#cardError');
    error.textContent = '';
    const title = form.title.value.trim();
    const body = form.body.value.trim();
    if (chars(title) < 1 || chars(title) > 10) { error.textContent = '卡名需要 1–10 个字'; form.title.focus(); return; }
    if (!body) { error.textContent = '请写下卡片内容'; form.body.focus(); return; }
    if (applying()) {
      if (chars(form.newCategory.value) < 2) { error.textContent = '新分类名需要 2–8 个字'; form.newCategory.focus(); return; }
      if (chars(form.reason.value) < 1) { error.textContent = '请写下申请理由'; form.reason.focus(); return; }
    }
    if (!form.agreed.checked) { error.textContent = '请先阅读并同意《卡片发布协议》'; return; }
    const file = form.file.files[0];
    const payload = new FormData();
    if (applying()) {
      payload.append('newCategory', form.newCategory.value.trim());
      payload.append('reason', form.reason.value.trim());
    } else payload.append('bookId', chosenCategory().value);
    if (!form.cityCode.disabled) {
      if (!form.cityCode.value) { error.textContent = '请先选择地区';document.querySelector('[data-region-level="1"]').focus();return; }
      payload.append('cityCode',form.cityCode.value);
    }
    if (!form.socialAccount.disabled) payload.append('socialAccount',form.socialAccount.value.trim());
    payload.append('title', title);
    payload.append('body', body);
    payload.append('shareProfile', chosenCategory()?.dataset.name === '社交' ? form.shareProfile.value : '0');
    payload.append('agreed', '1');
    if (file) payload.append('file', file);
    const button = document.querySelector('#composerSubmit');
    button.disabled = true;
    const wasApplying = applying();
    try {
      form.inert = true;
      const result = await api('cards', payload);
      const card = wordCard({id:result.id || result.requestId,word:title,meaning:body,
        city:form.cityCode.disabled ? '' : regionPicker.selectedPath(),
        category:wasApplying ? form.newCategory.value.trim() : chosenCategory().dataset.name,
        image:cardPreviewURL,author:wordState.user?.nickname || wordState.user?.username,
        rarity:result.rarity,serial:'—'});
      const resultDialog = document.querySelector('#creationResult');
      const resultCard = document.querySelector('#creationResultCard');
      // Keep the uploaded preview alive until the reveal dialog closes.
      const resultImage = cardPreviewURL;
      cardPreviewURL = '';
      resultDialog.addEventListener('close',()=>{if(resultImage) URL.revokeObjectURL(resultImage);resultCard.replaceChildren();},{once:true});
      resultCard.className = 'card composer-reference revealed front-visible tier-' + card.rarity;
      resultCard.innerHTML = buildCardMarkup(card);
      const resultText = document.querySelector('#creationResultText');
      resultText.textContent = card.rarity + ' · ' + card.rarityName + (wasApplying ? '　分类和卡片已提交审核' : '　卡片已提交审核');

      const keep = chosenCategory()?.value;
      form.reset();
      regionPicker.reset();
      clearCardImage();
      const again = form.querySelector(`input[name="category"][value="${keep}"]`);
      if (again && keep !== 'new') again.checked = true;
      syncCardComposer();
      composer.close();
      resultDialog.showModal();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
        resultText.animate([{opacity:0},{opacity:0,offset:.55},{opacity:1}],{duration:950});
        resultCard.animate([{transform:'perspective(800px) rotateY(180deg) scale(.87)'},{transform:'perspective(800px) rotateY(180deg) scale(.94)',offset:.28},{transform:'perspective(800px) rotateY(0deg) scale(1)'}],{duration:950,easing:'ease-in-out'});
      }
    } catch (err) { error.textContent = err.message; }
    finally { form.inert = false; syncCardComposer(); }
  };
  requestAnimationFrame(layout);
}
async function selectBook(id) {
  const book = wordState.books.find(b => String(b.id) === String(id));
  const words = await api(`words?book=${book.id}`);
  wordState.book = book; wordState.words = words; wordState.state = { owned: {}, packsOpened: 0, pitySinceUltra: 0 };
  localStorage.setItem('wordprism-book', String(book.id));
  document.querySelector('#bookDescription').textContent = book.description;
}
export async function refreshCollection() { wordState.state = await api(`collection?book=${wordState.book.id}`); return wordState.state; }
function updateAccount() {
  const logged = Boolean(wordState.user);
  const button = document.querySelector('#accountBtn');
  document.querySelector('#accountAvatar').src = logged ? portraitSrc(wordState.user) : avatarURL(avatarSvg('prism-guest'));
  button.setAttribute('aria-label', logged ? wordState.user.nickname || wordState.user.username : '登录 / 注册');
  document.querySelector('#logoutBtn').hidden = !logged;
  document.querySelector('#createCardBtn').hidden = !logged;
  document.querySelector('#adminBtn').hidden = !wordState.user?.isAdmin;
}
let openAuthDialog = () => { document.querySelector('#authDialog')?.showModal(); };
export function requireLogin() { if (wordState.user) return true; openAuthDialog(); return false; }
