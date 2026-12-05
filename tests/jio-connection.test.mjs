import test from 'node:test';
import assert from 'node:assert/strict';
import {createBackend,createJioCipher,searchJio,fetchJioEpg} from '../server/backend.js';
import {fixture} from './fixture.mjs';

async function make(){
 const f=await fixture(),requests=[];
 const jio=async(q,session)=>{requests.push({q,session});return[{name:'Asianet HD',jioChannelId:'443',logoUrl:'https://images.example/logo.png',category:'Entertainment',language:'Malayalam',channelNumber:443,tvNumber:7109,aspectRatio:'16x9'}];};
 const epg=async(id,session)=>{requests.push({id,session});return f.epg();};
 const handle=createBackend({...f,jio,epg});
 const call=async(path,user='alice',method='GET',value)=>{const r=await handle(new Request('https://provider.test/account/'+path,{method,headers:{Authorization:'Bearer user-test-'+f[user].auth_user_id,'Content-Type':'application/json'},body:value===undefined?undefined:JSON.stringify(value)}));return{status:r.status,data:await r.json()};};
 const connect=async(user='alice')=>{const d=await call('jio/connect/send',user,'POST',{phone:f[user].jio_phone});return call('jio/connect/verify',user,'POST',{challengeId:d.data.challengeId,otp:'123456'});};
 return {...f,requests,call,connect};
}
test('Jio connection is encrypted, account scoped, and used by lookup and guide',async()=>{
 const f=await make();assert.equal((await f.call('jio?q=Asianet')).status,428);assert.equal((await f.call('jio/source')).status,428);
 assert.equal((await f.connect()).status,200);
 const connection=await f.call('jio/connection');assert.equal(connection.data.connected,true);assert.ok(!JSON.stringify(connection).includes('private-jio'));
 const source=await f.call('jio/source');assert.equal(source.status,200);assert.deepEqual(source.data,{ready:true,source:'jio-public-cdn'});
 const saved=f.connections.get(f.alice.auth_user_id);assert.ok(!JSON.stringify(saved).includes('private-jio'));assert.ok(saved.encrypted_session);
 assert.equal((await f.call('jio/connection','bob')).data.connected,false);
 assert.equal((await f.call('jio?q=Asianet','bob')).status,428);
 const lookup=await f.call('jio?q=Asianet');assert.equal(lookup.status,200);assert.equal(lookup.data.channels[0].jioChannelId,'443');
 assert.equal(f.requests[0].session.ssoToken,'private-jio-'+f.alice.jio_phone);
 const guide=await f.call('jio/epg?channelId=443');assert.equal(guide.status,200);assert.equal(guide.data.programs[0].title,'Preview programme');assert.equal(f.requests[1].session.ssoToken,f.requests[0].session.ssoToken);
 const added=await f.call('channels','alice','POST',{...lookup.data.channels[0],streamUrl:'https://owned.example/custom.m3u8'});assert.equal(added.status,200);
 const channel=await f.store.channel(added.data.id);assert.equal(channel.stream_url,'https://owned.example/custom.m3u8');assert.equal(channel.jio_channel_id,'443');assert.equal(channel.logo_url,'https://images.example/logo.png');assert.equal(channel.tv_number,7109);
 assert.equal((await f.call('jio/connection','alice','DELETE')).status,200);assert.equal((await f.call('jio?q=Asianet')).status,428);
});
test('OTP challenges cannot be borrowed by another account and invalid codes do not connect',async()=>{
 const f=await make(),sent=await f.call('jio/connect/send','alice','POST',{phone:f.alice.jio_phone});
 const body={challengeId:sent.data.challengeId,otp:'123456'};
 assert.equal((await f.call('jio/connect/verify','bob','POST',body)).status,403);
 assert.equal((await f.call('jio/connect/verify','alice','POST',{...body,otp:'111111'})).status,422);
 assert.equal((await f.call('jio/connection')).data.connected,false);
 assert.equal((await f.call('jio/connect/verify','alice','POST',body)).status,200);
 assert.equal((await f.call('jio/connect/verify','alice','POST',body)).status,403);
});
test('expired or transplanted encrypted sessions cannot be used',async()=>{
 const f=await make();await f.connect();
 const row=f.connections.get(f.alice.auth_user_id),session=await f.jioCipher.open(row.encrypted_session,f.alice.auth_user_id);
 await assert.rejects(()=>f.jioCipher.open(row.encrypted_session,f.bob.auth_user_id));
 await assert.rejects(()=>createJioCipher('different-secret').open(row.encrypted_session,f.alice.auth_user_id));
 row.encrypted_session=await f.jioCipher.seal({...session,expiresAt:Date.now()-1000},f.alice.auth_user_id);
 assert.equal((await f.call('jio/connection')).data.expired,true);assert.equal((await f.call('jio?q=Asianet')).status,428);
});
test('administrator Jio connection is independent of member connections',async()=>{
 const f=await fixture(),originalUser=f.auth.user;
 f.auth.user=async token=>token==='admin-test-jwt'?{id:'admin-auth-id',email:f.config.admin_email}:originalUser(token);
 const handle=createBackend({...f,jio:async(q,session)=>[{name:q,jioChannelId:'443'}]});
 const call=async(path,method='GET',value)=>{const r=await handle(new Request('https://provider.test/admin/'+path,{method,headers:{Authorization:'Bearer admin-test-jwt','Content-Type':'application/json'},body:value?JSON.stringify(value):undefined}));return{status:r.status,data:await r.json()};};
 assert.equal((await call('jio/connection')).data.connected,false);
 const send=await call('jio/connect/send','POST',{phone:'+919876543212'});
 assert.equal((await call('jio/connect/verify','POST',{challengeId:send.data.challengeId,otp:'123456'})).status,200);
 assert.equal((await call('jio?q=Asianet')).status,200);
 assert.ok(f.connections.has('admin-auth-id'));assert.equal(f.connections.has(f.alice.auth_user_id),false);
});
test('Jio catalogue and EPG requests carry the connected credentials and normalize programmes',async()=>{
 const original=globalThis.fetch,seen=[];const session={ssoToken:'unique-test-sso',authToken:'unique-auth',deviceId:'unique-device'};
 globalThis.fetch=async(url,init)=>{seen.push(init.headers);if(String(url).includes('dictionary'))return Response.json({channelCategoryMapping:{5:'Entertainment'}});if(String(url).includes('getepg'))return Response.json({epg:[{showname:'Live programme',startEpoch:Math.floor(Date.now()/1000)-30,endEpoch:Math.floor(Date.now()/1000)+3000}]});return Response.json({result:[{channel_id:443,channel_name:'Asianet HD',logoUrl:'asianet.png',channelCategoryId:5,channelLanguageId:7,stbChannelNumber:7109}]});};
 try{const channels=await searchJio('Asianet',session);assert.equal(channels[0].tvNumber,7109);assert.equal(channels[0].language,'Malayalam');assert.equal(channels[0].category,'Entertainment');const programmes=await fetchJioEpg('443',session);assert.equal(programmes.length,1);assert.ok(programmes[0].stopMs>1e12);assert.ok(seen.every(h=>h.ssoToken===session.ssoToken&&h.Accesstoken===session.authToken));
 globalThis.fetch=async()=>new Response('',{status:403});await assert.rejects(()=>fetchJioEpg('443',session),e=>e.status===428);
 }finally{globalThis.fetch=original;}
});
