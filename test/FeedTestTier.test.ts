import {expect} from 'chai';
import {ethers,upgrades} from 'hardhat';
describe('BSC Testnet dynamic 1/1 tier',function(){
 async function fixture(){
  const [admin,buyer,seller,feeder,other]=await ethers.getSigners();
  const token=await(await ethers.getContractFactory('MockERC20')).deploy('USDT','USDT',18);
  const config=await upgrades.deployProxy(await ethers.getContractFactory('Config'),[admin.address],{kind:'uups'});
  const feed=await upgrades.deployProxy(await ethers.getContractFactory('FeedProtocol'),[await config.getAddress(),await token.getAddress(),admin.address],{kind:'uups'});
  const core=await(await ethers.getContractFactory('FeedTierCoreMock')).deploy(buyer.address,seller.address);
  await feed.setOptionsCore(await core.getAddress());
  await token.mint(buyer.address,ethers.parseEther('20'));await token.connect(buyer).approve(await feed.getAddress(),ethers.MaxUint256);
  await token.mint(feeder.address,ethers.parseEther('1000'));await token.connect(feeder).approve(await feed.getAddress(),ethers.MaxUint256);await feed.connect(feeder).registerFeeder(ethers.parseEther('100'));
  return{admin,buyer,seller,feeder,other,token,feed,core};
 }
 it('keeps old enum values and all three tier configurations unchanged',async()=>{
  const {feed}=await fixture();for(const [id,total,effective,fee]of [[0,5,3,'3'],[1,7,5,'5'],[2,10,7,'8']]){
   const c=await feed.tierConfigs(id);expect(c.totalFeeders).eq(total);expect(c.effectiveFeeds).eq(effective);expect(c.totalFee).eq(ethers.parseEther(String(fee)));
  }
 });
 it('requires admin, exactly 1/1 and 1 USDT, and BSC Testnet',async()=>{
  const {feed,other}=await fixture();const args=[3,1,1,ethers.parseEther('0.1'),ethers.parseEther('0.9'),ethers.parseEther('1')] as const;
  await expect(feed.connect(other).setTierConfig(...args)).to.be.reverted;
  if(Number((await ethers.provider.getNetwork()).chainId)!==97){await expect(feed.setTierConfig(...args)).revertedWithCustomError(feed,'InvalidRequest');await expect(feed.requestFeedPublic(1,1,3)).revertedWithCustomError(feed,'InvalidRequest');return;}
  await expect(feed.setTierConfig(3,5,1,...args.slice(3))).revertedWithCustomError(feed,'InvalidRequest');
  await expect(feed.setTierConfig(3,1,1,0,0,0)).revertedWithCustomError(feed,'InvalidRequest');await feed.setTierConfig(...args);expect(await feed.getFeedFee(3)).eq(ethers.parseEther('1'));
 });
 it('one real submission finalizes, updates price, pays exactly 1 USDT; duplicate request/callback blocked',async function(){
  if(Number((await ethers.provider.getNetwork()).chainId)!==97)this.skip();
  const {feed,buyer,feeder,token,core}=await fixture();await feed.setTierConfig(3,1,1,ethers.parseEther('0.1'),ethers.parseEther('0.9'),ethers.parseEther('1'));
  const before=await token.balanceOf(buyer.address);await feed.connect(buyer).requestFeedPublic(1,1,3);expect(before-await token.balanceOf(buyer.address)).eq(ethers.parseEther('1'));
  const request=await feed.feedRequests(1);expect(request.tier).eq(3);expect(request.totalFeeders).eq(1);
  await expect(feed.connect(buyer).requestFeedPublic(1,1,3)).revertedWithCustomError(feed,'ActiveFeedRequestExists');
  await feed.connect(feeder).submitFeed(1,ethers.parseEther('7.21'));expect((await feed.feedRequests(1)).finalized).eq(true);expect((await core.getOrder(1)).lastFeedPrice).eq(ethers.parseEther('7.21'));
  await expect(feed.submitExternalConsensus(1,ethers.parseEther('8'))).revertedWithCustomError(feed,'AlreadyFinalized');
 });
 it('rejects unconfigured 1/1 and non-dynamic uses',async()=>{
  const {feed,buyer}=await fixture();await expect(feed.connect(buyer).requestFeedPublic(1,1,3)).revertedWithCustomError(feed,'InvalidRequest');
  if(Number((await ethers.provider.getNetwork()).chainId)!==97)return;
  await feed.setTierConfig(3,1,1,ethers.parseEther('0.1'),ethers.parseEther('0.9'),ethers.parseEther('1'));
  for(const type of [0,2,3])await expect(feed.connect(buyer).requestFeedPublic(1,type,3)).revertedWithCustomError(feed,'InvalidRequest');
 });
 it('applies one active request to both parties; expiry unlocks new work and closes late dynamic writeback',async()=>{
  const {admin,buyer,seller,feed,token,core}=await fixture();
  const impl=await upgrades.erc1967.getImplementationAddress(await feed.getAddress());
  const runtime=ethers.getBytes(await ethers.provider.getCode(impl));
  expect(runtime.length).at.most(24576);
  for(const offset of [7311,7561,10714]){
   expect(ethers.hexlify(runtime.slice(offset,offset+32))).eq(ethers.zeroPadValue(impl,32).toLowerCase());
   runtime.fill(0,offset,offset+32);
  }
  expect(ethers.keccak256(runtime)).eq('0x2ad13201514f756b3c81b70be9e36f699602bb39e4002ad34be1c20fc0b01e95');
  await feed.grantProtocolRole(admin.address); await token.mint(admin.address,ethers.parseEther('20'));
  await token.approve(await feed.getAddress(),ethers.MaxUint256);
  await feed.createFeedRequest(1,1,0);
  const original=await feed.getFeedRequest(1), retained=await token.balanceOf(await feed.getAddress());
  for(const side of [buyer,seller]) await expect(feed.connect(side).requestFeedPublic(1,1,0)).revertedWithCustomError(feed,'ActiveFeedRequestExists');
  await expect(feed.createFeedRequest(1,1,0)).revertedWithCustomError(feed,'ActiveFeedRequestExists');
  expect(await token.balanceOf(await feed.getAddress())).eq(retained);
  await ethers.provider.send('evm_setNextBlockTimestamp',[Number(original.deadline)+1]);
  await expect(feed.submitExternalConsensus(1,ethers.parseEther('7.10'))).revertedWithCustomError(feed,'RequestExpired');
  await feed.createFeedRequest(1,1,0);
  await feed.submitExternalConsensus(2,ethers.parseEther('7.21'));
  expect((await core.getOrder(1)).lastFeedPrice).eq(ethers.parseEther('7.21'));
  await expect(feed.submitExternalConsensus(1,ethers.parseEther('7.10'))).revertedWithCustomError(feed,'RequestExpired');
  expect((await core.getOrder(1)).lastFeedPrice).eq(ethers.parseEther('7.21'));
  expect((await feed.getFeedRequest(1)).finalized).eq(false);
  expect(await token.balanceOf(await feed.getAddress())).eq(retained+await feed.getFeedFee(0));
 });
 it('does not introduce a timeout on the existing non-dynamic relay path',async()=>{
  const {admin,feed,token,core}=await fixture();await feed.grantProtocolRole(admin.address);
  await token.mint(admin.address,ethers.parseEther('10'));await token.approve(await feed.getAddress(),ethers.MaxUint256);
  await feed.createFeedRequest(1,0,0);const original=await feed.getFeedRequest(1);
  await ethers.provider.send('evm_setNextBlockTimestamp',[Number(original.deadline)+1]);
  await feed.submitExternalConsensus(1,ethers.parseEther('7.28'));
  expect((await core.getOrder(1)).lastFeedPrice).eq(ethers.parseEther('7.28'));
 });
});
