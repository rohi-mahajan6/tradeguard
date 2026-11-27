import http from 'k6/http';
import { check } from 'k6';

export const BASE_URL = __ENV.BASE_URL || 'http://localhost:3000';
const PASSWORD = __ENV.SEED_PASSWORD || 'Test@123';

// Users with enough funds for many small resting orders, and what they start with after reset.
// lowfunds is left out: its orders would be rejected with 422, which k6 counts as failed requests.
export const TRADERS = [
  { username: 'trader1', availablePaise: 10000000 },
  { username: 'trader2', availablePaise: 10000000 },
  { username: 'holder1', availablePaise: 5000000 },
];

const json = { headers: { 'Content-Type': 'application/json' } };

function auth(token) {
  return { headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` } };
}

// Each request carries a `name` tag, so thresholds can be set per endpoint.
export function login(username) {
  const res = http.post(
    `${BASE_URL}/auth/login`,
    JSON.stringify({ username, password: PASSWORD }),
    { ...json, tags: { name: 'login' } },
  );
  check(res, { 'login 200': (r) => r.status === 200 });
  return res.json('token');
}

export function getFunds(token) {
  const res = http.get(`${BASE_URL}/me`, { ...auth(token), tags: { name: 'me' } });
  return res.json('funds');
}

export function resetApp() {
  const res = http.post(`${BASE_URL}/test/reset`, null, { tags: { name: 'reset' } });
  if (res.status !== 200) throw new Error(`reset failed with ${res.status}: test hooks must be on`);
}

export function getInstruments() {
  const res = http.get(`${BASE_URL}/market/instruments`, { tags: { name: 'instruments' } });
  check(res, { 'instruments 200': (r) => r.status === 200 });
  return res;
}

export function getQuote(symbol) {
  const res = http.get(`${BASE_URL}/market/quote/${symbol}`, { tags: { name: 'quote' } });
  check(res, { 'quote 200': (r) => r.status === 200 });
  return res;
}

// A BUY LIMIT at the lower circuit rests as OPEN (the price cannot fall 20% during a test run),
// so placing and cancelling it exercises the funds lock without filling anything.
export function placeAndCancel(token) {
  const placed = http.post(
    `${BASE_URL}/orders`,
    JSON.stringify({ symbol: 'NOVX', side: 'BUY', type: 'LIMIT', qty: 1, price: 100000 }),
    { ...auth(token), tags: { name: 'place_order' } },
  );
  const ok = check(placed, {
    'place 201': (r) => r.status === 201,
    'order rests as OPEN': (r) => r.json('status') === 'OPEN',
  });
  if (!ok) return;

  const cancelled = http.post(`${BASE_URL}/orders/${placed.json('id')}/cancel`, null, {
    ...auth(token),
    tags: { name: 'cancel_order' },
  });
  check(cancelled, { 'cancel 200': (r) => r.status === 200 });
}
