import { api, el, formatRupees, initPage, parseRupees, refreshFunds } from './common.js';

const rows = new Map();

function showPrice(symbol, ltp) {
  const row = rows.get(symbol);
  if (!row) return;
  const change = ltp - row.prevClose;
  const direction = change > 0 ? 'up' : change < 0 ? 'down' : '';
  row.ltp.textContent = formatRupees(ltp);
  row.change.textContent = formatRupees(change);
  row.changePct.textContent = `${((change / row.prevClose) * 100).toFixed(2)}%`;
  for (const cell of [row.change, row.changePct]) cell.className = `num ${direction}`;
}

function renderMarket(instruments) {
  const tbody = document.querySelector('[data-testid="market-table"] tbody');
  const symbolSelect = document.querySelector('[data-testid="order-symbol"]');
  for (const i of instruments) {
    const tr = el('tr', { 'data-testid': `quote-row-${i.symbol}` });
    const ltp = el('td', { class: 'num', 'data-testid': `quote-ltp-${i.symbol}` });
    const change = el('td', { class: 'num', 'data-testid': `quote-change-${i.symbol}` });
    const changePct = el('td', { class: 'num', 'data-testid': `quote-change-pct-${i.symbol}` });
    const trade = el('button', { type: 'button', 'data-testid': `trade-${i.symbol}` }, 'Trade');
    trade.addEventListener('click', () => selectSymbol(i.symbol));
    const action = el('td');
    action.append(trade);
    tr.append(el('td', {}, i.symbol), el('td', {}, i.name), ltp, change, changePct, action);
    tbody.append(tr);
    rows.set(i.symbol, { prevClose: i.prevClose, ltp, change, changePct });
    showPrice(i.symbol, i.ltp);
    symbolSelect.append(el('option', { value: i.symbol }, i.symbol));
  }
}

function selectSymbol(symbol) {
  document.querySelector('[data-testid="order-symbol"]').value = symbol;
  document.querySelector('[data-testid="order-qty"]').focus();
}

function connectFeed(symbols) {
  const status = document.querySelector('[data-testid="feed-status"]');
  const protocol = location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(`${protocol}://${location.host}/ws`);
  socket.addEventListener('open', () => {
    socket.send(JSON.stringify({ type: 'subscribe', symbols }));
    status.textContent = 'Live';
  });
  socket.addEventListener('message', (event) => {
    const msg = JSON.parse(event.data);
    if (msg.type === 'tick') showPrice(msg.symbol, msg.ltp);
  });
  socket.addEventListener('close', () => {
    status.textContent = 'Price feed disconnected. Reload the page to reconnect.';
  });
}

function updateFieldsForType() {
  const type = document.querySelector('[data-testid="order-type"]').value;
  document.querySelector('[data-field="price"]').classList.toggle('hidden', type === 'MARKET');
  document.querySelector('[data-field="trigger"]').classList.toggle('hidden', type !== 'SL');
}

// Builds the API body. Fields the type does not use are left out. Rupee amounts become paise
// here; qty is sent as typed, so the API's own validation message is what the user sees.
function orderBody(form) {
  const data = new FormData(form);
  const type = data.get('type');
  const body = {
    symbol: data.get('symbol'),
    side: data.get('side'),
    type,
    qty: Number(data.get('qty')),
  };
  if (type !== 'MARKET') body.price = parseRupees(data.get('price'));
  if (type === 'SL') body.triggerPrice = parseRupees(data.get('triggerPrice'));
  return body;
}

function describeOrder(order) {
  const fill = order.fillPrice === null ? '' : ` at ${formatRupees(order.fillPrice)}`;
  return `Order ${order.id} ${order.status}${fill}`;
}

async function submitOrder(event) {
  event.preventDefault();
  const message = document.querySelector('[data-testid="order-message"]');
  const body = orderBody(event.target);
  for (const field of ['price', 'triggerPrice']) {
    if (field in body && Number.isNaN(body[field])) {
      message.className = 'message error';
      message.textContent = `${field === 'price' ? 'Price' : 'Trigger price'} must be an amount like 1250.05`;
      return;
    }
  }
  const { status, body: result } = await api('/orders', {
    method: 'POST',
    body: JSON.stringify(body),
  });
  if (status === 201) {
    message.className = 'message ok';
    message.textContent = describeOrder(result);
  } else {
    message.className = 'message error';
    message.textContent = result.order
      ? `Order ${result.order.id} REJECTED: ${result.error}`
      : result.error;
  }
  await refreshFunds();
}

if (initPage('market')) {
  const { body: instruments } = await api('/market/instruments');
  renderMarket(instruments);
  connectFeed(instruments.map((i) => i.symbol));
  document
    .querySelector('[data-testid="order-type"]')
    .addEventListener('change', updateFieldsForType);
  document.querySelector('[data-testid="order-form"]').addEventListener('submit', submitOrder);
}
