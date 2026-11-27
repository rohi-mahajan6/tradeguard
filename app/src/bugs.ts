// Known defects that can be switched on to prove the tests catch them. All are off unless the
// matching env var is exactly "true". See docs/bug-toggles.md.
const FLAGS = {
  doubleDebit: 'BUG_DOUBLE_DEBIT',
  noRowLock: 'BUG_NO_ROW_LOCK',
  stalePrice: 'BUG_STALE_PRICE',
  outOfOrderTicks: 'BUG_OUT_OF_ORDER_TICKS',
  pnlRounding: 'BUG_PNL_ROUNDING',
  tokenNoExpiry: 'BUG_TOKEN_NO_EXPIRY',
  cancelNoRelease: 'BUG_CANCEL_NO_RELEASE',
} as const;

type BugName = keyof typeof FLAGS;

export const bugs = Object.fromEntries(
  Object.entries(FLAGS).map(([name, envVar]) => [name, process.env[envVar] === 'true']),
) as Record<BugName, boolean>;

// The symbol BUG_STALE_PRICE freezes.
export const STALE_SYMBOL = 'TRIQ';

export function activeBugs(): string[] {
  return Object.entries(FLAGS)
    .filter(([name]) => bugs[name as BugName])
    .map(([, envVar]) => envVar);
}
