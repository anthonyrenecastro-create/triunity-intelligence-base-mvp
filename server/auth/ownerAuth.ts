import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';

const SESSION_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_SESSIONS = 200;
const COOKIE_NAME = 'triunity_owner_session';

export interface OwnerSession {
  id: string;
  csrfToken: string;
  expiresAt: number;
}

function constantTimeEqual(a: string, b: string): boolean {
  const ah = createHash('sha256').update(a).digest();
  const bh = createHash('sha256').update(b).digest();
  return timingSafeEqual(ah, bh);
}

/**
 * Single-owner session authentication for Triunity Intelligence.
 * Configured via BASE_OWNER_PASSWORD (16+ chars) and BASE_SESSION_SECRET
 * (32+ chars). Sessions are HMAC-signed, HttpOnly cookies held in memory.
 */
class OwnerAuth {
  private sessions = new Map<string, OwnerSession>();

  private get password(): string {
    return process.env.BASE_OWNER_PASSWORD || '';
  }

  private get secret(): string {
    return process.env.BASE_SESSION_SECRET || '';
  }

  public get enabled(): boolean {
    return this.password.length >= 16 && this.secret.length >= 32;
  }

  private sign(id: string): string {
    return createHmac('sha256', this.secret).update(id).digest('base64url');
  }

  public login(password: unknown): { cookieValue: string; session: OwnerSession } {
    if (!this.enabled) throw new Error('Owner authentication is not configured.');
    if (typeof password !== 'string' || !constantTimeEqual(password, this.password)) {
      throw new Error('Invalid credentials.');
    }
    const now = Date.now();
    for (const [id, s] of this.sessions) {
      if (s.expiresAt <= now) this.sessions.delete(id);
    }
    if (this.sessions.size >= MAX_SESSIONS) {
      const oldest = this.sessions.keys().next().value;
      if (oldest) this.sessions.delete(oldest);
    }
    const id = randomBytes(32).toString('base64url');
    const session: OwnerSession = {
      id,
      csrfToken: randomBytes(32).toString('base64url'),
      expiresAt: now + SESSION_TTL_MS,
    };
    this.sessions.set(id, session);
    return { cookieValue: `${id}.${this.sign(id)}`, session };
  }

  public resolve(cookieHeader: string | undefined): OwnerSession | null {
    if (!cookieHeader || !this.enabled) return null;
    const part = cookieHeader.split(';').map(p => p.trim()).find(p => p.startsWith(`${COOKIE_NAME}=`));
    if (!part) return null;
    const value = part.slice(COOKIE_NAME.length + 1);
    const sep = value.lastIndexOf('.');
    if (sep < 1) return null;
    const id = value.slice(0, sep);
    const sig = value.slice(sep + 1);
    if (!constantTimeEqual(sig, this.sign(id))) return null;
    const session = this.sessions.get(id);
    if (!session || session.expiresAt <= Date.now()) {
      this.sessions.delete(id);
      return null;
    }
    return session;
  }

  public logout(cookieHeader: string | undefined): void {
    const session = this.resolve(cookieHeader);
    if (session) this.sessions.delete(session.id);
  }
}

export const ownerAuth = new OwnerAuth();
export const OWNER_COOKIE_NAME = COOKIE_NAME;

/** Express middleware: only the authenticated owner may proceed. */
export function requireOwner(req: Request, res: Response, next: NextFunction): void {
  if (!ownerAuth.enabled) {
    res.status(503).json({ error: 'Owner authentication is not configured on the server. Set BASE_OWNER_PASSWORD and BASE_SESSION_SECRET.' });
    return;
  }
  if (!ownerAuth.resolve(req.headers.cookie)) {
    res.status(401).json({ error: 'Owner login required.' });
    return;
  }
  next();
}
