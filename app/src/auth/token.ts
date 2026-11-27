import jwt from 'jsonwebtoken';
import { bugs } from '../bugs.js';
import { config } from '../config.js';

// jsonwebtoken types expiresIn as a narrow string pattern like "15m"; env values are plain strings.
const expiresIn = config.jwtExpiresIn as jwt.SignOptions['expiresIn'];

export function signToken(userId: number): string {
  return jwt.sign({ sub: String(userId) }, config.jwtSecret, { algorithm: 'HS256', expiresIn });
}

// Throws if the signature is wrong, the token is malformed or it has expired.
export function verifyToken(token: string): number {
  const payload = jwt.verify(token, config.jwtSecret, {
    algorithms: ['HS256'],
    ignoreExpiration: bugs.tokenNoExpiry, // BUG_TOKEN_NO_EXPIRY
  });
  if (typeof payload === 'string' || !payload.sub) throw new Error('token has no subject');
  return Number(payload.sub);
}
