// Seeded users from the app's seed script. Money in paise.
export const users = {
  trader1: { username: 'trader1', availablePaise: 10_000_000 },
  trader2: { username: 'trader2', availablePaise: 10_000_000 },
  lowfunds: { username: 'lowfunds', availablePaise: 50_000 },
  holder1: { username: 'holder1', availablePaise: 5_000_000 },
} as const;

export const MAX_FAILED_LOGINS = 5;
export const LOCKED_MESSAGE = `account locked after ${MAX_FAILED_LOGINS} failed login attempts`;
export const INVALID_LOGIN_MESSAGE = 'invalid username or password';
