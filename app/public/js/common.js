const TOKEN_KEY = 'token';
const POLL_MS = 1000;

export function getToken() {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token) {
  localStorage.setItem(TOKEN_KEY, token);
}

function logout(reason) {
  localStorage.removeItem(TOKEN_KEY);
  location.href = reason ? `/login.html?reason=${reason}` : '/login.html';
}

// Money is integer paise everywhere except on screen. Formatting with integer maths keeps
// float rounding out of what the user sees.
export function formatRupees(paise) {
  const sign = paise < 0 ? '-' : '';
  const abs = Math.abs(paise);
  return `${sign}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

// "1250.05" -> 125005. Returns NaN for anything that is not a plain amount with up to 2 decimals.
export function parseRupees(text) {
  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return NaN;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}

export async function api(path, options = {}) {
  const res = await fetch(path, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${getToken()}`,
      ...options.headers,
    },
  });
  if (res.status === 401) {
    logout('expired');
    throw new Error('session expired');
  }
  return { status: res.status, body: await res.json() };
}

export function el(tag, attrs = {}, text = '') {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, value);
  node.textContent = text;
  return node;
}

export async function refreshFunds() {
  const { body } = await api('/me');
  document.querySelector('[data-testid="header-username"]').textContent = body.username;
  document.querySelector('[data-testid="funds-available"]').textContent = formatRupees(
    body.funds.availablePaise,
  );
  document.querySelector('[data-testid="funds-blocked"]').textContent = formatRupees(
    body.funds.blockedPaise,
  );
}

// Runs fn now and then every POLL_MS. Order status and P&L change when prices tick, so the
// pages that show them refresh on their own.
export function poll(fn) {
  fn();
  setInterval(fn, POLL_MS);
}

export function initPage(active) {
  if (!getToken()) {
    logout();
    return false;
  }
  const header = document.querySelector('header');
  header.innerHTML = `
    <span class="brand">TradeGuard</span>
    <nav>
      <a href="/market.html" data-testid="nav-market">Market</a>
      <a href="/orders.html" data-testid="nav-orders">Orders</a>
      <a href="/portfolio.html" data-testid="nav-portfolio">Portfolio</a>
    </nav>
    <span class="funds">
      Available <strong data-testid="funds-available">-</strong>
      Blocked <strong data-testid="funds-blocked">-</strong>
    </span>
    <span data-testid="header-username"></span>
    <button type="button" data-testid="logout-button">Log out</button>`;
  header.querySelector(`[data-testid="nav-${active}"]`).classList.add('active');
  header.querySelector('[data-testid="logout-button"]').addEventListener('click', () => logout());
  poll(refreshFunds);
  return true;
}
