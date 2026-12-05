import { hash, HttpError } from '../server/backend.js';
export async function fixture() {
 const plugin={id:'11111111-1111-4111-8111-111111111111',name:'JTV Channels',slug:'jtv-channels',enabled:true,created_at:new Date().toISOString()};
 const alice={id:'22222222-2222-4222-8222-222222222222',name:'Living room TV',email:'alice@example.test',enabled:true,created_at:new Date().toISOString()};
 const bob={id:'33333333-3333-4333-8333-333333333333',name:'Bedroom TV',email:'bob@example.test',enabled:true,created_at:new Date().toISOString()};
 const tokens={alice:'jtv_'+ 'a'.repeat(43),bob:'jtv_'+'b'.repeat(43)};
 const base={plugin_id:plugin.id,logo_url:'',category:'Entertainment',language:'Malayalam',channel_number:443,tv_number:7109,jio_channel_id:'443',aspect_ratio:'16x9',enabled:true,stream_format:'hls',stream_headers:{},created_at:new Date().toISOString(),updated_at:new Date().toISOString()};
 const shared={...base,id:'44444444-4444-4444-8444-444444444444',name:'Asianet HD',audience:'all',stream_url:'https://media.example/secret-shared.m3u8'};
 const privateChannel={...base,id:'55555555-5555-4555-8555-555555555555',name:'Asianet Movies HD',channel_number:459,tv_number:7201,jio_channel_id:'459',category:'Movies',audience:'users',stream_url:'https://media.example/secret-private.m3u8',stream_headers:{Authorization:'upstream-secret'}};
 const tables={jtv_plugins:[plugin],jtv_users:[alice,bob],jtv_channels:[shared,privateChannel],jtv_assignments:[{channel_id:privateChannel.id,user_id:alice.id}],jtv_keys:[{id:'66666666-6666-4666-8666-666666666666',user_id:alice.id,plugin_id:plugin.id,key_hash:await hash(tokens.alice),key_prefix:tokens.alice.slice(0,12),enabled:true},{id:'77777777-7777-4777-8777-777777777777',user_id:bob.id,plugin_id:plugin.id,key_hash:await hash(tokens.bob),key_prefix:tokens.bob.slice(0,12),enabled:true}]};
 const config={admin_email:'admin@example.test',bootstrap_hash:await hash('setup-test-token'),admin_initialized:true};
 const store={tables,settings:async()=>config,initialize:async()=>{config.admin_initialized=true;},list:async(table,select='*')=>tables[table].map(row=>select==='*'?{...row}:Object.fromEntries(select.split(',').map(k=>[k,row[k]]))),
 one:async(table,id)=>tables[table].find(x=>x.id===id),channel:async id=>tables.jtv_channels.find(c=>c.id===id),
 identify:async h=>{const k=tables.jtv_keys.find(k=>k.key_hash===h);return k?{...k,user:tables.jtv_users.find(u=>u.id===k.user_id),plugin:tables.jtv_plugins.find(p=>p.id===k.plugin_id)}:null;},
 channels:async id=>tables.jtv_channels.filter(c=>c.plugin_id===id),assignments:async id=>tables.jtv_assignments.filter(a=>a.user_id===id),assigned:async(cid,uid)=>tables.jtv_assignments.some(a=>a.channel_id===cid&&a.user_id===uid),
 insert:async(table,value)=>{const row={id:crypto.randomUUID(),created_at:new Date().toISOString(),...value};tables[table].push(row);return row;},
 patch:async(table,id,value)=>{const row=tables[table].find(x=>x.id===id);if(!row)throw new HttpError(404,'Not found');Object.assign(row,value);return row;},
 remove:async(table,id)=>{tables[table]=tables[table].filter(x=>x.id!==id);},
 saveChannel:async(c,ids)=>{const row={...c,id:c.id||crypto.randomUUID()};tables.jtv_channels=tables.jtv_channels.filter(x=>x.id!==row.id).concat(row);tables.jtv_assignments=tables.jtv_assignments.filter(a=>a.channel_id!==row.id).concat(ids.map(id=>({channel_id:row.id,user_id:id})));return row.id;}};
 const auth={user:async token=>{if(token!=='admin-test-jwt')throw new HttpError(401,'Please sign in');return{email:config.admin_email};},login:async(email,password)=>{if(email!==config.admin_email||password!=='local-preview')throw new HttpError(401,'Email or password is incorrect');return{access_token:'admin-test-jwt',user:{email},expires_in:3600};},createAdmin:async()=>{}};
 return {store,auth,tokens,plugin,alice,bob,shared,privateChannel,config};
}
