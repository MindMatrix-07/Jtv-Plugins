import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { searchJio, fetchJioEpg, HttpError } from '../server/backend.js';
const PROJECT='https://msjjkkjvogpxcrhmpeoz.supabase.co';
const cookieName='jtv_admin';
function cookie(req,name=cookieName) { const all=req.headers.cookie||''; return all.split(';').map(x=>x.trim()).find(x=>x.startsWith(name+'='))?.slice(name.length+1)||''; }
export default async function handler(req,res) {
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('Content-Type','application/json');
  const u=new URL(req.url,'http://local');
  const rawPath=req.query?.path || u.searchParams.get('path') || u.pathname.replace(/^\/api\/?/,'');
  const path='/'+(Array.isArray(rawPath)?rawPath.join('/'):rawPath).replace(/^\//,'');
  const isAccount=path.startsWith('/account/');
  const native=isAccount && req.headers['x-jtv-client']==='android';
  const sessionCookie=isAccount?'jtv_user':cookieName;
  const secure=process.env.VERCEL==='1'||req.headers['x-forwarded-proto']==='https';
  const cookieValue=(token,maxAge)=>`${sessionCookie}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${secure?'; Secure':''}`;
  if((path.startsWith('/admin/') || (isAccount && !native)) && !['GET','HEAD'].includes(req.method)) {
    const origin=req.headers.origin;
    const host=req.headers['x-forwarded-host']||req.headers.host;
    if(!origin || !['http://'+host,'https://'+host].includes(origin)) { res.statusCode=403; return res.end(JSON.stringify({error:'Invalid request origin'})); }
  }
  if((path==='/admin/logout'||path==='/account/logout') && req.method==='POST') { res.setHeader('Set-Cookie',cookieValue('',0)); return res.end('{"ok":true}'); }
  const adminPassword=process.env.ADMIN_PASSWORD;
  const adminProof=process.env.ADMIN_AUTH_SECRET;
  if(path.startsWith('/admin/') && (process.env.VERCEL==='1'||adminPassword||adminProof) && (!adminPassword||!adminProof)) {
    res.statusCode=503;return res.end('{"error":"Administrator sign-in is not configured."}');
  }
  if(path==='/admin/login' && req.method==='POST' && adminPassword) {
    let credentials;
    try{credentials=typeof req.body==='string'?JSON.parse(req.body):req.body||{};}catch{res.statusCode=400;return res.end('{"error":"Invalid request"}');}
    if(!credentials||typeof credentials!=='object'||Array.isArray(credentials)){res.statusCode=400;return res.end('{"error":"Invalid request"}');}
    const candidate=credentials.password;
    const correctEmail=!process.env.ADMIN_EMAIL || String(credentials.email||'').trim().toLowerCase()===process.env.ADMIN_EMAIL.toLowerCase();
    const valid=typeof candidate==='string' && candidate.length<=1024 && timingSafeEqual(createHash('sha256').update(candidate).digest(),createHash('sha256').update(adminPassword).digest());
    if(!valid||!correctEmail){res.statusCode=401;return res.end('{"error":"Email or password is incorrect"}');}
  }
  const adminSigningKey=adminPassword&&adminProof?createHmac('sha256',adminProof).update(adminPassword).digest():null;
  const signAdmin=token=>token+'~'+createHmac('sha256',adminSigningKey).update(token).digest('base64url');
  function verifiedAdminCookie(){
    const value=cookie(req);
    if(!adminSigningKey)return value;
    const separator=value.lastIndexOf('~');if(separator<0)return '';
    const token=value.slice(0,separator),encoded=value.slice(separator+1);
    if(!/^[A-Za-z0-9_-]{43}$/.test(encoded))return '';
    const signature=Buffer.from(encoded,'base64url'),expected=createHmac('sha256',adminSigningKey).update(token).digest();
    return signature.length===expected.length&&timingSafeEqual(signature,expected)?token:'';
  }
  if(path.startsWith('/admin/') && adminSigningKey && !['/admin/login','/admin/setup'].includes(path) && !verifiedAdminCookie()){
    res.statusCode=401;return res.end('{"error":"Please sign in"}');
  }
  try {
    const upstream=new URL((process.env.SUPABASE_URL||PROJECT)+'/functions/v1/jtv-plugins');
    const jioHealth=path==='/admin/jio/health'&&req.method==='GET';
    upstream.searchParams.set('route',jioHealth?'/admin/session':path);
    for(const [key,value] of u.searchParams) if(key!=='path' && key!=='route') upstream.searchParams.append(key,value);
    const headers={'Content-Type':'application/json'};
    const relayJio=!!adminProof&&req.method==='GET'&&/^\/(?:admin|account)\/jio(?:\/epg)?$/.test(path);
    if((path.startsWith('/admin/')||relayJio) && adminProof)headers['X-JTV-Admin-Proof']=adminProof;
    if(relayJio)headers['X-JTV-Jio-Relay']='vercel';
    const token=path.startsWith('/admin/')?verifiedAdminCookie():isAccount&&!native?cookie(req,'jtv_user'):(req.headers.authorization||'').replace(/^Bearer /i,'');
    if(token) headers.Authorization='Bearer '+token;
    const payload=['GET','HEAD'].includes(req.method)?undefined:typeof req.body==='string'?req.body:JSON.stringify(req.body||{});
    if(payload && payload.length>65536){res.statusCode=413;return res.end('{"error":"Request too large"}');}
    const response=await fetch(upstream,{method:req.method,headers,body:payload,redirect:'error',signal:AbortSignal.timeout(path==='/account/jio/register'?55000:25000)});
    let data=await response.json();
    if(response.ok&&jioHealth){
      const root='https://jiotvapi.cdn.jio.com/apis/';
      const routes={catalogue:'v3.1/getMobileChannelList/get/?langId=6&os=android&devicetype=phone&usertype=JIO&version=422',dictionary:'v1.3/dictionary/dictionary?langId=6',epg:'v1.3/getepg/get?offset=0&channel_id=443&langId=6'};
      data={region:process.env.VERCEL_REGION||'local',checks:await Promise.all(Object.entries(routes).map(async([name,p])=>{try{const r=await fetch(root+p,{headers:{'User-Agent':'okhttp/4.12.0',appname:'RJIL_JioTV',os:'android',devicetype:'phone'},signal:AbortSignal.timeout(12000)});const d=await r.json().catch(()=>null);return{name,status:r.status,...(name==='catalogue'&&d?{matches:(d.result||[]).filter(c=>/surya/i.test(c.channel_name)).map(c=>({id:c.channel_id,name:c.channel_name}))}:{}),...(name==='epg'&&d?{programs:d.epg?.length||0}:{})};}catch{return{name,status:0};}}))};
    }
    if(response.ok&&relayJio){
      if(!data.jioSession?.ssoToken)throw new HttpError(502,'Jio session is unavailable. Connect Jio again.');
      data=path.endsWith('/epg')?{channelId:u.searchParams.get('channelId'),programs:await fetchJioEpg(u.searchParams.get('channelId'),data.jioSession)}:{channels:await searchJio(u.searchParams.get('q')||'',data.jioSession)};
    }
    if(response.ok && (path==='/admin/login'||path==='/admin/setup'||(!native&&(path==='/account/login'||path==='/account/jio/register')))) {
      res.setHeader('Set-Cookie',cookieValue(!isAccount&&adminSigningKey?signAdmin(data.accessToken):data.accessToken,Math.min(Number(data.expiresIn)||3600,3600)));
      data=isAccount?{profile:data.profile}:{email:data.email};
    }
    res.statusCode=response.status;
    res.end(JSON.stringify(data));
  } catch(error) {res.statusCode=error instanceof HttpError?error.status:503;res.end(JSON.stringify({error:error instanceof HttpError?error.message:'The service is temporarily unavailable. Please retry.'}));}
}
