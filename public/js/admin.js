import { api, getMe, renderHeader, renderFooter, toast, el, $, icon, confirmDialog } from './common.js';

let items = [];

function render() {
  const f = $('#filter').value;
  const shown = items.filter((x) => f === 'all' || (f === 'unread' ? !x.read : x.kind === f));
  const unread = items.filter((x) => !x.read).length;
  $('#count').textContent = `${items.length} total · ${unread} unread`;
  if (!shown.length) {
    $('#list').replaceChildren(el('div', { class: 'card empty' }, el('div', { class: 'big' }, icon('share', 22)),
      el('h2', { text: items.length ? 'Nothing in this view' : 'No feedback yet' }),
      el('p', { class: 'muted', text: 'Messages sent from the feedback form on the home page or the Feedback link in the footer appear here.' })));
    return;
  }
  $('#list').replaceChildren(el('div', { class: 'fb-list' }, shown.map((x, i) => el('article', { class: 'card fb-item' + (x.read ? ' read' : ''), style: { animationDelay: `${Math.min(i, 10) * 0.03}s` } },
    el('div', { class: 'row' },
      el('span', { class: `pill fb-kind ${x.kind.toLowerCase()}`, text: x.kind }),
      !x.read ? el('span', { class: 'pill accent', text: 'New' }) : null,
      el('span', { class: 'small muted', text: new Date(x.at).toLocaleString() }),
      el('span', { class: 'grow' }),
      el('button', {
        class: 'btn sm ghost', text: x.read ? 'Mark unread' : 'Mark read', onclick: async () => {
          await api(`/api/admin/feedback/${x.id}`, { method: 'POST', body: { read: !x.read } }); x.read = !x.read; render();
        },
      }),
      el('button', {
        class: 'btn sm ghost icon danger', 'aria-label': 'Delete', title: 'Delete', onclick: async () => {
          if (!(await confirmDialog('Delete this message? This cannot be undone.', { okText: 'Delete', danger: true }))) return;
          await api(`/api/admin/feedback/${x.id}`, { method: 'DELETE' }); items = items.filter((y) => y !== x); render();
        },
      }, icon('trash', 15))),
    el('p', { class: 'fb-msg', text: x.message }),
    el('div', { class: 'small muted' },
      x.name || 'Anonymous',
      x.email ? [' · ', el('a', { href: `mailto:${x.email}?subject=${encodeURIComponent('Re: your feedback')}`, text: x.email })] : null,
      x.signedIn ? ' · signed-in host' : '',
      x.page ? ` · from ${x.page}` : ''),
  ))));
}

async function init() {
  const user = await getMe();
  if (!user) { location.href = '/?next=/admin/feedback'; return; }
  await renderHeader({ user });
  renderFooter();
  if (!user.isAdmin) {
    $('#list').replaceChildren(el('div', { class: 'card empty' }, el('h2', { text: 'Only the site owner can see feedback.' }),
      el('p', { class: 'muted', text: 'Add your Google email to ADMIN_EMAILS in the server settings.' })));
    return;
  }
  const res = await api('/api/admin/feedback');
  items = res.feedback;
  if (!res.emailOn) {
    $('#mail-note').replaceChildren(el('div', { class: 'notice info' }, icon('info', 16),
      el('span', { text: 'Email alerts are off. Add SMTP settings and FEEDBACK_TO to the server .env to also get each message by email (see DEPLOY.md).' })));
  }
  $('#filter').addEventListener('change', render);
  render();
  // opening the inbox marks nothing as read; use the buttons
}

init().catch((err) => toast(err.message, 'bad'));
