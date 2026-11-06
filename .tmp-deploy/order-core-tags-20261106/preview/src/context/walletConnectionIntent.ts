const KEY = 'nst.wallet.manuallyDisconnected';
export function readDisconnected(storage?: Pick<Storage, 'getItem'>) {
  try { return storage?.getItem(KEY) === '1'; } catch { return false; }
}
export function saveDisconnected(value: boolean, storage?: Pick<Storage, 'setItem' | 'removeItem'>) {
  try { if (value) storage?.setItem(KEY, '1'); else storage?.removeItem(KEY); } catch { /* Memory ref still protects this session. */ }
}
export async function requestWalletAccountSelection(provider: { request: (args: {method: string; params?: unknown[]}) => Promise<unknown> }) {
  try {
    await provider.request({ method: 'wallet_requestPermissions', params: [{ eth_accounts: {} }] });
  } catch (error: any) {
    if (error?.code === 4200 || error?.code === -32601) {
      throw new Error('当前钱包不支持网页选择账号，请在钱包插件中切换账户后重新连接。');
    }
    throw error;
  }
}
