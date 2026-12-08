import { failLoading } from './loading.js?v=2';

for (const el of document.body.children) {
  if (el.id !== 'assetLoader' && !el.inert) {
    el.inert = true;
    el.dataset.loadingInert = 'true';
  }
}
document.querySelector('#assetRetry').onclick = () => location.reload();
import('./main.js?v=69').catch(error => {
  console.error('应用加载失败', error);
  failLoading();
});
