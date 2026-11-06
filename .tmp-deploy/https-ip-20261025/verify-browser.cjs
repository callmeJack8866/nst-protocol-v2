const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const{chromium}=require(require.resolve('playwright',{paths:['C:/Users/MT/.cache/codex-runtimes/codex-primary-runtime/dependencies/node/node_modules']}));
(async()=>{let browser,result={command:'node .tmp-deploy/https-ip-20261025/verify-browser.cjs',walletActions:0};try{
  browser=await chromium.launch({executablePath:'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',headless:true,args:['--no-proxy-server']});
  const context=await browser.newContext({ignoreHTTPSErrors:false,viewport:{width:1440,height:1000}}),page=await context.newPage();
  const failures=[];page.on('requestfailed',r=>{if(r.url().startsWith('https://165.154.40.91/'))failures.push({url:r.url().split('?')[0],reason:r.failure()?.errorText});});
  const response=await page.goto('https://165.154.40.91/nst/orders',{waitUntil:'domcontentloaded',timeout:30000});
  await page.getByText('NST Finance',{exact:true}).waitFor({timeout:20000});
  const pendingHealth=page.waitForResponse(r=>r.url().endsWith('/health'));
  const checks=await page.evaluate(async()=>{const res=await fetch('http://165.154.40.91/health');return{secureContext:window.isSecureContext,origin:location.origin,healthFetchInput:'http://165.154.40.91/health',healthStatus:res.status,healthResponseUrl:res.url,bodyText:document.body.innerText.slice(0,600),ipResources:performance.getEntriesByType('resource').map(r=>r.name).filter(u=>u.includes('165.154.40.91/')).map(u=>u.split('?')[0])};});
  const healthResponse=await pendingHealth,healthTransport={securityDetails:await healthResponse.securityDetails(),server:await healthResponse.serverAddr()};
  result={...result,status:response.status(),csp:response.headers()['content-security-policy'],checks,healthTransport,failures};
  // Chromium preserves the logical input URL after CSP upgrade; verify the actual TLS transport.
  assert.equal(response.status(),200);assert.equal(checks.secureContext,true);assert.equal(checks.healthStatus,200);assert.ok(healthTransport.securityDetails);assert.equal(healthTransport.server.port,443);assert.ok(checks.bodyText.includes('我的订单'));
  await page.screenshot({path:path.join(__dirname,'https-orders.png'),fullPage:true});
  result.exitStatus=0;console.log('BROWSER_SECURE_CONTEXT_CSP_UPGRADE_AND_UI_VERIFIED');
}catch(error){result.exitStatus=1;result.error=String(error);console.error(error);process.exitCode=1;}finally{await browser?.close();fs.writeFileSync(path.join(__dirname,'browser-verification.json'),JSON.stringify(result,null,2));}})();
