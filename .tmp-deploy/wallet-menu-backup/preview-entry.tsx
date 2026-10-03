import React from 'react';
import {createRoot} from 'react-dom/client';
import {MemoryRouter} from 'react-router-dom';
import Header from '../../frontend/src/components/Header';
import {WalletProvider,useWalletContext} from '../../frontend/src/context/WalletContext';
let selected='0x1111111111111111111111111111111111111111';
const mock={isMetaMask:true,request:async({method}:any)=>{
  if(method==='wallet_requestPermissions'){selected='0x2222222222222222222222222222222222222222';return [];}
  if(method==='eth_accounts'||method==='eth_requestAccounts')return [selected];
  if(method==='eth_chainId')return '0x61';
  if(method==='wallet_getPermissions')return [];
  throw new Error('Unexpected mock RPC '+method);
},on(){},removeListener(){}};
Object.defineProperty(window,'ethereum',{value:mock,configurable:true});
function Status(){const w=useWalletContext();return <main className="p-6 text-white"><p>模拟钱包交互测试（不发交易）</p><p role="status">{w.isConnected ? '已连接 '+w.account : w.isConnecting ? '连接中' : '已断开'}</p><button onClick={()=>window.dispatchEvent(new Event('focus'))}>测试窗口恢复焦点</button></main>}
createRoot(document.getElementById('root')!).render(<MemoryRouter><WalletProvider><Header/><Status/></WalletProvider></MemoryRouter>);
