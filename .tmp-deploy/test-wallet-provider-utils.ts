import assert from 'node:assert/strict';
import {
  isUnsupportedCaip25ScopeError,
  requestEvmAccounts,
  revokeStaleCaip25Permissions,
  selectInjectedEvmProvider,
  type InjectedEip1193Provider,
} from '../frontend/src/context/walletProviderUtils';

const calls: Array<{ method: string; params?: unknown[] | Record<string, unknown> }> = [];

const makeProvider = (overrides: Partial<InjectedEip1193Provider>): InjectedEip1193Provider => ({
  request: async ({ method, params }) => {
    calls.push({ method, params });
    return [];
  },
  ...overrides,
});

async function main() {
{
  const spoofedMetaMask = makeProvider({ isMetaMask: true, isOkxWallet: true });
  const realMetaMask = makeProvider({ isMetaMask: true, _metamask: {} });
  const root = makeProvider({ providers: [spoofedMetaMask, realMetaMask] });

  assert.equal(selectInjectedEvmProvider(root), realMetaMask);
}

{
  const binance = makeProvider({ isBinance: true });
  const root = makeProvider({ providers: [makeProvider({}), binance] });

  assert.equal(selectInjectedEvmProvider(root), binance);
}

{
  const error = new Error(
    'Invalid approved permissions request: endowment:caip25 error: Received scopeString value(s): bip122:000000000019d6689c085ae165831e93 for caveat of type "authorizedScopes" that are not supported by the wallet.',
  );

  assert.equal(isUnsupportedCaip25ScopeError(error), true);
}

{
  calls.length = 0;
  let attempt = 0;
  const provider = makeProvider({
    request: async ({ method, params }) => {
      calls.push({ method, params });
      if (method === 'wallet_getPermissions') return [];
      if (method === 'eth_requestAccounts' && attempt++ === 0) {
        throw new Error(
          'Invalid approved permissions request: endowment:caip25 error: Received scopeString value(s): bip122:000000000019d6689c085ae165831e93 for caveat of type "authorizedScopes" that are not supported by the wallet.',
        );
      }
      if (method === 'eth_requestAccounts') return ['0x0000000000000000000000000000000000000001'];
      return null;
    },
  });

  const accounts = await requestEvmAccounts(provider);

  assert.deepEqual(accounts, ['0x0000000000000000000000000000000000000001']);
  assert.deepEqual(calls.map((call) => call.method), [
    'wallet_getPermissions',
    'eth_requestAccounts',
    'wallet_revokePermissions',
    'wallet_revokePermissions',
    'eth_requestAccounts',
  ]);
  assert.deepEqual(calls[2].params, [{ 'endowment:caip25': {} }]);
  assert.deepEqual(calls[3].params, [{ eth_accounts: {} }]);
}

{
  calls.length = 0;
  const provider = makeProvider({
    request: async ({ method, params }) => {
      calls.push({ method, params });
      if (method === 'wallet_getPermissions') {
        return [{
          parentCapability: 'endowment:caip25',
          caveats: [{
            type: 'authorizedScopes',
            value: {
              requiredScopes: {},
              optionalScopes: {
                'bip122:000000000019d6689c085ae165831e93': {},
              },
            },
          }],
        }];
      }
      return null;
    },
  });

  const revoked = await revokeStaleCaip25Permissions(provider);

  assert.equal(revoked, true);
  assert.deepEqual(calls.map((call) => call.method), [
    'wallet_getPermissions',
    'wallet_revokePermissions',
    'wallet_revokePermissions',
  ]);
  assert.deepEqual(calls[1].params, [{ 'endowment:caip25': {} }]);
  assert.deepEqual(calls[2].params, [{ eth_accounts: {} }]);
}

console.log('wallet provider utils tests passed');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
