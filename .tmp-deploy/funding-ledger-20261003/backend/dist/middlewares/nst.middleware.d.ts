import { Request, Response, NextFunction } from 'express';
import { clearApiKeyCache } from './protocol.middleware';
export { clearApiKeyCache };
/**
 * Legacy NST compatibility middleware.
 *
 * New integrations should use /api/v1 with signed X-Feed-* headers.
 * /api/nst keeps accepting configured legacy x-api-key clients and maps them
 * into the ProtocolClient tables for isolation, quotas, usage logs and webhooks.
 */
export declare function requireApiKey(req: Request, res: Response, next: NextFunction): void;
export declare function optionalApiKey(req: Request, _res: Response, next: NextFunction): void;
//# sourceMappingURL=nst.middleware.d.ts.map