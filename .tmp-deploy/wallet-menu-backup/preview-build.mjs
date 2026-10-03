import {createRequire} from 'node:module';
import {resolve} from 'node:path';
import {readFileSync,readdirSync,writeFileSync} from 'node:fs';
const require=createRequire(resolve('frontend/package.json'));
const {buildSync}=require('esbuild');
const result=buildSync({entryPoints:['.tmp-deploy/wallet-menu-backup/preview-entry.tsx'],bundle:true,write:false,format:'iife',define:{'import.meta.env':'{}'},nodePaths:[resolve('frontend/node_modules')],jsx:'automatic'});
const css=readdirSync('frontend/dist/assets').find(n=>n.endsWith('.css'));
writeFileSync('.tmp-deploy/wallet-menu-backup/preview.html',`<!doctype html><html class="dark"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${readFileSync('frontend/dist/assets/'+css,'utf8')}</style><body style="background:#070b11"><div id="root"></div><script>${result.outputFiles[0].text}</script></body></html>`);
console.log('Mock-wallet preview built from current Header and WalletProvider');
