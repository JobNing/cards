import { api, escapeHTML as esc } from './word-api.js?v=49';

const $ = selector => document.querySelector(selector);
const login = $('#login');
const status = $('#status');
const tabs = $('#tabs');
const panel = $('#panel');
const editor = $('#editor');
const editForm = $('#editForm');
const tiers = ['N', 'R', 'SR', 'SSR', 'UR', 'LR'];
const names = {taskRewards: '任务奖励', homepage: '主页数据', rules: '抽卡概率', cards: '卡片管理', categories: '分类管理', users: '用户管理', review: '审核申请'};
let homepageData;
const parameters = {
  stepPacks: '每累计开包数',
  qualityStep: '每级品质权重增量（基点）',
  qualityCap: '品质权重增量上限（基点）',
  repeatStep: '已收藏权重每步降低（基点）',
  repeatFloor: '已收藏权重保留下限（基点）',
  softPityPack: '软保底起始包数',
  softPityStep: '每包补偿概率增量（基点）',
  hardPityPack: '硬保底包数（0 为关闭）',
};
const pageSize = 20;
let data;
let page = 'rules';
let queue;
let activeReview;
let reviewLoading = false;
let reviewBatchRunning = false;
const selectedReviews = {categories: new Set(), cards: new Set()};
const reviewEndpoint = {categories: 'admin/category', cards: 'admin/card'};
let offset = 0;
let search = '';
const selectedCards = new Set();
let deletingCards = false;
const cardFilters = {rarity: '', book_id: '', draw_disabled: ''};

const input = (label, name, value, type = 'text') =>
  `<label>${esc(label)}<input name="${name}" type="${type}" value="${esc(value)}" required></label>`;
const tag = (label, disabled = false) => `<span class="tag${disabled ? ' off' : ''}">${esc(label)}</span>`;

function feedback(message, isError = false) {
  status.textContent = message;
  status.hidden = !message;
  status.classList.toggle('error', isError);
}

let taskRewardCode = '';
async function renderTaskRewards() {
  panel.textContent = '正在读取任务口令…';
  try {
    const result = await api('admin/task-rewards' + (taskRewardCode ? '?code=' + encodeURIComponent(taskRewardCode) : ''));
    if (page !== 'taskRewards') return;
    panel.innerHTML = `<p class="hint">收到用户私信后，核实其已关注对应平台的开发者账号，再按口令发奖。每个账号每个平台仅奖励一次。下方显示最近 200 条记录，较早口令可直接查询。</p>
      <section class="surface"><div class="form-body"><form id="taskRewardSearch" class="task-reward-search"><label>用户私信口令<input name="code" aria-label="查询任务口令" value="${esc(taskRewardCode)}" maxlength="48" placeholder="粘贴 JYDY- 或 JYXHS- 开头的口令"></label><button class="primary">查询口令</button><button type="button" id="resetTaskRewardSearch">查看最近记录</button></form></div>
      <div class="scroll-table"><table><thead><tr><th>账号</th><th>平台</th><th>口令</th><th>状态</th><th>操作</th></tr></thead><tbody>${result.items.map(item => `<tr><td>${esc(item.nickname || item.username)}<br><small>@${esc(item.username)} · ID ${item.userId}</small></td><td>${item.platform === 'douyin' ? '抖音' : '小红书'}</td><td><code>${esc(item.code)}</code></td><td>${item.granted ? '已发放 · ' + esc(item.grantedAt) : '待核实关注'}</td><td>${item.granted ? '已完成' : `<button type="button" class="primary" data-grant-follow="${esc(item.code)}">确认关注，发放 10 次</button>`}</td></tr>`).join('') || '<tr><td colspan="5">没有匹配的任务口令</td></tr>'}</tbody></table></div></section>`;
  } catch (error) { if (page === 'taskRewards') { panel.textContent = ''; feedback(error.message, true); } }
}

function renderRules() {
  const group = (title, content) => `<section class="surface"><div class="section-head"><h2>${title}</h2></div><div class="form-body field-grid">${content}</div></section>`;
  panel.innerHTML = `<p class="hint">累计开包达到步长时，高品质权重按品质等级逐步增加，已收藏卡权重逐步降低。100 基点等于 1%。实际概率随卡池和收藏状态变化。</p>
    <form id="rulesForm" class="rules">
    ${group('基础品质权重', data.rules.weights.map((value, i) => input(tiers[i], 'w' + i, value, 'number')).join(''))}
    ${group('累计开包与重复卡', Object.entries(parameters).map(([key, label]) => input(label, key, data.rules[key] ?? 0, 'number')).join(''))}
    <div><button class="primary">保存配置</button></div></form>`;
}

async function renderHomepage() {
  panel.textContent = '正在读取主页配置…';
  try {
    homepageData = await api('admin/homepage');
    if (page !== 'homepage') return;
    const field = (label, name, value, money = false, readonly = false) => `<label>${esc(label)}<input name="${name}" type="number" min="0" max="${money ? 90000000000 : 9000000000000}" step="${money ? '0.01' : '1'}" value="${value == null ? '' : money ? (value / 100).toFixed(2) : value}" placeholder="留空显示待更新" ${readonly ? 'readonly' : ''}></label>`;
    const section = (title, fields) => `<section class="surface"><div class="section-head"><h2>${esc(title)}</h2></div><div class="form-body field-grid">${fields}</div></section>`;
    panel.innerHTML = `<p class="hint">金额单位为人民币元，最多两位小数；留空时主页显示“待更新”。寄语用户数实时统计已注册的非管理员账号，无需手动填写。总收益独立配置，不会自动加总。</p>
      <form id="homepageForm" class="rules">
      ${section('创业项目总账', field('累计总收益（元）', 'totalRevenueCents', homepageData.totalRevenueCents, true) + field('累计总支出（元）', 'totalExpenseCents', homepageData.totalExpenseCents, true))}
      ${section('平台粉丝数', field('抖音粉丝数', 'douyinFollowers', homepageData.douyinFollowers) + field('小红书粉丝数', 'redbookFollowers', homepageData.redbookFollowers))}
      ${homepageData.projects.map((p, i) => section(p.id === 'jiyu' ? '寄语项目' : `小游戏 ${i}`, input('项目名称', `name_${p.id}`, p.name) + field('累计收益（元）', `revenue_${p.id}`, p.revenueCents, true) + field(p.id === 'jiyu' ? '数据库用户数（自动统计）' : '用户数量', `users_${p.id}`, p.users, false, p.id === 'jiyu'))).join('')}
      <div><button class="primary">保存主页数据</button></div></form>`;
  } catch (error) {
    if (page === 'homepage') { panel.textContent = ''; feedback(error.message, true); }
  }
}

const categoryName = row => row.category_name || data.categories.find(item => String(item.id) === String(row.book_id))?.name || '未分类';
const lists = {
  cards: {
    columns: ['ID', '卡名', '分类', '品质', '状态'],
    cells: row => [esc(row.id), esc(row.word), esc(categoryName(row)), tag(row.rarity), row.draw_disabled === '1' ? tag('已停投', true) : tag('投放中')],
    fields: row => `${input('卡名', 'name', row.word)}
      <label>内容<textarea name="meaning">${esc(row.meaning)}</textarea></label>
      <label>品质<select name="rarity">${tiers.map(tier => `<option ${tier === row.rarity ? 'selected' : ''}>${tier}</option>`).join('')}</select></label>
      <label class="check"><input name="disabled" type="checkbox" ${row.draw_disabled === '1' ? 'checked' : ''}>暂停投放</label>`,
  },
  categories: {
    columns: ['ID', '名称', '代号', '排序'],
    cells: row => [row.id, row.name, row.code, row.sort_order].map(esc),
    fields: row => input('名称', 'name', row.name) + input('排序', 'sort', row.sort_order, 'number'),
  },
  users: {
    columns: ['ID', '账号', '昵称', '角色', '状态'],
    cells: row => [esc(row.id), esc(row.username), esc(row.nickname), row.is_admin === '1' ? tag('管理员') : '用户', row.disabled === '1' ? tag('已停用', true) : tag('正常')],
    fields: row => `<p>${esc(row.nickname || row.username)} · @${esc(row.username)}</p>
      <label class="check"><input name="disabled" type="checkbox" ${row.disabled === '1' ? 'checked' : ''}>停用账号</label>`,
  },
};

function renderCardFilters() {
  const rarities = new Set([...tiers, ...data.cards.map(row => row.rarity)]);
  const categories = new Map(data.cards.map(row => [row.book_id, categoryName(row)]));
  for (const category of data.categories) categories.set(category.id, category.name);
  const select = (field, label, options) => `<label>${label}<select data-card-filter="${field}">
    <option value="">全部</option>${options.map(([value, name]) =>
      `<option value="${esc(value)}"${cardFilters[field] === value ? ' selected' : ''}>${esc(name)}</option>`).join('')}
    </select></label>`;
  return `<div class="card-filters">
    ${select('rarity', '等级', [...rarities].filter(Boolean).map(tier => [tier, tier]))}
    ${select('book_id', '分类', [...categories].sort((a, b) => a[1].localeCompare(b[1], 'zh-CN')))}
    ${select('draw_disabled', '状态', [['0', '投放中'], ['1', '已停投']])}
    <button type="button" id="resetCardFilters">重置筛选</button>
    <span id="selectedCardCount" aria-live="polite"></span>
    <button type="button" id="deleteSelectedCards" class="danger">删除所选</button>
  </div>`;
}

function renderRows() {
  const list = lists[page];
  const filterCards = page === 'cards';
  const activeFilters = filterCards ? Object.entries(cardFilters).filter(([, value]) => value) : [];
  const matches = data[page].filter(row =>
    activeFilters.every(([field, value]) => row[field] === value) &&
    (!search || Object.values(row).some(value => value.toLowerCase().includes(search)) ||
      (filterCards && categoryName(row).toLowerCase().includes(search))));
  offset = Math.min(offset, Math.max(0, Math.floor((matches.length - 1) / pageSize) * pageSize));
  if (filterCards) $('#resetCardFilters').disabled = activeFilters.length === 0;
  const visible = matches.slice(offset, offset + pageSize);
  $('#rows').innerHTML = visible.map(row => `<tr>${filterCards ? `<td><input type="checkbox" data-select-card="${esc(row.id)}" aria-label="选择卡片 ${esc(row.word)}" ${selectedCards.has(String(row.id)) ? 'checked' : ''}></td>` : ''}${list.cells(row).map(cell => `<td>${cell}</td>`).join('')}
    <td>${row.is_admin === '1' ? '—' : `<button type="button" class="link-button" data-edit="${esc(row.id)}">编辑</button>`}</td></tr>`).join('') ||
    `<tr><td colspan="${list.columns.length + (filterCards ? 2 : 1)}">没有匹配的记录</td></tr>`;
  $('#pageCount').textContent = matches.length ? `第 ${offset + 1}–${offset + visible.length} 条 · 共 ${matches.length} 条` : '共 0 条';
  $('#previous').disabled = offset === 0;
  $('#next').disabled = offset + pageSize >= matches.length;
  if (filterCards) syncCardSelection();
}

function render() {
  $('#pageTitle').textContent = names[page];
  for (const button of tabs.querySelectorAll('button')) {
    if (button.dataset.page === page) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  if (page === 'rules') { renderRules(); return; }
  if (page === 'homepage') { renderHomepage(); return; }
  if (page === 'taskRewards') { renderTaskRewards(); return; }
  if (page === 'review') { renderReview(); return; }
  panel.innerHTML = `<section class="surface">
    <div class="section-head"><h2>${names[page]} <small>· ${data[page].length}</small></h2>
    <input id="search" class="search" type="search" aria-label="搜索${names[page]}" placeholder="搜索记录" value="${esc(search)}"></div>
    ${page === 'cards' ? renderCardFilters() : ''}
    <div class="scroll-table"><table><thead><tr>${page === 'cards' ? '<th scope="col"><input type="checkbox" id="selectCardPage" aria-label="选择本页卡片"></th>' : ''}${lists[page].columns.map(column => `<th scope="col">${column}</th>`).join('')}<th scope="col">操作</th></tr></thead><tbody id="rows"></tbody></table></div>
    <div class="pagination"><span id="pageCount" aria-live="polite"></span><div><button id="previous" type="button">上一页</button><button id="next" type="button">下一页</button></div></div></section>`;
  renderRows();
}

function reviewThumbnail(image, large = false) {
  if (!image) return '—';
  return `<button type="button" class="review-thumb-button" data-review-image="${esc(image)}" aria-label="放大配图">
    <img class="${large ? 'review-image' : 'review-thumbnail'}" src="${esc(image)}" alt="" loading="lazy"></button>`;
}

function renderReview() {
  if (!queue) { panel.textContent = reviewLoading ? '正在加载待审核申请…' : ''; return; }
  panel.innerHTML = ['categories', 'cards'].map(kind => {
    const isCategory = kind === 'categories';
    const items = queue[kind];
    const rows = items.map(item => `<tr><td><input type="checkbox" data-review-select="${kind}" value="${esc(item.id)}"
      aria-label="选择 ${esc(isCategory ? item.name : item.title)}"${selectedReviews[kind].has(String(item.id)) ? ' checked' : ''}></td>
      <td>${esc(item.id)}</td><td>${esc(isCategory ? item.name : item.title)}</td><td>${esc(item.user)}</td>
      <td>${esc(isCategory ? (item.cardTitle || '—') : item.category + ' · ' + item.rarity)}</td>
      <td>${reviewThumbnail(isCategory ? item.cardImage : item.image)}</td>
      <td><button type="button" class="link-button" data-review="${kind}" data-id="${esc(item.id)}">查看并审核</button></td></tr>`).join('');
    return `<section class="surface review-list" data-review-list="${kind}">
      <div class="section-head"><h2>${isCategory ? '分类申请' : '新卡片'} <small>· ${items.length}</small></h2>
      <div class="review-batch"><span data-review-count aria-live="polite"></span>
      <button type="button" class="primary" data-review-batch="approve">批量通过</button>
      <button type="button" class="danger" data-review-batch="reject">批量拒绝</button></div></div>
      <div class="scroll-table"><table><thead><tr><th scope="col"><input type="checkbox" data-review-all="${kind}" aria-label="全选${isCategory ? '分类申请' : '待审卡片'}"></th>
      <th scope="col">ID</th><th scope="col">名称</th><th scope="col">提交人</th>
      <th scope="col">${isCategory ? '附带卡片' : '分类与品质'}</th><th scope="col">配图</th><th scope="col">操作</th></tr></thead>
      <tbody>${rows || '<tr><td colspan="7">暂无待审核申请</td></tr>'}</tbody></table></div></section>`;
  }).join('');
  syncReviewSelection();
}

function syncReviewSelection() {
  for (const section of panel.querySelectorAll('[data-review-list]')) {
    const kind = section.dataset.reviewList;
    const count = selectedReviews[kind].size;
    const total = queue[kind].length;
    const all = section.querySelector('[data-review-all]');
    all.checked = total > 0 && count === total;
    all.indeterminate = count > 0 && count < total;
    all.disabled = reviewBatchRunning || total === 0;
    section.querySelector('[data-review-count]').textContent = `已选 ${count} 项`;
    for (const button of section.querySelectorAll('[data-review-batch]')) button.disabled = reviewBatchRunning || count === 0;
    for (const control of section.querySelectorAll('[data-review-select], [data-review]')) control.disabled = reviewBatchRunning;
  }
}

async function batchReview(kind, action) {
  const ids = [...selectedReviews[kind]];
  const verb = action === 'approve' ? '通过' : '拒绝';
  if (reviewBatchRunning || !ids.length || !confirm(`确定${verb}所选的 ${ids.length} 项申请？`)) return;
  reviewBatchRunning = true;
  syncReviewSelection();
  const failures = [];
  let success = 0;
  try {
    for (const id of ids) {
      try {
        await api(reviewEndpoint[kind], {id: Number(id), action});
        selectedReviews[kind].delete(id);
        success++;
      } catch (error) {
        failures.push(`#${id} ${error.message}`);
        if (error.status === 401 || error.status === 403) break;
      }
    }
    await refreshReview();
    if (success) data = await api('admin/manage');
    const pending = ids.length - success - failures.length;
    feedback(`已${verb} ${success} 项${failures.length ? `，失败 ${failures.length} 项（${failures.join('；')}）` : ''}${pending ? `，另有 ${pending} 项未处理` : ''}。`, failures.length > 0);
  } catch (error) {
    feedback(`已${verb} ${success} 项。刷新后台数据失败：${error.message}`, true);
  } finally {
    reviewBatchRunning = false;
    if (page === 'review') syncReviewSelection();
    else render();
  }
}

async function refreshReview() {
  if (reviewLoading) return;
  reviewLoading = true;
  queue = null;
  if (page === 'review') renderReview();
  try {
    queue = await api('admin/queue');
    for (const kind of Object.keys(selectedReviews)) {
      const pending = new Set(queue[kind].map(item => String(item.id)));
      for (const id of selectedReviews[kind]) if (!pending.has(id)) selectedReviews[kind].delete(id);
    }
  }
  catch (error) { if (page === 'review') feedback(error.message, true); }
  finally {
    reviewLoading = false;
    if (page === 'review') renderReview();
  }
}

function openReview(button) {
  const kind = button.dataset.review;
  const item = queue[kind].find(row => String(row.id) === button.dataset.id);
  const isCategory = kind === 'categories';
  const image = isCategory ? item.cardImage : item.image;
  activeReview = { id: item.id, endpoint: reviewEndpoint[kind] };
  $('#editorTitle').textContent = isCategory ? '审核分类申请' : '审核卡片';
  editForm.innerHTML = `<strong>${esc(isCategory ? item.name : item.title)}</strong>
    <p>提交人 ${esc(item.user)}${isCategory ? '' : ` · ${esc(item.category)} · ${esc(item.rarity)} · ${item.shareProfile ? '公开个人信息' : '个人信息不公开'}`}</p>
    <p class="review-text">${esc(isCategory ? item.reason : item.body)}</p>
    ${isCategory && item.cardTitle ? `<strong>附带卡片 · ${esc(item.cardTitle)}</strong><p class="review-text">${esc(item.cardBody)}</p><p class="hint">分类通过后，附带卡片进入卡片审核。拒绝分类时一并拒绝。</p>` : ''}
    ${image ? reviewThumbnail(image, true) : ''}
    <p id="editorStatus" role="alert"></p>
    <div class="review-actions"><button value="reject">拒绝</button><button class="primary" value="approve">通过</button></div>`;
  editor.showModal();
}

async function submitReview(action) {
  if (!['approve', 'reject'].includes(action)) return;
  const { id, endpoint } = activeReview;
  const buttons = [...editForm.querySelectorAll('button')];
  if (buttons.some(button => button.disabled)) return;
  buttons.forEach(button => { button.disabled = true; });
  try {
    await api(endpoint, { id, action });
    editor.close();
    feedback(action === 'approve' ? '审核已通过' : '申请已拒绝');
    await refreshReview();
    data = await api('admin/manage');
    if (page !== 'review') render();
  } catch (error) {
    if (editor.open) $('#editorStatus').textContent = error.message;
    else feedback(error.message, true);
  } finally { buttons.forEach(button => { button.disabled = false; }); }
}

async function load() {
  try {
    data = await api('admin/manage');
    $('#loginView').hidden = true;
    $('#workspace').hidden = false;
    render();
  } catch (error) {
    $('#workspace').hidden = true;
    $('#loginView').hidden = false;
    $('#loginStatus').textContent = error.status === 401 ? '' : error.message;
  } finally {
    $('#loading').hidden = true;
  }
}

login.addEventListener('submit', async event => {
  event.preventDefault();
  const button = login.querySelector('button');
  button.disabled = true;
  $('#loginStatus').textContent = '';
  try {
    await api('login', Object.fromEntries(new FormData(login)));
    login.reset();
    await load();
  } catch (error) { $('#loginStatus').textContent = error.message; }
  finally { button.disabled = false; }
});

tabs.addEventListener('click', event => {
  const selected = event.target.closest('[data-page]')?.dataset.page;
  if (!selected || selected === page) return;
  page = selected;
  offset = 0;
  search = '';
  feedback('');
  render();
  if (page === 'review') refreshReview();
});

panel.addEventListener('input', event => {
  if (event.target.id !== 'search') return;
  search = event.target.value.trim().toLowerCase();
  offset = 0;
  renderRows();
});

function syncCardSelection() {
  const rows = [...panel.querySelectorAll('[data-select-card]')];
  const checked = rows.filter(row => row.checked).length;
  const selectPage = $('#selectCardPage');
  selectPage.checked = rows.length > 0 && checked === rows.length;
  selectPage.indeterminate = checked > 0 && checked < rows.length;
  selectPage.disabled = deletingCards || rows.length === 0;
  for (const row of rows) row.disabled = deletingCards;
  $('#selectedCardCount').textContent = `已选 ${selectedCards.size} 张`;
  $('#deleteSelectedCards').disabled = deletingCards || selectedCards.size === 0;
}

async function deleteSelectedCards() {
  const ids = [...selectedCards].map(Number);
  if (!ids.length || deletingCards || !confirm(`确定删除已选的 ${ids.length} 张卡片？删除后这些卡片将从卡片列表和抽卡池中移除。`)) return;
  deletingCards = true;
  syncCardSelection();
  try {
    await api('admin/manage', {kind: 'delete-cards', ids});
    selectedCards.clear();
    data = await api('admin/manage');
    if (page === 'cards') render();
    feedback('已删除所选卡片');
  } catch (error) { feedback(error.message, true); }
  finally {
    deletingCards = false;
    if (page === 'cards') syncCardSelection();
  }
}

document.addEventListener('click', event => {
  const thumbnail = event.target.closest('[data-review-image]');
  if (!thumbnail) return;
  $('#reviewFullImage').src = thumbnail.dataset.reviewImage;
  $('#reviewImageDialog').showModal();
});

panel.addEventListener('change', event => {
  const control = event.target;
  const kind = control.dataset.reviewAll || control.dataset.reviewSelect;
  if (!kind) return;
  const rows = control.dataset.reviewAll
    ? control.closest('table').querySelectorAll('[data-review-select]')
    : [control];
  for (const row of rows) {
    row.checked = control.checked;
    if (row.checked) selectedReviews[kind].add(row.value);
    else selectedReviews[kind].delete(row.value);
  }
  syncReviewSelection();
});
panel.addEventListener('change', event => {
  if (event.target.id === 'selectCardPage' || event.target.matches('[data-select-card]')) {
    const rows = event.target.id === 'selectCardPage' ? panel.querySelectorAll('[data-select-card]') : [event.target];
    for (const row of rows) {
      row.checked = event.target.checked;
      if (row.checked) selectedCards.add(row.dataset.selectCard);
      else selectedCards.delete(row.dataset.selectCard);
    }
    syncCardSelection();
    return;
  }
  const field = event.target.dataset.cardFilter;
  if (!field) return;
  cardFilters[field] = event.target.value;
  offset = 0;
  renderRows();
});

panel.addEventListener('click', event => {
  if (event.target.id === 'resetTaskRewardSearch') { taskRewardCode = ''; renderTaskRewards(); return; }
  const grant = event.target.closest('[data-grant-follow]');
  if (grant) {
    if (!confirm('已核实该用户关注了对应平台的开发者账号？确认后向该账号发放 10 次开包。')) return;
    grant.disabled = true;
    api('admin/task-rewards', {code:grant.dataset.grantFollow}).then(result => {
      feedback(result.alreadyGranted ? '这项任务已发放过奖励，不会重复发放' : '已向该账号发放 10 次开包');
      renderTaskRewards();
    }).catch(error => { feedback(error.message,true); grant.disabled = false; });
    return;
  }
  if (event.target.id === 'deleteSelectedCards') { deleteSelectedCards(); return; }
  if (event.target.id === 'resetCardFilters') {
    for (const select of panel.querySelectorAll('[data-card-filter]')) {
      select.value = '';
      cardFilters[select.dataset.cardFilter] = '';
    }
    offset = 0;
    renderRows();
    panel.querySelector('[data-card-filter]').focus();
    return;
  }
  const batch = event.target.closest('[data-review-batch]');
  if (batch) {
    batchReview(batch.closest('[data-review-list]').dataset.reviewList, batch.dataset.reviewBatch);
    return;
  }
  const review = event.target.closest('[data-review]');
  if (review) { openReview(review); return; }
  const id = event.target.closest('[data-edit]')?.dataset.edit;
  if (id) {
    const row = data[page].find(item => item.id === id);
    editForm.dataset.id = id;
    $('#editorTitle').textContent = { cards: '编辑卡片', categories: '编辑分类', users: '编辑用户' }[page];
    editForm.innerHTML = `${lists[page].fields(row)}<p id="editorStatus" role="alert"></p><button class="primary">保存</button>`;
    editor.showModal();
  } else if (event.target.id === 'previous' || event.target.id === 'next') {
    offset += event.target.id === 'next' ? pageSize : -pageSize;
    renderRows();
  }
});

async function save(form, payload) {
  const button = form.querySelector('button');
  button.disabled = true;
  feedback('');
  try {
    await api('admin/manage', payload);
    data = await api('admin/manage');
    if (editor.open) editor.close();
    render();
    feedback('已保存');
  } catch (error) {
    if (editor.open) $('#editorStatus').textContent = error.message;
    else feedback(error.message, true);
  } finally { button.disabled = false; }
}

panel.addEventListener('submit', event => {
  event.preventDefault();
  if (event.target.id === 'taskRewardSearch') { taskRewardCode = String(new FormData(event.target).get('code') || '').trim(); renderTaskRewards(); return; }
  if (event.target.id === 'homepageForm') { saveHomepage(event.target); return; }
  const values = new FormData(event.target);
  const rules = Object.fromEntries(Object.keys(parameters).map(key => [key, Number(values.get(key))]));
  rules.weights = tiers.map((_, i) => Number(values.get('w' + i)));
  save(event.target, {kind: 'rules', rules});
});

async function saveHomepage(form) {
  const values = new FormData(form);
  const amount = (name, money = false) => {
    const raw = String(values.get(name) || '').trim();
    if (!raw) return null;
    if (!(money ? /^\d+(?:\.\d{1,2})?$/ : /^\d+$/).test(raw)) throw new Error('金额最多两位小数，人数需填写整数');
    if (!money) return Number(raw);
    const [whole, fraction = ''] = raw.split('.');
    return Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  };
  const button = form.querySelector('button');
  button.disabled = true;
  try {
    const payload = {
      totalRevenueCents: amount('totalRevenueCents', true),
      totalExpenseCents: amount('totalExpenseCents', true),
      douyinFollowers: amount('douyinFollowers'),
      redbookFollowers: amount('redbookFollowers'),
      projects: homepageData.projects.map(p => ({id: p.id, name: String(values.get(`name_${p.id}`)).trim(), revenueCents: amount(`revenue_${p.id}`, true), users: p.id === 'jiyu' ? null : amount(`users_${p.id}`)})),
    };
    homepageData = await api('admin/homepage', payload);
    feedback('已保存，刷新主页即可看到更新');
  } catch (error) { feedback(error.message, true); }
  finally { button.disabled = false; }
}

editForm.addEventListener('submit', event => {
  event.preventDefault();
  if (page === 'review') { submitReview(event.submitter?.value); return; }
  const values = new FormData(editForm);
  const payload = {kind: {cards: 'card', categories: 'category', users: 'user'}[page], id: Number(editForm.dataset.id)};
  if (page === 'cards') {
    payload.name = values.get('name');
    payload.meaning = values.get('meaning');
    payload.rarity = values.get('rarity');
  }
  if (page === 'cards' || page === 'users') payload.disabled = values.has('disabled');
  if (page === 'categories') {
    payload.name = values.get('name');
    payload.sort = Number(values.get('sort'));
  }
  save(editForm, payload);
});

load();
