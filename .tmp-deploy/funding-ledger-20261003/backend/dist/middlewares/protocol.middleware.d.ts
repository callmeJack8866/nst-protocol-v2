import { Request, Response, NextFunction } from 'express';
declare global {
    namespace Express {
        interface Request {
            protocolName?: string;
            apiKey?: string;
            protocolClient?: any;
            protocolApiKey?: any;
            protocolRequestId?: string;
            protocolLegacyAuth?: boolean;
        }
    }
}
interface ProtocolAuthOptions {
    allowLegacyUnsigned?: boolean;
}
export declare function clearApiKeyCache(): void;
export declare function requireProtocolAuth(options?: ProtocolAuthOptions): (req: Request, res: Response, next: NextFunction) => Promise<void | Response<any, Record<string, any>>>;
export {};
//# sourceMappingURL=protocol.middleware.d.ts.map