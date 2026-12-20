import { api, getConfig, getMe, renderHeader, renderFooter, mountAds, toast, $ } from './common.js';
import { pubCard } from './public-cards.js';

async function loadPublic() {
  const { quizzes } = await api('/api/public/quizzes?limit=6');
  if (!quizzes.length) return;
  $('#explore-grid').replaceChildren(...quizzes.map(pubCard));
  $('#explore-wrap').hidden = false;
}

const params = new URLSearchParams(location.search);
const next = (() => {
  const n = params.get('next') || '';
  return n.startsWith('/') && !n.startsWith('//') ? n : '/dashboard';
})();

async function onSignedIn() {
  location.href = next;
}

function loadGoogle(clientId) {
  const script = document.createElement('script');
  script.src = 'https://accounts.google.com/gsi/client';
  script.async = true;
  script.onload = () => {
    window.google.accounts.id.initialize({
      client_id: clientId,
      callback: async ({ credential }) => {
        try {
          await api('/api/auth/google', { method: 'POST', body: { credential } });
          onSignedIn();
        } catch (err) {
          toast(err.message, 'bad');
        }
      },
      ux_mode: 'popup',
    });
    window.google.accounts.id.renderButton($('#google-btn'), {
      theme: 'outline', size: 'large', shape: 'rectangular', text: 'continue_with', width: 280,
    });
  };
  script.onerror = () => toast('Could not load Google sign-in. Check your connection or ad blocker.', 'bad');
  document.head.append(script);
}

async function init() {
  const [cfg, user] = await Promise.all([getConfig(), getMe()]);
  await renderHeader({ user });
  renderFooter();
  mountAds();
  loadPublic().catch(() => {});
  import('./feedback.js').then((m) => $('#feedback-box').replaceChildren(m.feedbackForm()));

  if (user) {
    if (params.get('next')) return onSignedIn();
    $('#signed-in').hidden = false;
    $('#signin-note').textContent = `Signed in as ${user.name}.`;
  } else {
    if (cfg.googleClientId) loadGoogle(cfg.googleClientId);
    if (cfg.devLogin) $('#dev-login').hidden = false;
    if (!cfg.googleClientId && !cfg.devLogin) $('#signin-note').textContent = 'Sign-in is not configured on this server yet.';
  }

  $('#dev-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      await api('/api/auth/dev', { method: 'POST', body: { name: e.target.name.value } });
      onSignedIn();
    } catch (err) {
      toast(err.message, 'bad');
    }
  });

  $('#join-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const code = e.target.code.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) return toast('Enter the code your host shared.', 'bad');
    location.href = '/join/' + code;
  });
}

init().catch((err) => toast(err.message, 'bad'));
