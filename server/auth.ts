import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';

function loadOrCreateFallbackSecret(): string {
  const secretPath = path.resolve(process.cwd(), 'data', '.session_secret');
  try {
    if (fs.existsSync(secretPath)) {
      const existing = fs.readFileSync(secretPath, 'utf8').trim();
      if (existing.length >= 32) return existing;
    }
    const created = crypto.randomBytes(32).toString('hex');
    fs.mkdirSync(path.dirname(secretPath), { recursive: true });
    fs.writeFileSync(secretPath, created, { mode: 0o600 });
    return created;
  } catch {
    return crypto.randomBytes(32).toString('hex');
  }
}

const FALLBACK_SECRET = loadOrCreateFallbackSecret();

function getSigningSecret(): string {
  return process.env.SESSION_SECRET || FALLBACK_SECRET;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, originalHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const original = Buffer.from(originalHex, 'hex');
  if (derived.length !== original.length) return false;
  return crypto.timingSafeEqual(derived, original);
}

export interface TokenPayload {
  sub: number;
  email: string;
  kind: 'customer' | 'staff';
  role?: 'owner' | 'manager' | 'staff';
  exp: number;
}

export function signToken(payload: Omit<TokenPayload, 'exp'>, ttlSeconds = 60 * 60 * 24 * 7): string {
  const full: TokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(full)).toString('base64url');
  const sig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const [encoded, sig] = token.split('.');
    if (!encoded || !sig) return null;
    const expectedSig = crypto.createHmac('sha256', getSigningSecret()).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expectedSig);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const decoded = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TokenPayload;
    if (!decoded.exp || decoded.exp < Math.floor(Date.now() / 1000)) return null;
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerOrCookie(req: Request, cookieName: string): TokenPayload | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice(7).trim();
    const parsed = verifyToken(token);
    if (parsed) return parsed;
  }
  const cookieVal = req.cookies?.[cookieName];
  if (typeof cookieVal === 'string' && cookieVal.length > 0) {
    return verifyToken(cookieVal);
  }
  return null;
}

export function setAuthCookie(res: Response, name: string, token: string) {
  res.cookie(name, token, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    maxAge: 1000 * 60 * 60 * 24 * 7,
    path: '/',
  });
}

export function clearAuthCookie(res: Response, name: string) {
  res.clearCookie(name, {
    httpOnly: true,
    secure: true,
    sameSite: 'none',
    partitioned: true,
    path: '/',
  });
}

export function verifyCsrfIfCookieAuth(req: Request, res: Response, next: NextFunction) {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return next();
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));
  if (hasBearer) return next();
  const hasCustomHeader = req.headers['x-requested-with'] === 'XMLHttpRequest';
  const origin = req.headers.origin;
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (hasCustomHeader) return next();
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) return next();
    } catch {
      // fall through
    }
  }
  return res.status(403).json({ error: 'Invalid request origin or missing security header.' });
}

// Simple sliding-window in-memory rate limiter
const rateBuckets = new Map<string, number[]>();

export function rateLimit(keyPrefix: string, maxRequests: number, windowMs: number) {
  return (req: Request, res: Response, next: NextFunction) => {
    const ip = req.ip || req.socket.remoteAddress || 'unknown';
    const key = `${keyPrefix}:${ip}`;
    const now = Date.now();
    const list = (rateBuckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (list.length >= maxRequests) {
      return res.status(429).json({ error: 'Too many requests. Please wait a moment and try again.' });
    }
    list.push(now);
    rateBuckets.set(key, list);
    next();
  };
}

export interface AuthedRequest extends Request {
  customer?: { id: number; email: string; name: string };
  staff?: { id: number; email: string; name: string; role: 'owner' | 'manager' | 'staff'; permissions: string[] };
}

export function attachCustomer(req: AuthedRequest, _res: Response, next: NextFunction) {
  const payload = extractBearerOrCookie(req, 'zayr_customer_session');
  if (payload && payload.kind === 'customer') {
    const row = db.prepare('SELECT id, email, name FROM customers WHERE id = ?').get(payload.sub) as
      | { id: number; email: string; name: string }
      | undefined;
    if (row) req.customer = row;
  }
  next();
}

export function requireCustomer(req: AuthedRequest, res: Response, next: NextFunction) {
  attachCustomer(req, res, () => {
    if (!req.customer) {
      return res.status(401).json({ error: 'Please sign in to access your customer account.' });
    }
    next();
  });
}

export function requireStaff(roles?: Array<'owner' | 'manager' | 'staff'>) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const payload = extractBearerOrCookie(req, 'zayr_admin_session');
    if (!payload || payload.kind !== 'staff') {
      return res.status(401).json({ error: 'Admin authentication required.' });
    }
    // Check env passcode virtual owner session
    if (payload.sub === 0 && process.env.ADMIN_PASSCODE) {
      req.staff = {
        id: 0,
        email: payload.email,
        name: 'Store Owner',
        role: 'owner',
        permissions: ['*'],
      };
      return next();
    }
    const staffRow = db
      .prepare('SELECT id, name, email, role, permissions, is_active FROM staff_users WHERE id = ?')
      .get(payload.sub) as
      | { id: number; name: string; email: string; role: 'owner' | 'manager' | 'staff'; permissions: string; is_active: number }
      | undefined;
    if (!staffRow || !staffRow.is_active) {
      return res.status(401).json({ error: 'Staff session is invalid or inactive.' });
    }
    if (roles && !roles.includes(staffRow.role)) {
      return res.status(403).json({ error: 'Insufficient role permissions for this action.' });
    }
    req.staff = {
      id: staffRow.id,
      name: staffRow.name,
      email: staffRow.email,
      role: staffRow.role,
      permissions: JSON.parse(staffRow.permissions || '[]'),
    };
    next();
  };
}

export function recordAudit(
  staff: AuthedRequest['staff'] | undefined,
  action: string,
  entityType: string,
  entityId: string | number | null,
  details = ''
) {
  try {
    db.prepare(
      'INSERT INTO audit_logs (staff_id, staff_email, action, entity_type, entity_id, details) VALUES (?, ?, ?, ?, ?, ?)'
    ).run(staff?.id ?? null, staff?.email ?? 'system', action, entityType, entityId ? String(entityId) : null, details);
  } catch {
    // Non-blocking audit log
  }
}
