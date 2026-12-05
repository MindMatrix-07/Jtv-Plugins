import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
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
    upstream.searchParams.set('route',path);
    for(const [key,value] of u.searchParams) if(key!=='path' && key!=='route') upstream.searchParams.append(key,value);
    const headers={'Content-Type':'application/json'};
    if(path.startsWith('/admin/') && adminProof)headers['X-JTV-Admin-Proof']=adminProof;
    const token=path.startsWith('/admin/')?verifiedAdminCookie():isAccount&&!native?cookie(req,'jtv_user'):(req.headers.authorization||'').replace(/^Bearer /i,'');
    if(token) headers.Authorization='Bearer '+token;
    const payload=['GET','HEAD'].includes(req.method)?undefined:typeof req.body==='string'?req.body:JSON.stringify(req.body||{});
    if(payload && payload.length>65536){res.statusCode=413;return res.end('{"error":"Request too large"}');}
    const response=await fetch(upstream,{method:req.method,headers,body:payload,redirect:'error',signal:AbortSignal.timeout(path==='/account/jio/register'?55000:25000)});
    let data=await response.json();
    if(response.ok && (path==='/admin/login'||path==='/admin/setup'||(!native&&(path==='/account/login'||path==='/account/jio/register')))) {
      res.setHeader('Set-Cookie',cookieValue(!isAccount&&adminSigningKey?signAdmin(data.accessToken):data.accessToken,Math.min(Number(data.expiresIn)||3600,3600)));
      data=isAccount?{profile:data.profile}:{email:data.email};
    }
    res.statusCode=response.status;
    res.end(JSON.stringify(data));
  } catch {res.statusCode=503;res.end('{"error":"The service is temporarily unavailable. Please retry."}');}
}
