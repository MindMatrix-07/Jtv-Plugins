import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/handler.js';
import {createBackend,hash} from '../server/backend.js';
import {fixture} from './fixture.mjs';
test('proxy consumes Jio context privately and returns only catalogue and EPG',async()=>{
 const original=globalThis.fetch,oldProof=process.env.ADMIN_AUTH_SECRET;
 process.env.ADMIN_AUTH_SECRET='fake-server-proof-for-relay';
 const seen=[];
 globalThis.fetch=async(url,init)=>{seen.push({url:String(url),headers:init.headers});
  if(String(url).includes('/functions/')){assert.equal(init.headers['X-JTV-Admin-Proof'],process.env.ADMIN_AUTH_SECRET);assert.equal(init.headers['X-JTV-Jio-Relay'],'vercel');assert.equal(init.headers.Authorization,'Bearer user-session');return Response.json({jioSession:{ssoToken:'private-relay-test-sso',authToken:'private-relay-auth'}});}
  assert.equal(init.headers.ssoToken,'private-relay-test-sso');
  if(String(url).includes('dictionary'))return Response.json({channelCategoryMapping:{5:'Entertainment'}});
  if(String(url).includes('getepg'))return Response.json({epg:[{showname:'Current show',startEpoch:Date.now()-1000,endEpoch:Date.now()+60000}]});
  return Response.json({result:[{channel_id:443,channel_name:'Surya test',channelLanguageId:7,channelCategoryId:5}]});
 };
 const call=async path=>{const r={headers:{},statusCode:200,setHeader(k,v){this.headers[k]=v;},end(b){this.body=JSON.parse(b);}};await handler({url:'/api/account/'+path,method:'GET',headers:{host:'portal.test',cookie:'jtv_user=user-session','x-jtv-jio-relay':'attacker'}},r);return r;};
 try{const catalogue=await call('jio?q=Surya');assert.equal(catalogue.statusCode,200);assert.equal(catalogue.body.channels[0].jioChannelId,'443');assert.ok(!JSON.stringify(catalogue.body).includes('private-relay'));
  const guide=await call('jio/epg?channelId=443');assert.equal(guide.statusCode,200);assert.equal(guide.body.programs[0].title,'Current show');assert.ok(!JSON.stringify(guide.body).includes('private-relay'));
 }finally{globalThis.fetch=original;if(oldProof===undefined)delete process.env.ADMIN_AUTH_SECRET;else process.env.ADMIN_AUTH_SECRET=oldProof;}
});
test('backend cannot release connected Jio credentials without the private relay proof',async()=>{
 const f=await fixture(),proof='fake-relay-proof-over-twenty-characters';
 const handle=createBackend({...f,adminEnvProofHash:await hash(proof)});
 await f.store.saveJioConnection(f.alice.auth_user_id,{encrypted_session:await f.jioCipher.seal({ssoToken:'private-sso',expiresAt:Date.now()+60000},f.alice.auth_user_id)});
 const call=async supplied=>handle(new Request('https://provider.test/account/jio?q=Surya',{headers:{Authorization:'Bearer user-test-'+f.alice.auth_user_id,'X-JTV-Jio-Relay':'vercel',...(supplied?{'X-JTV-Admin-Proof':supplied}:{})}}));
 assert.equal((await call()).status,403);assert.equal((await call('wrong')).status,403);
 const trusted=await call(proof);assert.equal(trusted.status,200);assert.equal((await trusted.json()).jioSession.ssoToken,'private-sso');
});
