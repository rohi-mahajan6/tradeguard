import type { Failure } from './report';
import { rules, UNKNOWN_HINT, type Category } from './rules';

export type Classified = Failure & { category: Category; hint: string };

export function classify(failure: Failure): Classified {
  const rule = rules.find((r) => r.matches(failure));
  return {
    ...failure,
    category: rule?.category ?? 'unknown',
    hint: rule?.hint ?? UNKNOWN_HINT,
  };
}
