export type InjectedEip1193Provider = {
    isMetaMask?: boolean;
    isBinance?: boolean;
    isOkxWallet?: boolean;
    isOKExWallet?: boolean;
    isCoinbaseWallet?: boolean;
    isBraveWallet?: boolean;
    isRabby?: boolean;
    isTrust?: boolean;
    isFrame?: boolean;
    _metamask?: { isUnlocked?: () => Promise<boolean> };
    providers?: InjectedEip1193Provider[];
    request: (request: { method: string; params?: unknown[] | Record<string, unknown> }) => Promise<unknown>;
    on?: (eventName: string, callback: (...args: unknown[]) => void) => void;
    removeListener?: (eventName: string, callback: (...args: unknown[]) => void) => void;
};

type WalletPermission = {
    parentCapability?: string;
    caveats?: Array<{
        type?: string;
        value?: unknown;
    }>;
};

const hasRequest = (provider: InjectedEip1193Provider | null | undefined): provider is InjectedEip1193Provider =>
    Boolean(provider?.request);

const hasNonMetaMaskFlag = (provider: InjectedEip1193Provider) =>
    Boolean(
        provider.isBinance ||
        provider.isOkxWallet ||
        provider.isOKExWallet ||
        provider.isCoinbaseWallet ||
        provider.isBraveWallet ||
        provider.isRabby ||
        provider.isTrust ||
        provider.isFrame,
    );

const getProviderCandidates = (ethereum: InjectedEip1193Provider): InjectedEip1193Provider[] => {
    const providers = ethereum.providers?.length ? ethereum.providers : [ethereum];
    return providers.filter(hasRequest);
};

export const selectInjectedEvmProvider = (
    ethereum: InjectedEip1193Provider | null | undefined,
): InjectedEip1193Provider | null => {
    if (!ethereum) return null;

    const providers = getProviderCandidates(ethereum);
    return (
        providers.find((provider) => provider.isMetaMask && Boolean(provider._metamask) && !hasNonMetaMaskFlag(provider)) ||
        providers.find((provider) => provider.isMetaMask && !hasNonMetaMaskFlag(provider)) ||
        providers.find((provider) => provider.isBinance) ||
        providers.find((provider) => provider.isOkxWallet) ||
        providers.find((provider) => provider.isOKExWallet) ||
        null
    );
};

const collectWalletMessages = (err: unknown): string[] => {
    const messages: string[] = [];
    const error = err as {
        message?: unknown;
        info?: { error?: { message?: unknown } };
        data?: { message?: unknown };
        cause?: { message?: unknown };
    };

    for (const message of [error.message, error.info?.error?.message, error.data?.message, error.cause?.message]) {
        if (typeof message === 'string' && message) messages.push(message);
    }

    return messages;
};

export const getWalletErrorText = (err: unknown) => collectWalletMessages(err).join(' ');

export const isUnsupportedCaip25ScopeError = (err: unknown) => {
    const message = getWalletErrorText(err).toLowerCase();
    return (
        message.includes('endowment:caip25') &&
        message.includes('authorizedscopes') &&
        (message.includes('bip122') || message.includes('not supported by the wallet'))
    );
};

const permissionContainsUnsupportedScope = (permission: WalletPermission) => {
    const serialized = JSON.stringify(permission).toLowerCase();
    return (
        permission.parentCapability === 'endowment:caip25' ||
        (serialized.includes('authorizedscopes') && serialized.includes('bip122')) ||
        serialized.includes('endowment:caip25')
    );
};

const revokePermission = async (provider: InjectedEip1193Provider, permissionName: string) => {
    await provider.request({
        method: 'wallet_revokePermissions',
        params: [{ [permissionName]: {} }],
    });
};

export const revokeStaleCaip25Permissions = async (provider: InjectedEip1193Provider) => {
    let permissions: WalletPermission[] = [];
    try {
        permissions = await provider.request({ method: 'wallet_getPermissions' }) as WalletPermission[];
    } catch {
        return false;
    }

    const hasStaleCaip25 = permissions.some(permissionContainsUnsupportedScope);
    if (!hasStaleCaip25) return false;

    for (const permissionName of ['endowment:caip25', 'eth_accounts']) {
        try {
            await revokePermission(provider, permissionName);
        } catch (err) {
            console.warn(`Failed to revoke ${permissionName}:`, err);
        }
    }

    return true;
};

export const requestEvmAccounts = async (provider: InjectedEip1193Provider) => {
    await revokeStaleCaip25Permissions(provider);

    try {
        return await provider.request({ method: 'eth_requestAccounts' }) as string[];
    } catch (err) {
        if (!isUnsupportedCaip25ScopeError(err)) throw err;

        for (const permissionName of ['endowment:caip25', 'eth_accounts']) {
            try {
                await revokePermission(provider, permissionName);
            } catch (revokeErr) {
                console.warn(`Failed to revoke ${permissionName}:`, revokeErr);
            }
        }

        return await provider.request({ method: 'eth_requestAccounts' }) as string[];
    }
};
