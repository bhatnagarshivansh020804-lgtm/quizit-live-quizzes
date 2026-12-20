// Feedback form: messages go to the site owner's inbox (/admin/feedback) and, if set up, their email.
import { api, el, icon, toast, modal } from './common.js';

const KINDS = [['Idea', 'bulb'], ['Problem', 'flag'], ['Praise', 'check'], ['Question', 'info']];

export function feedbackForm({ onSent } = {}) {
  let kind = 'Idea';
  const kinds = el('div', { class: 'fb-kinds', role: 'radiogroup', 'aria-label': 'Type of feedback' }, KINDS.map(([k, ico]) => el('button', {
    type: 'button', class: 'chip', role: 'radio', 'aria-checked': String(k === kind), 'aria-pressed': String(k === kind),
    onclick: (e) => {
      kind = k;
      kinds.querySelectorAll('.chip').forEach((c) => { const on = c === e.currentTarget; c.setAttribute('aria-pressed', String(on)); c.setAttribute('aria-checked', String(on)); });
    },
  }, icon(ico, 14), k)));
  const message = el('textarea', { class: 'input', name: 'message', rows: 4, maxlength: 2000, required: true, placeholder: 'What should we improve, add or fix?', 'aria-label': 'Your feedback' });
  const name = el('input', { class: 'input', name: 'name', maxlength: 60, placeholder: 'Name (optional)', autocomplete: 'name', 'aria-label': 'Your name' });
  const email = el('input', { class: 'input', name: 'email', type: 'email', maxlength: 120, placeholder: 'Email, if you want a reply (optional)', autocomplete: 'email', 'aria-label': 'Your email' });
  const trap = el('input', { name: 'website', tabindex: '-1', autocomplete: 'off', 'aria-hidden': 'true', class: 'fb-trap' });
  const send = el('button', { class: 'btn primary', type: 'submit' }, icon('share', 15), 'Send feedback');
  const form = el('form', {
    class: 'fb-form',
    onsubmit: async (e) => {
      e.preventDefault();
      if (message.value.trim().length < 3) { message.focus(); return toast('Please write a little more.', 'bad'); }
      send.disabled = true;
      try {
        await api('/api/feedback', { method: 'POST', body: { kind, message: message.value, name: name.value, email: email.value, website: trap.value, page: location.pathname } });
        form.replaceChildren(el('div', { class: 'fb-thanks view-enter' }, el('span', { class: 'ic' }, icon('check', 20)),
          el('div', {}, el('b', { text: 'Thank you!' }), el('div', { class: 'muted small', text: 'Your message was sent. Every note is read.' }))));
        onSent?.();
      } catch (err) {
        toast(err.message, 'bad');
        send.disabled = false;
      }
    },
  }, kinds, message, el('div', { class: 'fb-row' }, name, email), trap,
  el('div', { class: 'fb-foot' }, el('span', { class: 'small muted', text: 'Goes straight to the person who runs this site.' }), send));
  return form;
}

export function openFeedback() {
  let m;
  m = modal({ title: 'Send feedback', body: feedbackForm({ onSent: () => setTimeout(() => m.close(), 1800) }) });
  setTimeout(() => m.box.querySelector('textarea')?.focus(), 50);
}
