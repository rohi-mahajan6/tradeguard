// Mixed load: many readers of market data, a few traders hammering their own funds row, and a
// steady trickle of logins (bcrypt is slow on purpose, so login has its own, looser threshold).
import { sleep } from 'k6';
import exec from 'k6/execution';
import { Counter } from 'k6/metrics';
import {
  getFunds,
  getInstruments,
  getQuote,
  login,
  placeAndCancel,
  resetApp,
  TRADERS,
} from './lib/api.js';

const SYMBOLS = ['NOVX', 'ZENT', 'ORBL', 'KAVI', 'TRIQ', 'LUMA', 'VEXA', 'SOLR'];

// Traders whose funds did not come back to the starting balance (see teardown).
const fundsMismatch = new Counter('funds_mismatch');

export const options = {
  scenarios: {
    market_readers: {
      executor: 'ramping-vus',
      exec: 'readMarket',
      startVUs: 0,
      stages: [
        { duration: '20s', target: 30 },
        { duration: '40s', target: 30 },
        { duration: '10s', target: 0 },
      ],
    },
    traders: {
      // Several VUs per user, so orders for the same user really do queue on the funds row lock.
      executor: 'constant-vus',
      exec: 'trade',
      vus: TRADERS.length * 2,
      duration: '70s',
    },
    logins: {
      executor: 'constant-arrival-rate',
      exec: 'logIn',
      rate: 2,
      timeUnit: '1s',
      duration: '70s',
      preAllocatedVUs: 4,
    },
  },
  thresholds: {
    http_req_failed: ['rate<0.01'],
    checks: ['rate>0.99'],
    funds_mismatch: ['count==0'],
    'http_req_duration{name:quote}': ['p(95)<200'],
    'http_req_duration{name:instruments}': ['p(95)<300'],
    'http_req_duration{name:place_order}': ['p(95)<400'],
    'http_req_duration{name:cancel_order}': ['p(95)<400'],
    'http_req_duration{name:login}': ['p(95)<800'],
  },
};

export function setup() {
  resetApp();
  return { tokens: TRADERS.map((t) => login(t.username)) };
}

export function readMarket() {
  getInstruments();
  getQuote(SYMBOLS[exec.vu.idInTest % SYMBOLS.length]);
  sleep(0.5);
}

export function trade({ tokens }) {
  placeAndCancel(tokens[exec.vu.idInTest % tokens.length]);
  sleep(0.2);
}

export function logIn() {
  login(TRADERS[exec.scenario.iterationInTest % TRADERS.length].username);
}

// Every order in this run is placed and then cancelled, so each trader must end exactly where they
// started. Fast responses mean nothing if a race quietly lost a funds update; this is the check
// that notices.
export function teardown({ tokens }) {
  TRADERS.forEach((trader, i) => {
    const funds = getFunds(tokens[i]);
    if (funds.availablePaise !== trader.availablePaise || funds.blockedPaise !== 0) {
      fundsMismatch.add(1);
      console.error(
        `${trader.username}: available ${funds.availablePaise}, blocked ${funds.blockedPaise}; ` +
          `expected ${trader.availablePaise} and 0`,
      );
    }
  });
}
