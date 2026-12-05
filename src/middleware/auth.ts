import { Request, Response, NextFunction } from 'express';
import { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { isAdminEmail, isFounderEmail } from '../server/email/resend.ts';

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
}

/**
 * Strictly verifies that a decoded Firebase ID token belongs to the authorized Founder
 * with a verified email address. Never trusts displayName, client claims, or unverified emails.
 */
export function isVerifiedFounder(user?: Pick<DecodedIdToken, 'email' | 'email_verified'> | null): boolean {
  if (!user || user.email_verified !== true) return false;
  return isFounderEmail(user.email);
}

/**
 * Strictly verifies that a decoded Firebase ID token belongs to an authorized Administrator
 * (including the Founder) with a verified email address.
 */
export function isVerifiedAdmin(user?: Pick<DecodedIdToken, 'email' | 'email_verified'> | null): boolean {
  if (!user || user.email_verified !== true) return false;
  return isAdminEmail(user.email);
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Unauthorized: Missing authentication token' });
    return;
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    next();
  } catch (error) {
    console.error('Error verifying Firebase ID token:', error);
    res.status(401).json({ error: 'Unauthorized: Invalid or expired token' });
  }
};

export const optionalAuth = async (
  req: AuthRequest,
  _res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const token = authHeader.split('Bearer ')[1];
    try {
      const decodedToken = await adminAuth.verifyIdToken(token);
      req.user = decodedToken;
    } catch {
      // Ignore invalid optional token and treat caller as unauthenticated
    }
  }
  next();
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  await requireAuth(req, res, () => {
    if (!isVerifiedAdmin(req.user)) {
      res.status(403).json({
        error: 'Forbidden: Verified administrator access is required.',
      });
      return;
    }
    next();
  });
};
