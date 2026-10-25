export declare const NST_TERMINAL_STATES: string[];
export declare function nstRequestTerminalStatus(request: {
    finalized: boolean;
    finalPrice: bigint;
    deadline: bigint | number;
}, nowSeconds: number, cancelled?: boolean): 'SETTLED' | 'EXPIRED' | null;
export declare function syncNstTerminalOrder(store: {
    updateMany: (args: any) => Promise<{
        count: number;
    }>;
}, emit: (event: string, data: any) => unknown, existing: {
    id: string;
    status: string;
} | null, status: 'SETTLED' | 'EXPIRED'): Promise<void>;
//# sourceMappingURL=nst-request-state.d.ts.map