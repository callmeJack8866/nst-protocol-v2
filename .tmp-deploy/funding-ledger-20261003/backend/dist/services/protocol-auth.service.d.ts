export interface ProtocolKeyMaterial {
    apiKey: string;
    keyHash: string;
    keyPrefix: string;
}
export declare function hashSecret(secret: string): string;
export declare function generateApiKey(slug: string): ProtocolKeyMaterial;
export declare function sha256Hex(value: string): string;
export declare function stableBodyString(body: unknown): string;
export declare function buildSigningPayload(input: {
    timestamp: string;
    requestId: string;
    method: string;
    path: string;
    body: unknown;
}): string;
export declare function hmacSha256(secret: string, payload: string): string;
export declare function verifyProtocolSignature(input: {
    apiKey: string;
    signature: string;
    timestamp: string;
    requestId: string;
    method: string;
    path: string;
    body: unknown;
}): boolean;
export declare function isTimestampFresh(timestamp: string, skewMs?: number): boolean;
export declare function ensureProtocolClientFromEnv(apiKey: string, protocol: string): Promise<{
    client: any;
    protocolApiKey: any;
}>;
//# sourceMappingURL=protocol-auth.service.d.ts.map