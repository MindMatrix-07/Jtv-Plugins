import test from 'node:test';
import assert from 'node:assert/strict';
test('browser reads public Jio data without cookies or tokens and tolerates dictionary failure',async()=>{
 const original=globalThis.fetch,requests=[];
 globalThis.fetch=async(url,options)=>{requests.push({url,options});if(url.includes('dictionary'))return new Response('',{status:450});if(url.includes('getepg'))return Response.json({epg:[{showname:'Live programme',startEpoch:Date.now()-60000,endEpoch:Date.now()+60000}]});return Response.json({result:[{channel_id:123,channel_name:'Surya TV',channelLanguageId:7,stbChannelNumber:7109,logoUrl:'surya.png'}]});};
 try{const {searchJioPublic,fetchPublicEpg}=await import('../public/jio-data.js');const result=await searchJioPublic('surya');assert.equal(result.channels[0].jioChannelId,'123');assert.equal(result.channels[0].language,'Malayalam');const guide=await fetchPublicEpg('123');assert.equal(guide.programs[0].title,'Live programme');assert.ok(requests.every(r=>r.options.credentials==='omit'&&r.options.headers===undefined&&r.url.startsWith('https://jiotvapi.cdn.jio.com/')));}
 finally{globalThis.fetch=original;}
});
