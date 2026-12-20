import { getMe, renderHeader, renderFooter, mountAds } from './common.js';

(async () => {
  const user = await getMe().catch(() => null);
  await renderHeader({ user });
  renderFooter();
  mountAds();
})();
