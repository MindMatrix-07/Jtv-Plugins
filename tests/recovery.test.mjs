import test from 'node:test';
import assert from 'node:assert/strict';
import {createBackend,HttpError} from '../server/backend.js';
import {fixture} from './fixture.mjs';
async function make(){
 const f=await fixture(),passwords=new Map(),updates=[];
 f.auth.resetMemberPassword=async(id,password)=>{updates.push(id);passwords.set(id,password);};
 const login=f.auth.phoneLogin;
 f.auth.phoneLogin=async(phone,password)=>{const u=await f.store.memberByPhone(phone);if(passwords.has(u?.auth_user_id)){if(password!==passwords.get(u.auth_user_id))throw new HttpError(401,'Incorrect password');return login(phone,'local-preview');}return login(phone,password);};
 const originalUser=f.auth.user;
 f.auth.user=async token=>token.startsWith('e30.')?{id:JSON.parse(atob(token.split('.')[1])).sub}:originalUser(token);
 const handle=createBackend({...f,adminAuthUserId:'admin-auth-id'});
 const call=async(path,value,token)=>{const r=await handle(new Request('https://provider.test/account/'+path,{method:value===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:value===undefined?undefined:JSON.stringify(value)}));return{status:r.status,data:await r.json()};};
 const send=async(kind='password',phone=f.alice.jio_phone)=>call('recovery/send',{kind,phone});
 const verify=async(kind='password')=>{const sent=await send(kind);return call('recovery/verify',{kind,challengeId:sent.data.challengeId,otp:'123456'});};
 return{...f,call,send,verify,updates,passwords};
}
test('only a verified registered number reveals its account ID and never a password',async()=>{
 const f=await make(),sent=await f.send('id');assert.equal(sent.status,200);assert.ok(!JSON.stringify(sent.data).includes(f.alice.public_id));
 const invalid=await f.call('recovery/verify',{kind:'id',challengeId:sent.data.challengeId,otp:'000000'});assert.equal(invalid.status,422);assert.ok(!JSON.stringify(invalid.data).includes(f.alice.public_id));
 const verified=await f.call('recovery/verify',{kind:'id',challengeId:sent.data.challengeId,otp:'123456'});assert.deepEqual(verified.data,{publicId:f.alice.public_id});assert.equal(f.updates.length,0);
 assert.equal((await f.call('recovery/reset',{resetTicket:sent.data.challengeId,password:'new-password',confirmPassword:'new-password'})).status,422);
});
test('signup and ID-only challenges cannot be used to reset a password',async()=>{
 const f=await make(),signup=await f.call('jio/send',{phone:f.alice.jio_phone});
 assert.equal((await f.call('recovery/verify',{kind:'password',challengeId:signup.data.challengeId,otp:'123456'})).status,422);
 const sent=await f.send('id');assert.equal((await f.call('recovery/verify',{kind:'password',challengeId:sent.data.challengeId,otp:'123456'})).status,422);assert.equal(f.updates.length,0);
});
test('reset is account bound, single use, preserves channels and accepts only the new password',async()=>{
 const f=await make(),verified=await f.verify();assert.equal(verified.status,200);const ticket=verified.data.resetTicket;
 assert.match(ticket,/^rcv_/);assert.ok(!JSON.stringify([...f.recoveries.values()]).includes(ticket));
 const body={resetTicket:ticket,password:'new-recovery-password',confirmPassword:'new-recovery-password',phone:f.bob.jio_phone,publicId:f.bob.public_id};
 assert.equal((await f.call('recovery/reset',{...body,confirmPassword:'does-not-match'})).status,400);
 const changed=await f.call('recovery/reset',body);assert.deepEqual(changed.data,{ok:true,publicId:f.alice.public_id});assert.deepEqual(f.updates,[f.alice.auth_user_id]);
 assert.equal((await f.call('recovery/reset',body)).status,422);assert.equal(f.updates.length,1);
 assert.equal((await f.call('login',{id:f.alice.public_id,password:'local-preview'})).status,401);
 assert.equal((await f.call('login',{id:f.alice.public_id,password:body.password})).status,200);
 assert.equal((await f.call('login',{id:f.bob.public_id,password:'local-preview'})).status,200);
 assert.equal((await f.store.channel(f.privateChannel.id)).owner_user_id,f.alice.id);
 assert.ok(!JSON.stringify(f.store.tables).includes(body.password));assert.ok(!JSON.stringify(changed.data).includes(body.password));
});
test('expired grants and exhausted OTP attempts never reset a password',async()=>{
 const f=await make(),sent=await f.send();for(let i=0;i<5;i++)assert.equal((await f.call('recovery/verify',{kind:'password',challengeId:sent.data.challengeId,otp:'000000'})).status,422);
 assert.equal((await f.call('recovery/verify',{kind:'password',challengeId:sent.data.challengeId,otp:'123456'})).status,422);
 const verified=await f.verify();for(const row of f.recoveries.values())row.expires_at=new Date(Date.now()-1000).toISOString();
 assert.equal((await f.call('recovery/reset',{resetTicket:verified.data.resetTicket,password:'new-password',confirmPassword:'new-password'})).status,422);assert.equal(f.updates.length,0);
});
test('password reset rejects old web sessions while a new verified session works',async()=>{
 const f=await make(),verified=await f.verify();await f.call('recovery/reset',{resetTicket:verified.data.resetTicket,password:'new-password',confirmPassword:'new-password'});
 const jwt=iat=>'e30.'+btoa(JSON.stringify({sub:f.alice.auth_user_id,iat}))+'.test-signature';
 assert.equal((await f.call('state',undefined,jwt(Math.floor(Date.now()/1000)-60))).status,401);
 assert.equal((await f.call('state',undefined,jwt(Math.floor(Date.now()/1000)+1))).status,200);
});
test('unknown and disabled accounts do not reset or create identities',async()=>{
 const f=await make(),sent=await f.send('password','+919876543299');assert.equal(sent.status,200);
 assert.equal((await f.call('recovery/verify',{kind:'password',challengeId:sent.data.challengeId,otp:'123456'})).status,404);
 f.alice.enabled=false;assert.equal((await f.verify()).status,403);assert.equal(f.updates.length,0);assert.equal(f.store.tables.jtv_users.length,2);
});
