import test from 'node:test';
import assert from 'node:assert/strict';
test('browser reads public Jio data without cookies or tokens and tolerates dictionary failure',async()=>{
 const original=globalThis.fetch,requests=[];
 globalThis.fetch=async(url,options)=>{requests.push({url,options});if(url.includes('dictionary'))return new Response('',{status:450});if(url.includes('getepg'))return Response.json({epg:[{showname:'Live programme',startEpoch:Date.now()-60000,endEpoch:Date.now()+60000}]});return Response.json({result:[{channel_id:123,channel_name:'Surya TV',channelLanguageId:7,stbChannelNumber:7109,logoUrl:'surya.png'}]});};
 try{const {searchJioPublic,fetchPublicEpg}=await import('../public/jio-data.js');const result=await searchJioPublic('surya');assert.equal(result.channels[0].jioChannelId,'123');assert.equal(result.channels[0].language,'Malayalam');const guide=await fetchPublicEpg('123');assert.equal(guide.programs[0].title,'Live programme');assert.ok(requests.every(r=>r.options.credentials==='omit'&&r.options.headers===undefined&&r.url.startsWith('https://jiotvapi.cdn.jio.com/')));}
 finally{globalThis.fetch=original;}
});
test('live Jio requests work when AbortSignal.timeout is unavailable',async()=>{
 const originalFetch=globalThis.fetch,originalTimeout=AbortSignal.timeout;
 AbortSignal.timeout=undefined;
 globalThis.fetch=async(url,options)=>{assert.ok(options.signal instanceof AbortSignal);return Response.json({epg:[{showname:'Live guide on older browser',startEpoch:Date.now()-1000,endEpoch:Date.now()+60000}]});};
 try{const {fetchPublicEpg}=await import('../public/jio-data.js');const result=await fetchPublicEpg('900');assert.equal(result.programs[0].title,'Live guide on older browser');}
 finally{globalThis.fetch=originalFetch;AbortSignal.timeout=originalTimeout;}
});
