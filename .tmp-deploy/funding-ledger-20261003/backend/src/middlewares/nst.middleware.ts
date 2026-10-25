import { Request, Response, NextFunction } from 'express';
import { requireProtocolAuth, clearApiKeyCache } from './protocol.middleware';

export { clearApiKeyCache };

/**
 * Legacy NST compatibility middleware.
 *
 * New integrations should use /api/v1 with signed X-Feed-* headers.
 * /api/nst keeps accepting configured legacy x-api-key clients and maps them
 * into the ProtocolClient tables for isolation, quotas, usage logs and webhooks.
 */
export function requireApiKey(req: Request, res: Response, next: NextFunction): void {
    requireProtocolAuth({ allowLegacyUnsigned: true })(req, res, next);
}

export function optionalApiKey(req: Request, _res: Response, next: NextFunction): void {
    const hasApiKey = Boolean(req.headers['x-feed-api-key'] || req.headers['x-api-key']);
    if (!hasApiKey) return next();
    requireProtocolAuth({ allowLegacyUnsigned: true })(req, _res, next);
}
