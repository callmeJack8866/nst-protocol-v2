import { ethers } from 'ethers';
export type FundingContracts = {
    core: string;
    settlement: string;
    vault: string;
    token: string;
    feed: string;
    volume: string;
};
export type FundingRow = {
    orderId: number;
    category: string;
    feeName: string;
    feeType: string;
    amount: string;
    payer: string;
    receiver: string;
    relatedAction: string;
    txHash: string;
    logIndex: number;
    blockNumber: number;
    timestamp: number;
    derived: boolean;
    beneficiary?: string;
};
export declare function parseFundingReceipt({ orderId, receipt, transaction, order, before, interfaces, addresses }: {
    orderId: number;
    receipt: any;
    transaction: any;
    order: any;
    before?: any;
    interfaces: Record<string, ethers.Interface>;
    addresses: FundingContracts;
}): {
    rows: FundingRow[];
    events: any[];
    unresolved: string[];
};
//# sourceMappingURL=nst-funding-parser.d.ts.map