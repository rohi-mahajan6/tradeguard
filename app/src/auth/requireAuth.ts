import type { NextFunction, Request, Response } from 'express';
import { verifyToken } from './token.js';

declare module 'express-serve-static-core' {
  interface Request {
    userId?: number;
  }
}

export function requireAuth(req: Request, res: Response, next: NextFunction): void {
  const header = req.headers.authorization ?? '';
  const [scheme, token] = header.split(' ');
  if (scheme !== 'Bearer' || !token) {
    res.status(401).json({ error: 'missing bearer token' });
    return;
  }
  try {
    req.userId = verifyToken(token);
    next();
  } catch (err) {
    res.status(401).json({ error: `token rejected: ${(err as Error).message}` });
  }
}
