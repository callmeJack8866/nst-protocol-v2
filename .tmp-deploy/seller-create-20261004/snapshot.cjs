const fs=require('fs'),{JsonRpcProvider,Contract,FetchRequest,keccak256}=require('ethers');
const request=new FetchRequest('https://bsc-testnet-rpc.publicnode.com');request.timeout=20000;
const provider=new JsonRpcProvider(request,97,{staticNetwork:true,batchMaxCount:1});
const base='.tmp-deploy/seller-create-20261004',mode=process.argv[2];
if(!['before','after'].includes(mode))throw Error('Expected before/after');
const targets={SellerOrderModule:'0x7A24feF8bcD2744E34B8982e7389Ad9F3a17aa7b',OptionsCore:'0x727EE51074cEC53123a7E1b10353A9ae98A4B4aB',OptionsSettlement:'0x3C6756ba03F6aA554557EB8F2E3B227bEc124C60',Config:'0x680F9a83e9BD7DD395c64BB486aBAF4521DcCf7D',VaultManager:'0xC8bf6480251b0D0aA7E5FbE427cE07d3Fa910223',OrderBook:'0x1ce19539D591D8D9Ab543b3A838d8771B21fDE2D',BuyerRFQModule:'0x9eFB50d8174d6A5AB1019014064F25AC8F78208a',QuoteModule:'0x3C09FFaEDe31Bd8D23c93c98098734cDD0b02716',FeedModule:'0x12B64C1aD66aD1BE08306bAdB9A3E393F9D87b3e'};
(async()=>{
 const block=await provider.getBlock('latest'),tag=block.number;
 const snapshot={chainId:97,blockNumber:tag,broadcast:false,implementations:{},orders:{},balances:{}};
 for(const [key,proxy]of Object.entries(targets)){
  const slot=await provider.getStorage(proxy,'0x360894a13ba1a3210667c828492db98dca3e2076cc3735a920a3ca505d382bbc',tag);
  const implementation='0x'+slot.slice(-40),code=await provider.getCode(implementation,tag);
  snapshot.implementations[key]={proxy,implementation,codeHash:keccak256(code)};
 }
 const core=new Contract(targets.OptionsCore,JSON.parse(fs.readFileSync('artifacts/contracts/core/OptionsCore.sol/OptionsCore.json')).abi,provider);
 for(const id of [199,211,213,216,219]){
  const order=await core.getOrder(id,{blockTag:tag});
  snapshot.orders[id]={status:Number(order.status),digest:keccak256(core.interface.encodeFunctionResult('getOrder',[order]))};
 }
 const token=new Contract('0x6ae0833E637D1d99F3FCB6204860386f6a6713C0',['function balanceOf(address) view returns(uint256)'],provider);
 for(const address of [targets.VaultManager,'0x937250E937eD956eD73fB8988FFe3fACB4bc4EeC','0x27ACB338cdA60B3C164365239b2eBc01001340D8'])snapshot.balances[address]=String(await token.balanceOf(address,{blockTag:tag}));
 fs.writeFileSync(base+'/state-'+mode+'.json',JSON.stringify(snapshot,null,2));
 if(mode==='after'){
  const before=JSON.parse(fs.readFileSync(base+'/state-before.json'));
  for(const key of Object.keys(targets))if(key!=='SellerOrderModule'&&JSON.stringify(snapshot.implementations[key])!==JSON.stringify(before.implementations[key]))throw Error('Unrelated implementation changed '+key);
  if(JSON.stringify(snapshot.orders)!==JSON.stringify(before.orders))throw Error('Sample order state changed; inspect before attributing');
  if(JSON.stringify(snapshot.balances)!==JSON.stringify(before.balances))throw Error('Sample USDT balances changed; inspect before attributing');
  if(snapshot.implementations.SellerOrderModule.implementation===before.implementations.SellerOrderModule.implementation)throw Error('Seller module not upgraded');
 }
 console.log('CHAIN_STATE_'+mode.toUpperCase()+'_VERIFIED block='+tag+' sampled orders/balances; unrelated implementations '+(mode==='after'?'unchanged':'captured'));
})().catch(e=>{console.error(e.message);process.exitCode=1}).finally(()=>provider.destroy());
