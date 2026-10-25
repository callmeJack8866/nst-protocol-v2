import {ethers, upgrades, artifacts} from 'hardhat';
import fs from 'node:fs';
import path from 'node:path';
const base=__dirname;
const json=(value:any)=>JSON.stringify(value,(_,v)=>typeof v==='bigint'?v.toString():v,2);
const save=(file:string,value:any)=>fs.writeFileSync(path.join(base,file),json(value));
const addr=JSON.parse(fs.readFileSync('deployed-addresses.bscTestnet.uups.json','utf8'));
const names=['QuoteModule','OptionsCore','OptionsSettlementExerciseV2','FeedProtocol','VolumeBasedFeed'];
const key=(name:string)=>name==='OptionsSettlementExerciseV2'?'OptionsSettlement':name;

async function snapshot(file:string) {
 const block=await ethers.provider.getBlock('latest');if(!block)throw Error('No block');
 const at={blockTag:block.number};
 const book=await ethers.getContractAt('OrderBook',addr.OrderBook);
 const build=await artifacts.getBuildInfo('contracts/storage/OrderBook.sol:OrderBook');
 const layout=(build!.output.contracts['contracts/storage/OrderBook.sol'].OrderBook as any).storageLayout;
 const quoteMapping=layout.storage.find((s:any)=>s.label==='orderQuotes');
 const arrayType=layout.types[layout.types[quoteMapping.type].value];
 const quoteSlots=Math.ceil(Number(layout.types[arrayType.base].numberOfBytes)/32);
 const vault=await ethers.getContractAt('VaultManager',addr.VaultManager);
 const token=new ethers.Contract(addr.USDT,['function balanceOf(address) view returns(uint256)'],ethers.provider);
 const next=Number(await book.nextOrderId(at));if(next>10000)throw Error('Snapshot bounds exceeded');
 const orders:any[]=[],wallets=new Set<string>();
 for(let start=1;start<next;start+=3){
  const group=await Promise.all(Array.from({length:Math.min(3,next-start)},async(_,i)=>{
   const id=start+i,order=await book.getOrder(id,at);
   let quotes:any;
   try { quotes=await book.getQuotes(id,at); }
   catch(error:any) {
     // Some historical quotes already revert with enum panic on the live implementation.
     // Preserve/compare their exact storage instead; never rewrite or "repair" these records.
     if(error.data!=='0x4e487b710000000000000000000000000000000000000000000000000000000000000021')throw error;
     const slot=ethers.keccak256(ethers.AbiCoder.defaultAbiCoder().encode(['uint256','uint256'],[id,quoteMapping.slot]));
     const length=Number(BigInt(await ethers.provider.getStorage(addr.OrderBook,slot,block.number)));
     if(length>50)throw Error('Historical quote snapshot exceeds bound');
     const startSlot=BigInt(ethers.keccak256(slot)),raw:string[]=[];
     for(let s=0;s<length*quoteSlots;s+=3){
       raw.push(...await Promise.all(Array.from({length:Math.min(3,length*quoteSlots-s)},(_,j)=>ethers.provider.getStorage(addr.OrderBook,startSlot+BigInt(s+j),block.number))));
     }
     quotes={legacyEnumPanic:true,length,raw};console.log(`PRESERVED_RAW_QUOTES order=${id} count=${length}`);
   }
   if(order.buyer!==ethers.ZeroAddress)wallets.add(order.buyer);
   if(order.seller!==ethers.ZeroAddress)wallets.add(order.seller);
   if(Array.isArray(quotes))for(const quote of quotes)wallets.add(quote.seller);
   return {id,order:[...order],quotes:Array.isArray(quotes)?quotes.map((q:any)=>[...q]):quotes};
  }));orders.push(...group);
  if(start%30===1)console.log(`SNAPSHOT ${file} ${Math.min(start+2,next-1)}/${next-1}`);
 }
 const balances:any={};
 for(const wallet of [...wallets].sort()) balances[wallet]=String(await vault.userMarginBalance(wallet,addr.USDT,at));
 const pools:any={};for(const method of ['marginPoolBalance','profitPoolBalance','lpPoolBalance','interactPoolBalance','donationPoolBalance']) pools[method]=String(await vault[method](addr.USDT,at));
 const data={nextOrderId:next,orders,balances,pools,vaultUSDT:String(await token.balanceOf(addr.VaultManager,at))};
 const result={block:block.number,hash:ethers.keccak256(ethers.toUtf8Bytes(json(data))),data};save(file,result);return result;
}

async function main(){
 if((await ethers.provider.getNetwork()).chainId!==97n)throw Error('Only BSC Testnet');
 if(process.env.NST_TWO_WINDOWS_RELEASE!=='upgrade'){
   await snapshot('readonly-snapshot.json');console.log('READONLY snapshot complete; no transaction sent');return;
 }
 const gate=JSON.parse(fs.readFileSync('F:/Unstandardized_Products/FeedEngine/.deploy-tmp/two-windows-20261018/verification.json','utf8').replace(/^\uFEFF/,''));
 if(gate.checks.some((c:any)=>c.exitCode!==0)||gate.runtimeSizeGate.some((c:any)=>!c.deployable))throw Error('Tests/build/size gate not green');
 const recordPath=path.join(base,'chain-release.json');if(fs.existsSync(recordPath))throw Error('Existing release journal; inspect it before any retry');
 const preflight=JSON.parse(fs.readFileSync(path.join(base,'preflight.json'),'utf8'));
 const [signer]=await ethers.getSigners();
 const factories:any={};
 for(const name of names){
   const proxy=addr[key(name)];const impl=await upgrades.erc1967.getImplementationAddress(proxy);
   const before=preflight.checks.find((c:any)=>c.name===name);
   if(!before||impl.toLowerCase()!==before.implementation.toLowerCase())throw Error('Implementation drift '+name);
   const c=new ethers.Contract(proxy,['function hasRole(bytes32,address) view returns(bool)'],ethers.provider);
   if(!await c.hasRole(ethers.ZeroHash,signer.address))throw Error('Admin mismatch '+name);
   const a=await artifacts.readArtifact(name);if((a.deployedBytecode.length-2)/2>24576)throw Error('Oversize '+name);
 }
 await ethers.provider.call({data:'0x5f5ff3'});
 fs.copyFileSync('.openzeppelin/bsc-testnet.json',path.join(base,'openzeppelin-before-release.json'));
 const record:any={at:new Date().toISOString(),signer:signer.address,nonce:await signer.getNonce('pending'),chainId:97,activated:false,steps:[],old:preflight.checks};
 const journal=()=>save('chain-release.json',record);journal();
 const library=await(await ethers.getContractFactory('InitialTradeCancellation')).deploy();
 record.library={address:await library.getAddress(),tx:library.deploymentTransaction()!.hash};journal();
 await library.waitForDeployment();record.library.codeHash=ethers.keccak256(await ethers.provider.getCode(record.library.address));journal();
 for(const name of names){
   const factory=await ethers.getContractFactory(name,name==='QuoteModule'?{libraries:{InitialTradeCancellation:record.library.address}}:{});
   await upgrades.validateUpgrade(addr[key(name)],factory,{kind:'uups'});factories[name]=factory;
   const implementation=await upgrades.prepareUpgrade(addr[key(name)],factory,{kind:'uups'});
   record.steps.push({name,proxy:addr[key(name)],implementation,upgraded:false});journal();
   console.log('PREPARED '+name+' '+implementation);
 }
 const before=await snapshot('orders-before-upgrade.json');record.beforeHash=before.hash;journal();
 for(const step of record.steps){
   const proxy=new ethers.Contract(step.proxy,['function upgradeTo(address)'],signer);
   const tx=await proxy.upgradeTo(step.implementation);step.txHash=tx.hash;journal();
   const receipt=await tx.wait(1,120000);if(receipt?.status!==1)throw Error('Upgrade failed '+step.name);
   if(receipt.logs.some((log:any)=>log.topics[0]===ethers.id('Transfer(address,address,uint256)')))throw Error('Unexpected asset transfer in upgrade receipt');
   const actual=await upgrades.erc1967.getImplementationAddress(step.proxy);if(actual.toLowerCase()!==step.implementation.toLowerCase())throw Error('Implementation mismatch');
   step.upgraded=true;step.block=receipt.blockNumber;step.codeHash=ethers.keccak256(await ethers.provider.getCode(actual));journal();console.log('UPGRADED '+step.name);
 }
 const after=await snapshot('orders-after-upgrade.json');record.afterHash=after.hash;
 record.existingOrdersAndVaultUnchanged=before.hash===after.hash;journal();
 if(!record.existingOrdersAndVaultUnchanged)throw Error('Order/fund snapshot changed; investigate concurrent activity before activation');
 const quote=await ethers.getContractAt('QuoteModule',addr.QuoteModule);
 if((await quote.getInitialWindowDeadlines(0))[0]!==0n)throw Error('Unexpected early activation');
 console.log('UPGRADE_VERIFIED existing orders/quotes/vault ledger unchanged; new windows NOT activated yet');
}
main().catch(e=>{console.error(e.message);process.exitCode=1;});
