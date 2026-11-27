import { api, el, formatRupees, initPage, poll } from './common.js';

let lastRendered = '';

function pnlClass(paise) {
  return paise > 0 ? 'num up' : paise < 0 ? 'num down' : 'num';
}

function positionRow(p) {
  const tr = el('tr', { 'data-testid': `position-row-${p.symbol}` });
  tr.append(
    el('td', {}, p.symbol),
    el('td', { class: 'num', 'data-testid': `position-qty-${p.symbol}` }, String(p.qty)),
    el('td', { class: 'num', 'data-testid': `position-avg-${p.symbol}` }, formatRupees(p.avgPrice)),
    el('td', { class: 'num', 'data-testid': `position-ltp-${p.symbol}` }, formatRupees(p.ltp)),
    el(
      'td',
      { class: pnlClass(p.unrealizedPnl), 'data-testid': `position-unrealized-${p.symbol}` },
      formatRupees(p.unrealizedPnl),
    ),
    el(
      'td',
      { class: pnlClass(p.realizedPnl), 'data-testid': `position-realized-${p.symbol}` },
      formatRupees(p.realizedPnl),
    ),
  );
  return tr;
}

async function loadPortfolio() {
  const { body } = await api('/portfolio');
  const snapshot = JSON.stringify(body);
  if (snapshot === lastRendered) return;
  lastRendered = snapshot;
  document
    .querySelector('[data-testid="portfolio-table"] tbody')
    .replaceChildren(...body.positions.map(positionRow));
  document
    .querySelector('[data-testid="portfolio-empty"]')
    .classList.toggle('hidden', body.positions.length > 0);
  for (const [testId, value] of [
    ['total-unrealized', body.totals.unrealizedPnl],
    ['total-realized', body.totals.realizedPnl],
  ]) {
    const cell = document.querySelector(`[data-testid="${testId}"]`);
    cell.textContent = formatRupees(value);
    cell.className = pnlClass(value);
  }
}

if (initPage('portfolio')) poll(loadPortfolio);
