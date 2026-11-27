// Many WebSocket clients subscribed to every symbol. Checks the feed keeps ticking for all of them
// and that no client ever sees a symbol's seq go backwards under load.
import http from 'k6/http';
import ws from 'k6/ws';
import { check } from 'k6';
import { Counter } from 'k6/metrics';
import { BASE_URL } from './lib/api.js';

const SYMBOLS = ['NOVX', 'ZENT', 'ORBL', 'KAVI', 'TRIQ', 'LUMA', 'VEXA', 'SOLR'];
const SESSION_MS = 20000;

const ticksReceived = new Counter('ticks_received');
const seqOutOfOrder = new Counter('seq_out_of_order');

export const options = {
  vus: 50,
  iterations: 50,
  thresholds: {
    // 50 clients x 8 symbols x about 18 ticks in 20 seconds is about 7200. Well under that means
    // the server stopped sending to some clients.
    ticks_received: ['count>6000'],
    seq_out_of_order: ['count==0'],
    checks: ['rate==1'],
  },
};

export function setup() {
  const res = http.get(`${BASE_URL}/health`);
  if (res.status !== 200) throw new Error(`app is not up at ${BASE_URL} (status ${res.status})`);
}

export default function () {
  const url = `${BASE_URL.replace(/^http/, 'ws')}/ws`;
  const res = ws.connect(url, {}, (socket) => {
    const lastSeq = {};
    socket.on('open', () => {
      socket.send(JSON.stringify({ type: 'subscribe', symbols: SYMBOLS }));
      socket.setTimeout(() => socket.close(), SESSION_MS);
    });
    socket.on('message', (data) => {
      const msg = JSON.parse(data);
      if (msg.type !== 'tick') return;
      ticksReceived.add(1);
      const last = lastSeq[msg.symbol];
      if (last !== undefined && msg.seq <= last) seqOutOfOrder.add(1);
      lastSeq[msg.symbol] = msg.seq;
    });
  });
  check(res, { 'ws upgrade 101': (r) => r && r.status === 101 });
}
