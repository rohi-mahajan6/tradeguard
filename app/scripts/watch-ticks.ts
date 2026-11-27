// Prints live ticks: npm run watch-ticks -- NOVX ZENT   (no symbols = all instruments)
import WebSocket from 'ws';

const httpUrl = process.env.APP_URL ?? 'http://localhost:3000';
const wsUrl = httpUrl.replace(/^http/, 'ws') + '/ws';

function rupees(paise: number): string {
  return `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
}

async function allSymbols(): Promise<string[]> {
  const res = await fetch(`${httpUrl}/market/instruments`);
  const instruments = (await res.json()) as { symbol: string }[];
  return instruments.map((i) => i.symbol);
}

const symbols = process.argv.length > 2 ? process.argv.slice(2) : await allSymbols();
const lastSeq = new Map<string, number>();
const socket = new WebSocket(wsUrl);

socket.on('open', () => {
  console.log(`connected to ${wsUrl}, subscribing to ${symbols.join(', ')}`);
  socket.send(JSON.stringify({ type: 'subscribe', symbols }));
});

socket.on('message', (data) => {
  const msg = JSON.parse(data.toString());
  if (msg.type !== 'tick') {
    console.log(`${msg.type}: ${msg.message ?? msg.symbols.join(', ')}`);
    return;
  }
  const time = new Date(msg.ts).toLocaleTimeString('en-GB');
  const last = lastSeq.get(msg.symbol);
  let note = '';
  if (last !== undefined && msg.seq <= last) note = `  <-- seq went backwards (last ${last})`;
  else if (last !== undefined && msg.seq > last + 1) note = `  <-- missed ${msg.seq - last - 1}`;
  lastSeq.set(msg.symbol, Math.max(msg.seq, last ?? 0));
  console.log(
    `${time}  ${msg.symbol.padEnd(4)}  ${rupees(msg.ltp).padStart(8)}  seq ${msg.seq}${note}`,
  );
});

socket.on('close', () => {
  console.log('connection closed');
  process.exit(0);
});

socket.on('error', (err) => {
  console.error(`cannot connect to ${wsUrl}: ${err.message}`);
  process.exit(1);
});
