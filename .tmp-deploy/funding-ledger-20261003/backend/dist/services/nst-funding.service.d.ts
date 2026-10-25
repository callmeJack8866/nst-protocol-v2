import { FundingContracts, FundingRow } from './nst-funding-parser';
export declare function getFundingLedger(orderId: number, chainId: number): Promise<{
    synchronizing: boolean;
    addresses: FundingContracts;
    version: number;
    chainId: number;
    orderId: number;
    fromBlock: number;
    toBlock: number;
    blockHash: string;
    complete: boolean;
    createdSeen: boolean;
    records: FundingRow[];
    events: any[];
    unresolved: string[];
    snapshot?: any;
    updatedAt: number;
    error?: string;
} | {
    chainId: number;
    orderId: number;
    records: never[];
    events: never[];
    complete: boolean;
    synchronizing: boolean;
    addresses: FundingContracts;
}>;
//# sourceMappingURL=nst-funding.service.d.ts.map