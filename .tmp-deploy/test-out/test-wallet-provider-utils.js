"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const strict_1 = __importDefault(require("node:assert/strict"));
const walletProviderUtils_1 = require("../frontend/src/context/walletProviderUtils");
const calls = [];
const makeProvider = (overrides) => ({
    request: async ({ method, params }) => {
        calls.push({ method, params });
        return [];
    },
    ...overrides,
});
{
    const spoofedMetaMask = makeProvider({ isMetaMask: true, isOkxWallet: true });
    const realMetaMask = makeProvider({ isMetaMask: true, _metamask: {} });
    const root = makeProvider({ providers: [spoofedMetaMask, realMetaMask] });
    strict_1.default.equal((0, walletProviderUtils_1.selectInjectedEvmProvider)(root), realMetaMask);
}
{
    const binance = makeProvider({ isBinance: true });
    const root = makeProvider({ providers: [makeProvider({}), binance] });
    strict_1.default.equal((0, walletProviderUtils_1.selectInjectedEvmProvider)(root), binance);
}
{
    const error = new Error('Invalid approved permissions request: endowment:caip25 error: Received scopeString value(s): bip122:000000000019d6689c085ae165831e93 for caveat of type "authorizedScopes" that are not supported by the wallet.');
    strict_1.default.equal((0, walletProviderUtils_1.isUnsupportedCaip25ScopeError)(error), true);
}
{
    calls.length = 0;
    let attempt = 0;
    const provider = makeProvider({
        request: async ({ method, params }) => {
            calls.push({ method, params });
            if (method === 'eth_requestAccounts' && attempt++ === 0) {
                throw new Error('Invalid approved permissions request: endowment:caip25 error: Received scopeString value(s): bip122:000000000019d6689c085ae165831e93 for caveat of type "authorizedScopes" that are not supported by the wallet.');
            }
            if (method === 'eth_requestAccounts')
                return ['0x0000000000000000000000000000000000000001'];
            return null;
        },
    });
    const accounts = await (0, walletProviderUtils_1.requestEvmAccounts)(provider);
    strict_1.default.deepEqual(accounts, ['0x0000000000000000000000000000000000000001']);
    strict_1.default.deepEqual(calls.map((call) => call.method), [
        'eth_requestAccounts',
        'wallet_revokePermissions',
        'eth_requestAccounts',
    ]);
    strict_1.default.deepEqual(calls[1].params, [{ eth_accounts: {} }]);
}
console.log('wallet provider utils tests passed');
