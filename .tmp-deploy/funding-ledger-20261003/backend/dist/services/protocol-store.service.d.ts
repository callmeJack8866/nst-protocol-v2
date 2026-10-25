export declare function ensureProtocolRuntimeSchema(): Promise<void>;
export declare function normalizeProtocolClient(row: any): any;
export declare function normalizeProtocolApiKey(row: any): any;
export declare function normalizeRuntimeOrder(row: any): any;
export declare function findProtocolClientById(clientId: string): Promise<any>;
export declare function findProtocolClientBySlug(slug: string): Promise<any>;
export declare function listProtocolClients(): Promise<any>;
export declare function createProtocolClientRecord(data: Record<string, any>): Promise<any>;
export declare function updateProtocolClientRecord(clientId: string, data: Record<string, any>): Promise<any>;
export declare function upsertProtocolClientRecord(data: Record<string, any>): Promise<any>;
export declare function findProtocolApiKeyByHash(keyHash: string): Promise<any>;
export declare function createProtocolApiKeyRecord(data: Record<string, any>): Promise<any>;
export declare function revokeProtocolApiKeyRecord(apiKeyId: string): Promise<any>;
export declare function touchProtocolApiKey(apiKeyId: string): Promise<void>;
export declare function countApiUsageLogs(clientId: string, since: Date): Promise<any>;
export declare function findApiUsageLog(clientId: string, requestId: string): Promise<any>;
export declare function createApiUsageLog(data: Record<string, any>): Promise<void>;
export declare function listApiUsageLogs(clientId: string, limit: number): Promise<any>;
export declare function createWebhookDeliveryRecord(data: Record<string, any>): Promise<any>;
export declare function updateWebhookDeliveryRecord(deliveryId: string, data: Record<string, any>): Promise<void>;
export declare function attachRuntimeOrderFields<T extends {
    id?: string | null;
}>(orders: T[]): Promise<T[]>;
export declare function findExistingRuntimeOrder(client: any, externalOrderId: string, feedType: string): Promise<any>;
export declare function createRuntimeOrder(data: Record<string, any>): Promise<any>;
export declare function getRuntimeOrderById(orderId: string): Promise<any>;
export declare function getClientRuntimeOrder(client: any, orderId: string): Promise<any>;
export declare function listClientRuntimeOrders(client: any, input: {
    status?: string;
    since?: string;
    limit: number;
    offset: number;
}): Promise<{
    orders: any[];
    total: number;
}>;
export declare function updateRuntimeOrderIpfsHash(orderId: string, ipfsHash: string): Promise<void>;
//# sourceMappingURL=protocol-store.service.d.ts.map