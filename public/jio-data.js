// Jio exposes this public catalogue/guide with CORS. Cloud hosts receive HTTP 450;
// browsers fetch public metadata directly. Never send account cookies or Jio tokens.
const root='https://jiotvapi.cdn.jio.com/apis';
const languages={'1':'Hindi','2':'Marathi','3':'Punjabi','4':'Urdu','5':'Bengali','6':'English','7':'Malayalam','8':'Tamil','9':'Gujarati','10':'Odia','11':'Telugu','12':'Bhojpuri','13':'Kannada','14':'Assamese','15':'Nepali','16':'French'};
let cached,pending;
const guides=new Map();
async function read(path){
 const controller=new AbortController();const timer=setTimeout(()=>controller.abort(),12000);
 let response;try{response=await fetch(root+path,{credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});}catch(error){if(error.name==='AbortError')throw new Error('The channel service took too long to respond. Please retry.');throw new Error('The browser blocked the live channel request. Try reloading this page.');}finally{clearTimeout(timer);}
 if(!response.ok)throw new Error('The channel service returned HTTP '+response.status+'. Please check your connection and retry.');
 try{return await response.json();}catch{throw new Error('The channel service returned an invalid response. Please retry.');}
}
async function catalogue(){
 if(cached&&Date.now()-cached.time<1800000)return cached.channels;
 if(pending)return pending;
 pending=(async()=>{
  const [data,dict]=await Promise.all([read('/v3.1/getMobileChannelList/get/?langId=6&os=android&devicetype=phone&usertype=JIO&version=422'),read('/v1.3/dictionary/dictionary?langId=6').catch(()=>({}))]);
  if(!Array.isArray(data.result)||!data.result.length)throw new Error('No channels were returned. Please retry.');
  const channels=data.result.filter(c=>c.channel_id&&c.channel_name).map(c=>({name:c.channel_name,jioChannelId:String(c.channel_id),logoUrl:c.logoUrl?`https://jiotvimages.cdn.jio.com/dare_images/images/${c.logoUrl}`:'',category:dict.channelCategoryMapping?.[String(c.channelCategoryId)]||'Other',language:languages[String(c.channelLanguageId)]||'Other',channelNumber:Number(c.channel_id),tvNumber:Number(c.stbChannelNumber||0),aspectRatio:c.aspectRatio||''}));
  cached={time:Date.now(),channels};return channels;
 })();try{return await pending;}finally{pending=null;}
}
export async function searchJioPublic(query){
 query=query.trim().toLowerCase();if(query.length<2)return{channels:[]};
 return{channels:(await catalogue()).filter(c=>c.name.toLowerCase().includes(query)).sort((a,b)=>(a.name.toLowerCase()!==query)-(b.name.toLowerCase()!==query)).slice(0,12)};
}
export async function fetchPublicEpg(id){
 if(!/^[1-9]\d{0,9}$/.test(id))throw new Error('Choose a valid channel.');
 let entry=guides.get(id);
 if(!entry||Date.now()-entry.time>300000){
  const data=await read('/v1.3/getepg/get?offset=0&channel_id='+encodeURIComponent(id)+'&langId=6');
  if(!Array.isArray(data.epg))throw new Error('No programme guide is available for this channel.');
  const millis=value=>{const n=Number(value);return n<1e12?n*1000:n;};
  entry={time:Date.now(),programs:data.epg.map(p=>({title:String(p.showname||''),startMs:millis(p.startEpoch),stopMs:millis(p.endEpoch)})).filter(p=>p.title&&Number.isFinite(p.startMs)&&p.startMs>0&&p.stopMs>p.startMs).sort((a,b)=>a.startMs-b.startMs)};
  if(guides.size>=30)guides.delete(guides.keys().next().value);guides.set(id,entry);
 }
 return{programs:entry.programs.filter(p=>p.stopMs>Date.now()).slice(0,8)};
}
