import { Router } from 'express';
import { requireAuth } from '../auth/requireAuth.js';
import { signToken } from '../auth/token.js';
import { config } from '../config.js';
import { pool } from '../db/pool.js';
import { login } from '../services/authService.js';

export const authRouter = Router();

authRouter.post('/auth/login', async (req, res) => {
  const { username, password } = req.body ?? {};
  if (typeof username !== 'string' || !username || typeof password !== 'string' || !password) {
    res.status(400).json({ error: 'username and password are required' });
    return;
  }

  const result = await login(username, password);
  if (result.ok) {
    res.json({ token: signToken(result.userId) });
  } else if (result.reason === 'locked') {
    res.status(423).json({
      error: `account locked after ${config.maxFailedLogins} failed login attempts`,
    });
  } else {
    res.status(401).json({ error: 'invalid username or password' });
  }
});

authRouter.get('/me', requireAuth, async (req, res) => {
  const { rows } = await pool.query<{
    id: number;
    username: string;
    available_paise: number;
    blocked_paise: number;
  }>(
    `SELECT u.id, u.username, f.available_paise, f.blocked_paise
     FROM users u JOIN funds f ON f.user_id = u.id
     WHERE u.id = $1`,
    [req.userId],
  );
  const user = rows[0];
  if (!user) {
    res.status(401).json({ error: `user ${req.userId} no longer exists` });
    return;
  }
  res.json({
    id: user.id,
    username: user.username,
    funds: { availablePaise: user.available_paise, blockedPaise: user.blocked_paise },
  });
});
