// One user, short run. Checks the main endpoints work and are fast when there is no load.
import { sleep } from 'k6';
import { getInstruments, getQuote, login, placeAndCancel, resetApp } from './lib/api.js';

export const options = {
  vus: 1,
  duration: '30s',
  thresholds: {
    http_req_failed: ['rate==0'],
    checks: ['rate==1'],
    'http_req_duration{name:quote}': ['p(95)<100'],
    'http_req_duration{name:instruments}': ['p(95)<150'],
    'http_req_duration{name:place_order}': ['p(95)<200'],
    'http_req_duration{name:cancel_order}': ['p(95)<200'],
  },
};

export function setup() {
  resetApp();
  return { token: login('trader1') };
}

export default function ({ token }) {
  getInstruments();
  getQuote('NOVX');
  placeAndCancel(token);
  sleep(1);
}
