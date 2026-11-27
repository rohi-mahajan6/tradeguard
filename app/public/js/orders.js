import { api, el, formatRupees, initPage, poll, refreshFunds } from './common.js';

const LIVE = ['OPEN', 'TRIGGER_PENDING'];
let lastRendered = '';

function money(paise) {
  return paise === null ? '' : formatRupees(paise);
}

function orderRow(order) {
  const tr = el('tr', { 'data-testid': `order-row-${order.id}` });
  const cells = [
    [String(order.id)],
    [order.symbol],
    [order.side],
    [order.type],
    [String(order.qty), 'num'],
    [money(order.price), 'num'],
    [money(order.triggerPrice), 'num'],
    [order.status, '', `order-status-${order.id}`],
    [money(order.fillPrice), 'num', `order-fill-${order.id}`],
    [order.rejectReason ?? '', '', `order-reason-${order.id}`],
  ];
  for (const [text, cls, testId] of cells) {
    const attrs = {};
    if (cls) attrs.class = cls;
    if (testId) attrs['data-testid'] = testId;
    tr.append(el('td', attrs, text));
  }
  const action = el('td');
  if (LIVE.includes(order.status)) {
    const cancel = el(
      'button',
      { type: 'button', 'data-testid': `order-cancel-${order.id}` },
      'Cancel',
    );
    cancel.addEventListener('click', () => cancelOrder(order.id));
    action.append(cancel);
  }
  tr.append(action);
  return tr;
}

async function loadOrders() {
  const { body: orders } = await api('/orders');
  // Rebuilding rows on every poll would detach a Cancel button while it is being clicked.
  const snapshot = JSON.stringify(orders);
  if (snapshot === lastRendered) return;
  lastRendered = snapshot;
  document
    .querySelector('[data-testid="orders-table"] tbody')
    .replaceChildren(...orders.map(orderRow));
  document
    .querySelector('[data-testid="orders-empty"]')
    .classList.toggle('hidden', orders.length > 0);
}

async function cancelOrder(id) {
  const message = document.querySelector('[data-testid="orders-message"]');
  const { status, body } = await api(`/orders/${id}/cancel`, { method: 'POST' });
  message.className = status === 200 ? 'message ok' : 'message error';
  message.textContent = status === 200 ? `Order ${id} cancelled` : body.error;
  await Promise.all([loadOrders(), refreshFunds()]);
}

if (initPage('orders')) poll(loadOrders);
