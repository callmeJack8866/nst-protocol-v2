/**
 * IPFS 存储服务 — Pinata 集成
 *
 * 支持两种认证方式:
 * 1. Pinata JWT (推荐，PINATA_JWT 环境变量)
 * 2. Pinata API Key + Secret (PINATA_API_KEY + PINATA_SECRET_KEY)
 *
 * 开发模式下如无配置，自动降级为模拟哈希。
 *
 * @module services/ipfs.service
 */
/**
 * 上传 JSON 数据到 IPFS (Pinata)
 * @param data 任意 JSON 对象
 * @param name 可选文件名（用于 Pinata 标记）
 * @returns IPFS CID 哈希
 */
export declare function uploadToIPFS(data: object, name?: string): Promise<string>;
/**
 * 上传订单详情到 IPFS
 * @param order 订单数据
 * @returns IPFS CID
 */
export declare function uploadOrderToIPFS(order: {
    id: string;
    symbol: string;
    market: string;
    feedType: string;
    notionalAmount: number;
    specialConditions: any[];
    createdAt: Date;
}): Promise<string>;
/**
 * 上传价格证据到 IPFS
 * @param evidence 价格证据数据
 * @returns IPFS CID
 */
export declare function uploadEvidenceToIPFS(evidence: {
    orderId: string;
    feederId: string;
    price: number;
    source: string;
    screenshotBase64?: string;
    timestamp: Date;
}): Promise<string>;
/**
 * 上传 NFT 元数据到 IPFS
 * @param metadata ERC-721 标准元数据
 * @returns IPFS CID
 */
export declare function uploadNFTMetadataToIPFS(metadata: {
    name: string;
    description: string;
    image: string;
    attributes: Array<{
        trait_type: string;
        value: string | number;
    }>;
}): Promise<string>;
/**
 * 从 IPFS 获取数据
 * @param hash IPFS CID
 * @returns 解析后的 JSON 数据
 */
export declare function getFromIPFS<T>(hash: string): Promise<T>;
/**
 * 检查 Pinata 连接状态
 * @returns 是否可用
 */
export declare function checkIPFSHealth(): Promise<{
    available: boolean;
    gateway: string;
}>;
/**
 * 生成 keccak256 价格哈希（与链上合约一致）
 * 算法: keccak256(abi.encodePacked(price_in_wei, salt))
 *
 * @param price 价格（浮点数）
 * @param salt 盐值（bytes32 格式）
 * @returns keccak256 哈希
 */
export declare function generatePriceHash(price: number, salt: string): string;
/**
 * 验证价格哈希
 * @param price 价格
 * @param salt 盐值
 * @param expectedHash 期望的哈希
 * @returns 是否匹配
 */
export declare function verifyPriceHash(price: number, salt: string, expectedHash: string): boolean;
/**
 * 生成随机盐值（bytes32 格式）
 * @returns bytes32 格式随机盐值
 */
export declare function generateSalt(): string;
//# sourceMappingURL=ipfs.service.d.ts.map