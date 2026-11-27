import type { Seed } from '../helpers/invariants';
import { holder1Holdings } from './orders';
import { users } from './users';

// The state right after /test/reset, used as the starting point for the db invariant checks.
export const seed: Seed = {
  funds: Object.fromEntries(Object.values(users).map((u) => [u.username, u.availablePaise])),
  holdings: Object.entries(holder1Holdings).map(([symbol, h]) => ({
    username: users.holder1.username,
    symbol,
    qty: h.qty,
  })),
};
