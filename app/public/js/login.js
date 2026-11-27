import { setToken } from './common.js';

const form = document.querySelector('[data-testid="login-form"]');
const error = document.querySelector('[data-testid="login-error"]');

if (new URLSearchParams(location.search).get('reason') === 'expired') {
  document.querySelector('[data-testid="login-info"]').textContent =
    'Your session has expired. Please log in again.';
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  error.textContent = '';
  const data = new FormData(form);
  const res = await fetch('/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: data.get('username'), password: data.get('password') }),
  });
  const body = await res.json();
  if (res.ok) {
    setToken(body.token);
    location.href = '/market.html';
  } else {
    error.textContent = body.error;
  }
});
