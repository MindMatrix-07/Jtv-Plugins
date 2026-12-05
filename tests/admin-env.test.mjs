import test from 'node:test';
import assert from 'node:assert/strict';
import handler from '../api/handler.js';
import {createBackend, hash, HttpError} from '../server/backend.js';
import {fixture} from './fixture.mjs';

const response=()=>({headers:{},statusCode:200,setHeader(k,v){this.headers[k.toLowerCase()]=v;},end(v){this.body=JSON.parse(v);}});
test('environment password gates login, signs cookies and invalidates them on rotation',async()=>{
 const keys=['ADMIN_PASSWORD','ADMIN_AUTH_SECRET','ADMIN_EMAIL'];
 const saved=Object.fromEntries(keys.map(k=>[k,process.env[k]]));const fetch=globalThis.fetch;
 Object.assign(process.env,{ADMIN_PASSWORD:'test-only-password',ADMIN_AUTH_SECRET:'test-only-private-proof',ADMIN_EMAIL:'admin@example.test'});
 let calls=[];
 globalThis.fetch=async(url,init)=>{calls.push(init);return new Response(JSON.stringify(String(url).includes('%2Flogin')?{accessToken:'jwt-test',email:'admin@example.test',expiresIn:3600}:{email:'admin@example.test'}));};
 const call=async(path,body,cookie)=>{const r=response();await handler({url:'/api/admin/'+path,method:body?'POST':'GET',headers:{host:'portal.test',origin:'https://portal.test','x-forwarded-proto':'https',cookie},body},r);return r;};
 try{
  assert.equal((await call('login',{email:'admin@example.test',password:'wrong'})).statusCode,401);assert.equal(calls.length,0);
  const login=await call('login',{email:'admin@example.test',password:'test-only-password'});
  assert.equal(login.statusCode,200);assert.equal(calls[0].headers['X-JTV-Admin-Proof'],'test-only-private-proof');
  assert.deepEqual(login.body,{email:'admin@example.test'});assert.match(login.headers['set-cookie'],/HttpOnly; SameSite=Strict/);
  const cookie=login.headers['set-cookie'].split(';')[0];assert.match(cookie,/jwt-test~/);
  assert.equal((await call('session',null,'jtv_admin=jwt-test')).statusCode,401);
  assert.equal((await call('session',null,cookie+'x')).statusCode,401);
  assert.equal((await call('session',null,cookie)).statusCode,200);assert.equal(calls.at(-1).headers.Authorization,'Bearer jwt-test');
  process.env.ADMIN_PASSWORD='rotated-test-password';assert.equal((await call('session',null,cookie)).statusCode,401);
 }finally{globalThis.fetch=fetch;for(const k of keys)if(saved[k]===undefined)delete process.env[k];else process.env[k]=saved[k];}
});

test('backend requires private proxy proof and synchronizes only the configured admin',async()=>{
 const f=await fixture();let updates=0;let current='old-password';
 f.auth.login=async(email,password)=>{if(password!==current)throw new HttpError(401,'Incorrect');return{access_token:'jwt-test',user:{id:'fixed-admin',email},expires_in:3600};};
 f.auth.user=async()=>({id:'fixed-admin',email:f.config.admin_email});
 f.auth.updateAdminPassword=async(id,password)=>{assert.equal(id,'fixed-admin');updates++;current=password;};
 const proof='test-private-proof-with-length';
 const handle=createBackend({...f,adminEnvProofHash:await hash(proof),adminAuthUserId:'fixed-admin'});
 const call=async(path,validProof,method='POST')=>handle(new Request('https://provider.test/admin/'+path,{method,headers:{'Content-Type':'application/json',Authorization:'Bearer jwt-test',...(validProof?{'X-JTV-Admin-Proof':proof}:{})},body:method==='POST'?JSON.stringify({email:f.config.admin_email,password:'new-password'}):undefined}));
 assert.equal((await call('login',false)).status,403);assert.equal(updates,0);
 assert.equal((await call('session',false,'GET')).status,403);
 assert.equal((await call('login',true)).status,200);assert.equal(updates,1);
 assert.equal((await call('session',true,'GET')).status,200);
 assert.equal((await call('setup',true)).status,410);
});
