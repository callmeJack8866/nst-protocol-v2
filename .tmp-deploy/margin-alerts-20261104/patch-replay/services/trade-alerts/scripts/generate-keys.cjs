const fs=require('fs'),path=require('path'),crypto=require('crypto'),base=path.resolve(__dirname,'..'),target=path.join(base,'.env');
if(fs.existsSync(target))throw Error('.env already exists; preserve existing configuration');
const pair=crypto.generateKeyPairSync('ec',{namedCurve:'prime256v1'}),privateKey=pair.privateKey.export({format:'pem',type:'pkcs8'}).toString().replaceAll('\n','\\n');
const template=fs.readFileSync(path.join(base,'.env.example'),'utf8').replace(/^CONTACT_ENCRYPTION_KEY=$/m,'CONTACT_ENCRYPTION_KEY='+crypto.randomBytes(32).toString('hex')).replace(/^ATTESTATION_PRIVATE_KEY=$/m,'ATTESTATION_PRIVATE_KEY="'+privateKey+'"');
fs.writeFileSync(target,template,{flag:'wx',mode:0o600});console.log('Generated private configuration at '+target+'; keep it off Git. Frontend public JWK: '+JSON.stringify(pair.publicKey.export({format:'jwk'})));
