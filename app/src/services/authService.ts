import bcrypt from 'bcryptjs';
import { config } from '../config.js';
import { withTransaction } from '../db/pool.js';

export type LoginResult =
  { ok: true; userId: number } | { ok: false; reason: 'invalid' | 'locked' };

// Compared against when the username does not exist, so an unknown user takes as long
// to reject as a wrong password and response time does not reveal which usernames exist.
const dummyHash = bcrypt.hashSync('no-such-user', 10);

export async function login(username: string, password: string): Promise<LoginResult> {
  return withTransaction(async (client) => {
    // FOR UPDATE makes parallel attempts for the same user count one at a time,
    // so five simultaneous wrong passwords still add up to five failures.
    const { rows } = await client.query<{
      id: number;
      password_hash: string;
      failed_logins: number;
      locked_at: Date | null;
    }>(
      'SELECT id, password_hash, failed_logins, locked_at FROM users WHERE username = $1 FOR UPDATE',
      [username],
    );
    const user = rows[0];

    if (!user) {
      await bcrypt.compare(password, dummyHash);
      console.log(`login failed for ${username}: unknown user`);
      return { ok: false, reason: 'invalid' };
    }

    if (user.locked_at) {
      console.log(`login refused for ${username}: account locked`);
      return { ok: false, reason: 'locked' };
    }

    if (await bcrypt.compare(password, user.password_hash)) {
      await client.query('UPDATE users SET failed_logins = 0 WHERE id = $1', [user.id]);
      return { ok: true, userId: user.id };
    }

    const failed = user.failed_logins + 1;
    const lock = failed >= config.maxFailedLogins;
    await client.query(
      'UPDATE users SET failed_logins = $2, locked_at = CASE WHEN $3 THEN now() END WHERE id = $1',
      [user.id, failed, lock],
    );
    if (lock) {
      console.log(`account ${username} locked after ${failed} failed logins`);
      return { ok: false, reason: 'locked' };
    }
    console.log(
      `login failed for ${username}: wrong password (attempt ${failed} of ${config.maxFailedLogins})`,
    );
    return { ok: false, reason: 'invalid' };
  });
}
