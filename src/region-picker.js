export function createRegionPicker(field, codeInput, api) {
  const selects = [...field.querySelectorAll('[data-region-level]')];
  const status = field.querySelector('[data-region-status]');
  const retry = field.querySelector('[data-region-retry]');
  const labels = ['省 / 自治区 / 直辖市', '市 / 地区', '区 / 县', '乡 / 镇 / 街道', '村 / 社区'];
  const cache = new Map();
  let generation = 0;
  let enabled = false;
  let retryAction = null;

  function clear(index) {
    const select = selects[index];
    select.replaceChildren(new Option(index === 0 ? '请选择省份' : `请选择${labels[index]}（可不选）`, ''));
    select.dataset.available = 'false';
    select.disabled = true;
  }
  function syncValue() {
    codeInput.value = selects.map(select => select.value).filter(Boolean).at(-1) || '';
    codeInput.dispatchEvent(new Event('input', {bubbles: true}));
  }
  async function children(parent) {
    if (!cache.has(parent)) cache.set(parent, api('regions?parent=' + encodeURIComponent(parent) + '&names=short-v1').catch(error => {cache.delete(parent);throw error;}));
    return cache.get(parent);
  }
  async function load(index, parent, token) {
    status.textContent = '正在读取' + labels[index] + '…';
    retry.hidden = true;
    try {
      const items = await children(parent);
      if (token !== generation) return;
      clear(index);
      for (const item of items) selects[index].append(new Option(item.name, item.code));
      selects[index].dataset.available = String(items.length > 0);
      selects[index].disabled = !enabled || !items.length;
      status.textContent = items.length ? '可逐级选择到村或社区，也可以只选择到你想公开的层级。' : '该地区在这份数据中没有下一级，可使用当前选择。';
    } catch (error) {
      if (token !== generation) return;
      status.textContent = '地区加载失败，请重试';
      retryAction = () => load(index, parent, generation);
      retry.hidden = false;
    }
  }
  selects.forEach((select, index) => {
    clear(index);
    select.addEventListener('change', async () => {
      const token = ++generation;
      for (let i = index + 1; i < selects.length; i++) clear(i);
      syncValue();
      retry.hidden = true;
      if (select.value && index + 1 < selects.length) await load(index + 1, select.value, token);
      else status.textContent = '已选择：' + selectedPath();
    });
  });
  retry.onclick = () => retryAction?.();
  function selectedPath() {
    return selects.filter(select => select.value).map(select => select.selectedOptions[0].textContent).join(' / ');
  }
  return {
    async loadInitial() { if (selects[0].options.length < 2) await load(0, '', generation); },
    selectedPath,
    setEnabled(value) {
      enabled = value;
      codeInput.disabled = !value;
      selects.forEach(select => { select.disabled = !value || select.dataset.available !== 'true'; });
    },
    reset() {
      generation++;
      selects[0].value = '';
      for (let i = 1; i < selects.length; i++) clear(i);
      codeInput.value = '';
      retry.hidden = true;
      status.textContent = '可逐级选择到村或社区，也可以只选择到你想公开的层级。';
    },
  };
}
