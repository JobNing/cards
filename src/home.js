import { createSoundController } from './sound.js?v=3';
import { avatarSvg } from './avatar.js?v=1';
import { mountAuth } from './auth.js?v=1';

const $ = selector => document.querySelector(selector);
const sound = createSoundController();
const themeButton = $('#themeModeBtn');
function applyTheme(mode) {
  document.documentElement.dataset.studioLight = mode;
  themeButton.setAttribute('aria-label', mode === 'dark' ? '切换到白色模式' : '切换到黑色模式');
  themeButton.title = themeButton.getAttribute('aria-label');
  try { localStorage.setItem('smkt-pack-lighting-v2', mode); } catch {}
}
applyTheme(document.documentElement.dataset.studioLight);
themeButton.addEventListener('click', () => {
  sound.call('click');
  applyTheme(document.documentElement.dataset.studioLight === 'dark' ? 'day' : 'dark');
});
function updateSound() {
  $('#muteBtn').setAttribute('aria-pressed', String(sound.isMuted));
  $('#muteBtn').setAttribute('aria-label', sound.isMuted ? '开启音效' : '关闭音效');
  $('#muteBtn').title = $('#muteBtn').getAttribute('aria-label');
}
updateSound();
$('#muteBtn').addEventListener('click', () => { sound.toggleMute(); updateSound(); sound.call('click'); });

// 与抽卡页共用账号 Cookie、默认头像和头像服务。
const guestAvatar = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(avatarSvg('prism-guest'));
let signedIn = false;
let currentUser = null;
function updateAccountEntry() {
  const avatar = $('#accountAvatar');
  const entry = $('#accountEntry');
  if (signedIn) {
    avatar.hidden = false;
    entry.title = '查看个人账号';
  } else {
    avatar.hidden = true;
    avatar.removeAttribute('src');
    $('#accountName').textContent = '登录';
    entry.title = '登录';
  }
}
function updateBoardGate() {
  document.querySelectorAll('.board-submit').forEach(button => {
    button.textContent = signedIn ? (button.form?.id === 'bugForm' ? '提交 BUG' : '发布想法') : '登录后发布';
  });
}
function applyAccount(user) {
  currentUser = user;
  $('#accountName').textContent = user.nickname || user.username;
  const avatar = '/api/avatar?v=' + encodeURIComponent(user.avatarRev || 1);
  $('#accountAvatar').src = avatar;
  $('#sheetAvatar').src = avatar;
  $('#accountAvatarPreview').src = avatar;
  $('#accountTitle').textContent = user.nickname || user.username;
  const account = /^1[3-9]\d{9}$/.test(user.username || '') ? `${user.username.slice(0, 3)}****${user.username.slice(7)}` : user.username;
  $('#accountHandle').textContent = account;
  $('#accountBio').textContent = user.bio || '还没有简介';
  $('#accountNote').textContent = '';
  signedIn = true;
}
async function refreshAccount() {
  signedIn = false;
  currentUser = null;
  try {
    const response = await fetch('/api/me', { credentials: 'same-origin' });
    if (!response.ok) return;
    const user = await response.json();
    if (!user?.id) return;
    applyAccount(user);
    $('.account').title = '查看个人账号';
  } catch { /* 静态预览与未登录时保留访客状态。 */ }
  finally { updateAccountEntry(); updateBoardGate(); }
}
$('#accountAvatar').addEventListener('error', () => { if (signedIn && $('#accountAvatar').src !== guestAvatar) $('#accountAvatar').src = guestAvatar; });
refreshAccount();
window.addEventListener('pageshow', event => { if (event.persisted) refreshAccount(); });

const tabs = [...document.querySelectorAll('#journey [role=tab]')];
function activateTab(tab, focus = false) {
  tabs.forEach(item => {
    const active = item === tab;
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
  });
  if (focus) tab.focus();
}
tabs.forEach((tab, index) => {
  tab.addEventListener('click', () => { activateTab(tab); sound.call('click'); });
  tab.addEventListener('keydown', event => {
    let next;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') next = tabs[(index + 1) % tabs.length];
    if (event.key === 'Home') next = tabs[0];
    if (event.key === 'End') next = tabs[tabs.length - 1];
    if (next) { event.preventDefault(); activateTab(next, true); }
  });
});

const contacts = {
  douyin: { title: '在抖音，关注创业日常', description: '打开抖音扫一扫，和我一起把想法做出来。', hint: '打开抖音扫一扫', image: 'assets/qr/douyin.png', url: 'https://v.douyin.com/VWnSG0rG1dc/' },
  redbook: { title: '在小红书，发现更多灵感', description: '打开小红书扫一扫，收藏知识与创业实践。', hint: '打开小红书扫一扫', image: 'assets/qr/xiaohongshu.png', url: 'https://xhslink.cn/o/2zdIc1t37T0' },
  business: { title: '期待与你，一起创造', description: '使用微信扫一扫，添加乔布宁的企业微信。', hint: '打开微信扫一扫', image: 'assets/qr/wecom.png', url: '' },
};
function isMobileVisit() {
  const agent = navigator.userAgent || '';
  if (/Android|iPhone|iPad|iPod|Mobile/i.test(agent)) return true;
  return window.matchMedia('(pointer: coarse) and (max-width: 1024px)').matches;
}
const dialog = $('#qrDialog');
function openContact(key) {
  const contact = contacts[key];
  if (!contact) return;
  if (contact.url && isMobileVisit()) {
    location.assign(contact.url);
    return;
  }
  $('#qrTitle').textContent = contact.title;
  $('#qrDescription').textContent = contact.description;
  $('#qrHint').textContent = contact.hint;
  $('#qrImage').src = contact.image;
  $('#qrImage').alt = contact.title;
  sound.call('click');
  dialog.showModal();
}
document.querySelectorAll('[data-qr]').forEach(button => button.addEventListener('click', () => openContact(button.dataset.qr)));
document.querySelectorAll('.social-name a').forEach(link => link.addEventListener('click', event => {
  if (!isMobileVisit()) return;
  event.preventDefault();
  location.assign(link.href);
}));
$('#closeQr').addEventListener('click', () => dialog.close());
dialog.addEventListener('click', event => {
  if (event.target === dialog) dialog.close();
});

const persona = document.querySelector('.persona');
const personaTilt = document.querySelector('.persona-tilt');
if (persona && personaTilt && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
  persona.addEventListener('pointermove', event => {
    const bounds = persona.getBoundingClientRect();
    const x = (event.clientX - bounds.left) / bounds.width - 0.5;
    const y = (event.clientY - bounds.top) / bounds.height - 0.5;
    personaTilt.style.setProperty('--lean-y', `${(x * 18).toFixed(2)}deg`);
    personaTilt.style.setProperty('--lean-x', `${(-y * 10).toFixed(2)}deg`);
  });
  persona.addEventListener('pointerleave', () => {
    personaTilt.style.removeProperty('--lean-y');
    personaTilt.style.removeProperty('--lean-x');
  });
}

$('#viewTimeline')?.addEventListener('click', event => {
  event.preventDefault();
  activateTab($('#timelineTab'));
  $('#journey').scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth' });
});

const boardTabs = [...document.querySelectorAll('#board [role=tab]')];
function activateBoard(tab) {
  boardTabs.forEach(item => {
    const active = item === tab;
    item.setAttribute('aria-selected', String(active));
    item.tabIndex = active ? 0 : -1;
    document.getElementById(item.getAttribute('aria-controls')).hidden = !active;
  });
}
boardTabs.forEach(tab => tab.addEventListener('click', () => { activateBoard(tab); sound.call('click'); }));

function escapeHTML(value) {
  return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function renderNotes(list, items, empty) {
  if (!items.length) {
    list.innerHTML = `<p class="board-empty">${empty}</p>`;
    return;
  }
  list.innerHTML = items.map(item => `<article class="board-card"><header><span>${escapeHTML(item.author)}</span><time>${escapeHTML(item.createdAt)}</time></header>${item.product ? `<b class="board-chip">${escapeHTML(item.product)}</b>` : ''}<p>${escapeHTML(item.body)}</p></article>`).join('');
}
async function loadNotes(path, list, empty) {
  list.innerHTML = '<p class="board-empty">正在读取…</p>';
  try {
    const response = await fetch('/api/' + path, { credentials: 'same-origin' });
    const payload = await response.json();
    if (!response.ok) throw new Error(payload.error || '读取失败');
    renderNotes(list, payload.items || [], empty);
  } catch {
    list.innerHTML = '<p class="board-empty">暂时没有连上服务，列表稍后再看。</p>';
  }
}
async function publishNote(form, path, list, empty) {
  const note = form.querySelector('.board-note');
  if (!signedIn) {
    openAuth('login');
    return;
  }
  const data = Object.fromEntries(new FormData(form));
  const button = form.querySelector('button');
  button.disabled = true;
  note.textContent = '正在发布…';
  try {
    const response = await fetch('/api/' + path, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data),
    });
    const payload = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(payload.error || '发布失败');
    form.querySelector('textarea').value = '';
    note.textContent = path === 'bugs' ? '已经提交，大家都能看到。' : '已经发布，所有人都能看到。';
    renderNotes(list, payload.items || [], empty);
    sound.call('click');
  } catch (error) {
    note.textContent = error.message || '发布失败';
  } finally {
    button.disabled = false;
    updateBoardGate();
  }
}
$('#ideaForm').addEventListener('submit', event => {
  event.preventDefault();
  publishNote(event.currentTarget, 'ideas', $('#ideaList'), '还没有想法。写下第一条吧。');
});
$('#bugForm').addEventListener('submit', event => {
  event.preventDefault();
  publishNote(event.currentTarget, 'bugs', $('#bugList'), '还没有人提出 BUG。');
});
loadNotes('ideas', $('#ideaList'), '还没有想法。写下第一条吧。');
loadNotes('bugs', $('#bugList'), '还没有人提出 BUG。');

const studioAuth = mountAuth({
  invite: new URLSearchParams(location.search).get('invite') || '',
  onSuccess: () => refreshAccount(),
  onClick: () => sound.call('click'),
});
function openAuth(step) { studioAuth.open(step || studioAuth.resume()); }
function authError(id, message) { const node = $(id); if (node) node.textContent = message || ''; }
async function postJSON(path, data) {
  const response = await fetch('/api/' + path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error || '请求失败');
  return payload;
}
const accountDialog = $('#accountDialog');
const accountViews = { home: '#accountHome', edit: '#accountEditForm', avatar: '#accountAvatarForm', password: '#accountPasswordForm' };
function showAccount(view) {
  Object.values(accountViews).forEach(selector => { $(selector).hidden = true; });
  $(accountViews[view] || accountViews.home).hidden = false;
  if (view === 'edit' && currentUser) {
    $('#accountEditForm').nickname.value = currentUser.nickname || '';
    $('#accountEditForm').bio.value = currentUser.bio || '';
  }
  authError('#accountEditError', '');
  authError('#accountAvatarError', '');
  authError('#accountPasswordError', '');
}
async function openAccount() {
  showAccount('home');
  if (currentUser) applyAccount(currentUser);
  if (!accountDialog.open) accountDialog.showModal();
  try {
    const response = await fetch('/api/me', { credentials: 'same-origin' });
    if (!response.ok) throw new Error('请先登录');
    const user = await response.json();
    applyAccount(user);
    updateAccountEntry();
  } catch (error) {
    $('#accountBio').textContent = error.message;
  }
}
$('#accountEntry').addEventListener('click', () => {
  sound.call('click');
  if (signedIn) {
    openAccount();
    return;
  }
  openAuth();
});
$('#closeAccount').addEventListener('click', () => accountDialog.close());
accountDialog.addEventListener('click', event => {
  if (event.target === accountDialog) accountDialog.close();
});
document.querySelectorAll('[data-account]').forEach(button => button.addEventListener('click', () => showAccount(button.dataset.account)));
$('#accountEditForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  authError('#accountEditError', '');
  button.disabled = true;
  try {
    const user = await postJSON('profile', { nickname: form.nickname.value.trim(), bio: form.bio.value.trim() });
    applyAccount(user);
    updateAccountEntry();
    showAccount('home');
    sound.call('click');
  } catch (error) {
    authError('#accountEditError', error.message);
  } finally {
    button.disabled = false;
  }
});
$('#accountAvatarForm').file.addEventListener('change', () => {
  const file = $('#accountAvatarForm').file.files[0];
  if (!file) return;
  $('#accountAvatarPreview').src = URL.createObjectURL(file);
});
$('#accountAvatarForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  const file = form.file.files[0];
  authError('#accountAvatarError', '');
  if (!file) {
    authError('#accountAvatarError', '请选择一张图片');
    return;
  }
  button.disabled = true;
  try {
    const body = new FormData();
    body.append('file', file);
    const response = await fetch('/api/avatar', { method: 'POST', credentials: 'same-origin', body });
    const user = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(user.error || '头像上传失败');
    applyAccount(user);
    updateAccountEntry();
    form.reset();
    showAccount('home');
    sound.call('click');
  } catch (error) {
    authError('#accountAvatarError', error.message);
  } finally {
    button.disabled = false;
  }
});
$('#accountPasswordForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const button = form.querySelector('button[type="submit"]');
  authError('#accountPasswordError', '');
  if (form.newPassword.value !== form.confirmPassword.value) {
    authError('#accountPasswordError', '两次输入的新密码不一致');
    return;
  }
  button.disabled = true;
  try {
    await postJSON('password', { currentPassword: form.currentPassword.value, newPassword: form.newPassword.value });
    form.reset();
    showAccount('home');
    $('#accountNote').textContent = '密码已修改。';
    sound.call('click');
  } catch (error) {
    authError('#accountPasswordError', error.message);
  } finally {
    button.disabled = false;
  }
});
$('#logoutAccount').addEventListener('click', async () => {
  const button = $('#logoutAccount');
  button.disabled = true;
  try {
    await postJSON('logout', {});
    currentUser = null;
    accountDialog.close();
    refreshAccount();
    sound.call('click');
  } catch (error) {
    $('#accountBio').textContent = error.message;
  } finally {
    button.disabled = false;
  }
});


// Public homepage statistics; all editable values come from the admin panel.
const metricNumber = value => value == null ? '待更新' : new Intl.NumberFormat('zh-CN').format(value);
const metricMoney = cents => cents == null ? '待更新' : '¥' + new Intl.NumberFormat('zh-CN', {minimumFractionDigits: 2, maximumFractionDigits: 2}).format(cents / 100);
async function refreshHomepageMetrics() {
  try {
    const response = await fetch('/api/homepage', {cache: 'no-store'});
    if (!response.ok) throw new Error('主页数据读取失败');
    const settings = await response.json();
    for (const el of document.querySelectorAll('[data-home-stat]')) {
      const key = el.dataset.homeStat;
      el.textContent = key.endsWith('Cents') ? metricMoney(settings[key]) : metricNumber(settings[key]);
    }
    for (const project of settings.projects) {
      const card = [...document.querySelectorAll('[data-project]')].find(el => el.dataset.project === project.id);
      if (!card) continue;
      card.querySelector('[data-project-name]').textContent = project.name;
      card.querySelector('[data-project-revenue]').textContent = metricMoney(project.revenueCents);
      card.querySelector('[data-project-users]').textContent = metricNumber(project.users);
    }
  } catch (error) { console.error(error.message); }
}
refreshHomepageMetrics();
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshHomepageMetrics(); });
