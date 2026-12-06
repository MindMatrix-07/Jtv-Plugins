export class HttpError extends Error { constructor(status, message) { super(message); this.status = status; } }
const assert = (condition, message = 'Invalid request', status = 400) => { if (!condition) throw new HttpError(status, message); };
export async function hash(value) {
  return [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)))].map(b => b.toString(16).padStart(2, '0')).join('');
}
const text = (v, max = 200) => typeof v === 'string' && v.trim().length <= max ? v.trim() : '';
const httpUrl = v => { try { const u = new URL(v); return ['http:', 'https:'].includes(u.protocol) && !u.username && !u.password; } catch { return false; } };
const number = v => { const n = Number(v || 0); assert(Number.isInteger(n) && n >= 0 && n <= 2147483647, 'Invalid channel number'); return n; };
const bearer = req => (req.headers.get('authorization') || '').replace(/^Bearer /i, '');
const json = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
async function body(req) { const s = await req.text(); assert(s.length <= 65536, 'Request too large', 413); try { return JSON.parse(s || '{}'); } catch { throw new HttpError(400, 'Invalid JSON'); } }
export function metadata(c) {
  return { id:c.id, name:c.name, logoUrl:c.logo_url || '', category:c.category || 'Custom channels', language:c.language || 'English',
    channelNumber:c.channel_number || 0, tvNumber:c.tv_number || 0, jioChannelId:c.jio_channel_id || '', aspectRatio:c.aspect_ratio || '' };
}
const publicColumns = 'id,plugin_id,name,logo_url,category,language,channel_number,tv_number,jio_channel_id,aspect_ratio,audience,enabled,stream_format,owner_user_id,created_at,updated_at';

export function createBackend({ store, auth, jio = searchJio, jioIdentity = jioNumberVerification, epg = fetchJioEpg, jioCipher = null,
  adminEnvProofHash = '', adminAuthUserId = '' }) {
  async function adminProof(req) {
    if(!adminEnvProofHash)return;
    const proof=req.headers.get('x-jtv-admin-proof') || '';
    assert(proof.length>20 && await hash(proof)===adminEnvProofHash,'Use the administrator portal to sign in.',403);
  }
  async function admin(req) {
    await adminProof(req);
    const token = bearer(req); assert(token, 'Please sign in', 401);
    const user = await auth.user(token);
    const settings = await store.settings();
    assert(user?.email?.toLowerCase() === settings.admin_email.toLowerCase(), 'Admin access required', 403);
    if(adminAuthUserId)assert(user.id===adminAuthUserId,'Admin access required',403);
    return user;
  }
  async function identify(req, slug) {
    const token = bearer(req);
    assert(/^jtv_[A-Za-z0-9_-]{30,}$/.test(token), 'Invalid access key', 401);
    const record = await store.identify(await hash(token));
    assert(record?.enabled && record.user?.enabled && record.plugin?.enabled, 'Access key is not active', 401);
    assert(record.plugin.slug === slug, 'This key belongs to a different plugin', 403);
    return record;
  }
  async function member(req) {
    const token=bearer(req); assert(token,'Please sign in',401);
    const identity=await auth.user(token);
    const profile=await store.memberByAuth(identity.id);
    assert(profile?.enabled,'Account access is disabled',403);
    if(profile.password_changed_at){
      let issued=0;try{issued=JSON.parse(atob(token.split('.')[1].replaceAll('-','+').replaceAll('_','/'))).iat;}catch{}
      assert(Number.isFinite(issued)&&issued*1000>=Date.parse(profile.password_changed_at),'Your password changed. Please sign in again.',401);
    }
    return profile;
  }
  async function connectedJio(identityId) {
    const row=await store.jioConnection(identityId);
    assert(row?.encrypted_session && jioCipher,'Connect Jio for channel details and EPG.',428);
    const session=await jioCipher.open(row.encrypted_session,identityId);
    assert(session.expiresAt>Date.now(),'Your Jio session expired. Connect Jio again.',428);
    return session;
  }
  async function rememberJio(identityId,phone,session) {
    assert(jioCipher && session?.ssoToken,'Jio did not return a usable session. Please reconnect.',502);
    await store.saveJioConnection(identityId,{encrypted_session:await jioCipher.seal({...session,expiresAt:jioSessionExpiry(session)},identityId),phone_masked:'+91 ••••••'+phone.slice(-4),challenge_id:null,updated_at:new Date().toISOString()});
  }
  async function jioRoute(req,u,identityId) {
    const path=u.searchParams.get('route')||u.pathname;
    if(path.endsWith('/jio/connection') && req.method==='GET') {
      const row=await store.jioConnection(identityId);
      let connected=false;
      if(row?.encrypted_session && jioCipher){try{connected=(await jioCipher.open(row.encrypted_session,identityId)).expiresAt>Date.now();}catch{}}
      return json({connected,phone:row?.phone_masked||'',expired:!!row?.encrypted_session&&!connected});
    }
    if(path.endsWith('/jio/connection') && req.method==='DELETE'){await store.deleteJioConnection(identityId);return json({ok:true});}
    if(path.endsWith('/jio/connect/send') && req.method==='POST'){
      const d=await body(req),phone=normalizeJioPhone(d.phone);
      const challengeId=await store.beginEnrollment(phone);
      assert(challengeId,'Please wait before requesting another code. Try again in a minute.',429);
      await jioIdentity.send(phone);
      await store.saveJioConnection(identityId,{challenge_id:challengeId});
      return json({challengeId,message:'Enter your Jio code to connect channel details and EPG.'});
    }
    if(path.endsWith('/jio/connect/verify') && req.method==='POST'){
      const d=await body(req),row=await store.jioConnection(identityId);
      assert(typeof d.challengeId==='string' && row?.challenge_id===d.challengeId,'Request a Jio code from this account first.',403);
      assert(/^\d{6}$/.test(d.otp||''),'Enter the six-digit Jio code');
      const phone=await store.attemptEnrollment(d.challengeId);assert(phone,'Code expired or too many attempts. Request a new code.',422);
      let session;try{session=await jioIdentity.verify(phone,d.otp);}catch(e){if(e.status===401)throw new HttpError(422,'Jio did not accept this code. Request a new code if it expired.');throw e;}
      assert(await store.consumeEnrollment(d.challengeId),'This code has already been used.',409);
      await rememberJio(identityId,phone,session);
      return json({connected:true,phone:'+91 ••••••'+phone.slice(-4)});
    }
    if(path.endsWith('/jio/source') && req.method==='GET'){
      await connectedJio(identityId);return json({ready:true,source:'jio-public-cdn'});
    }
    if(path.endsWith('/jio/epg') && req.method==='GET'){
      const id=u.searchParams.get('channelId')||'';assert(/^[1-9]\d{0,9}$/.test(id),'Choose a valid Jio channel');
      const session=await connectedJio(identityId);
      return json({channelId:id,programs:await epg(id,session)});
    }
    if(path.endsWith('/jio') && req.method==='GET'){
      const session=await connectedJio(identityId);
      return json({channels:await jio(u.searchParams.get('q')||'',session)});
    }
    throw new HttpError(404,'Not found');
  }
  async function saveChannel(d, member=null) {
    const old = d.id ? await store.channel(d.id) : null;
    assert(!d.id || old, 'Channel not found', 404);
    if(member) {
      assert(!old || old.owner_user_id === member.id, 'Channel access denied',403);
      const main = await store.mainPlugin();
      d={...d,pluginId:main.id,audience:'users',userIds:[member.id]};
    }
          assert(text(d.name), 'Enter a channel name');
          const plugin = await store.one('jtv_plugins',d.pluginId); assert(plugin, 'Choose a plugin');
          const streamUrl = text(d.streamUrl,8192) || old?.stream_url;
          assert(httpUrl(streamUrl), 'Enter a valid HTTP(S) stream URL');
          const logo = text(d.logoUrl,8192); assert(!logo || httpUrl(logo), 'Enter a valid logo URL');
          assert(['all','users'].includes(d.audience), 'Choose an audience');
          const userIds = [...new Set(Array.isArray(d.userIds) ? d.userIds.filter(x => typeof x === 'string') : [])];
          assert(d.audience !== 'users' || userIds.length > 0, 'Select at least one user');
          const headers = d.streamHeaders === undefined ? (old?.stream_headers || {}) : d.streamHeaders;
          assert(headers && typeof headers === 'object' && !Array.isArray(headers), 'Headers must be a JSON object');
          for (const [k,v] of Object.entries(headers)) assert(/^[A-Za-z0-9_-]+$/.test(k) && typeof v === 'string' && !/[\r\n]/.test(v) && !['host','connection','content-length'].includes(k.toLowerCase()), 'Invalid stream header');
          const format = d.streamFormat || old?.stream_format || 'hls'; assert(['hls','dash'].includes(format), 'Choose HLS or DASH');
          const jioId = text(String(d.jioChannelId || '')); assert(!jioId || /^[1-9]\d*$/.test(jioId), 'Invalid Jio EPG ID');
          const c = {id:old?.id || '',plugin_id:plugin.id,name:text(d.name),logo_url:logo,category:text(d.category) || 'Custom channels',
            language:text(d.language) || 'English',channel_number:number(d.channelNumber),tv_number:number(d.tvNumber),
            jio_channel_id:jioId,aspect_ratio:text(d.aspectRatio,30),audience:d.audience,enabled:d.enabled !== false,
            stream_url:streamUrl,stream_format:format,stream_headers:headers,owner_user_id:member?.id || old?.owner_user_id || null};
          const id = await store.saveChannel(c,d.audience==='users'?userIds:[]);
    return {id};
  }
  async function accountResult(profile,password,forApp) {
    assert(profile?.enabled,'Account access is disabled',403);
    let session;
    try{session=await auth.phoneLogin(profile.jio_phone,password);}catch(e){if(e.status===401)throw new HttpError(401,'ID or password is incorrect');throw e;}
    assert(session.user?.id===profile.auth_user_id,'ID or password is incorrect',401);
    const result={accessToken:session.access_token,expiresIn:session.expires_in||3600,
      profile:{id:profile.id,publicId:profile.public_id,phone:profile.jio_phone,name:profile.name}};
    if(forApp){
      const plugin=await store.mainPlugin();assert(plugin?.enabled,'Main plugin is unavailable',503);
      const token='jtv_'+btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
      await store.insert('jtv_keys',{plugin_id:plugin.id,user_id:profile.id,key_hash:await hash(token),key_prefix:token.slice(0,12),enabled:true});
      result.pluginAccessKey=token;result.pluginSlug=plugin.slug;
    }
    return result;
  }
  return async req => {
    try {
      const u = new URL(req.url), path = u.searchParams.get('route') || u.pathname;
      if (path === '/status' && req.method === 'GET') {
        const s = await store.settings();
        return json({ ready:true, initialized:s.admin_initialized });
      }
      if (path === '/admin/login' && req.method === 'POST') {
        const data = await body(req), settings = await store.settings();
        assert(text(data.email).toLowerCase() === settings.admin_email.toLowerCase(), 'Email or password is incorrect', 401);
        await adminProof(req);
        let session;
        try{session=await auth.login(data.email,data.password);}
        catch(error){
          // Only the trusted Vercel proxy can synchronize the Auth verifier to its environment password.
          if(!adminEnvProofHash || !adminAuthUserId || error.status!==401)throw error;
          await auth.updateAdminPassword(adminAuthUserId,data.password);
          session=await auth.login(data.email,data.password);
        }
        if(adminAuthUserId)assert(session?.user?.id===adminAuthUserId,'Admin access required',403);
        assert(session?.user?.email?.toLowerCase() === settings.admin_email.toLowerCase(), 'Email or password is incorrect', 401);
        if (!settings.admin_initialized) await store.initialize();
        return json({ accessToken:session.access_token, email:session.user.email, expiresIn:session.expires_in || 3600 });
      }
      if (path === '/admin/setup' && req.method === 'POST') {
        assert(!adminEnvProofHash,'The administrator password is managed in server environment settings.',410);
        const data = await body(req), settings = await store.settings();
        assert(!settings.admin_initialized, 'Admin setup is already complete', 409);
        assert(typeof data.setupToken === 'string' && (await hash(data.setupToken)) === settings.bootstrap_hash, 'Invalid setup link', 403);
        assert(typeof data.password === 'string' && data.password.length >= 12, 'Use at least 12 characters for your password');
        await auth.createAdmin(settings.admin_email, data.password);
        const session = await auth.login(settings.admin_email, data.password);
        await store.initialize();
        return json({ accessToken:session.access_token, email:settings.admin_email, expiresIn:session.expires_in || 3600 });
      }
      if(path==='/account/jio/send' && req.method==='POST') {
        const d=await body(req), phone=normalizeJioPhone(d.phone);
        const challengeId=await store.beginEnrollment(phone);
        assert(challengeId,'Please wait before requesting another code. Try again in a minute.',429);
        await jioIdentity.send(phone);
        return json({challengeId,message:'Enter the code sent to your Jio number.'});
      }
      if(path==='/account/jio/register' && req.method==='POST') {
        const d=await body(req);
        assert(typeof d.password==='string' && d.password.length>=8,'Use at least 8 characters for your password');
        assert(typeof d.challengeId==='string' && /^[0-9a-f-]{36}$/i.test(d.challengeId),'Invalid verification request');
        assert(/^\d{6}$/.test(d.otp||''),'Enter the six-digit Jio code');
        const phone=await store.attemptEnrollment(d.challengeId);
        assert(phone,'Code expired or too many attempts. Request a new code.',401);
        const jioSession=await jioIdentity.verify(phone,d.otp);
        assert(await store.consumeEnrollment(d.challengeId),'This verification has already been used.',409);
        let profile=await store.memberByPhone(phone);
        if(!profile){
          const identity=await auth.createPhoneUser(phone,d.password);
          assert(typeof identity?.id==='string','Could not create the account. Please retry.',503);
          const publicId='JTV-'+[...crypto.getRandomValues(new Uint8Array(6))].map(b=>b.toString(16).padStart(2,'0')).join('').toUpperCase();
          try{ profile=await store.insert('jtv_users',{name:'Jio user '+phone.slice(-4),jio_phone:phone,public_id:publicId,auth_user_id:identity.id,enabled:true}); }
          catch(e){profile=await store.memberByPhone(phone);if(!profile)throw e;}
        }
        try{const result=await accountResult(profile,d.password,d.forApp===true);
          if(jioCipher && jioSession?.ssoToken)await rememberJio(profile.auth_user_id,phone,jioSession);
          return json(result);}
        catch(e){if(e.status===401)return json({error:'This number already has an account. Sign in with its existing password.',publicId:profile.public_id},409);throw e;}
      }
      if(path==='/account/recovery/send' && req.method==='POST') {
        const d=await body(req);let phone;
        try{phone=normalizeJioPhone(d.phone);}catch{throw new HttpError(400,'Enter a valid registered mobile number.');}
        assert(['id','password'].includes(d.kind),'Choose ID or password recovery.');
        const challengeId=await store.beginEnrollment(phone);
        assert(challengeId,'Please wait before requesting another code. Try again in a minute.',429);
        await store.beginRecovery(challengeId,d.kind);
        try{await jioIdentity.send(phone);}catch{throw new HttpError(502,'The verification service could not send the code. Please retry later.');}
        return json({challengeId,message:'Enter the six-digit code sent to your registered number.'});
      }
      if(path==='/account/recovery/verify' && req.method==='POST') {
        const d=await body(req);
        assert(['id','password'].includes(d.kind)&&typeof d.challengeId==='string'&&/^[a-f0-9-]{36}$/i.test(d.challengeId),'Invalid recovery request.');
        assert(/^\d{6}$/.test(d.otp||''),'Enter the six-digit code.');
        assert(await store.recoveryChallenge(d.challengeId,d.kind),'This recovery request expired. Request a new code.',422);
        const phone=await store.attemptEnrollment(d.challengeId);assert(phone,'Code expired or too many attempts. Request a new code.',422);
        try{await jioIdentity.verify(phone,d.otp);}catch(e){if(e.status===401)throw new HttpError(422,'The code was not accepted. Please try again.');throw e;}
        assert(await store.consumeEnrollment(d.challengeId),'This code has already been used. Request a new code.',409);
        const profile=await store.memberByPhone(phone);
        assert(profile?.auth_user_id&&profile.public_id,'No channel account is linked to this number. Create an account in the app first.',404);
        assert(profile.enabled&&profile.auth_user_id!==adminAuthUserId,'This account cannot be recovered here.',403);
        const ticket=d.kind==='password'?'rcv_'+btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32)))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,''):null;
        await store.completeRecovery(d.challengeId,{auth_user_id:profile.auth_user_id,verified:true,used:!ticket,ticket_hash:ticket?await hash(ticket):null,expires_at:new Date(Date.now()+300000).toISOString()});
        return json({publicId:profile.public_id,...(ticket?{resetTicket:ticket}:{} )});
      }
      if(path==='/account/recovery/reset' && req.method==='POST') {
        const d=await body(req);
        assert(typeof d.password==='string'&&d.password.length>=8&&d.password.length<=128,'Use a password with 8 to 128 characters.');
        assert(d.confirmPassword===d.password,'The passwords do not match.');
        assert(/^rcv_[A-Za-z0-9_-]{43}$/.test(d.resetTicket||''),'Verify your number before setting a new password.',422);
        const id=await store.claimRecoveryTicket(await hash(d.resetTicket));
        assert(id,'This reset request expired or was already used. Verify your number again.',422);
        const profile=await store.memberByAuth(id);assert(profile?.enabled&&id!==adminAuthUserId,'This account cannot be recovered here.',403);
        await store.patch('jtv_users',profile.id,{password_changed_at:new Date(Math.floor(Date.now()/1000)*1000).toISOString()});
        await auth.resetMemberPassword(id,d.password);
        return json({ok:true,publicId:profile.public_id});
      }
      if(path==='/account/login' && req.method==='POST') {
        const d=await body(req), publicId=text(d.id,30).toUpperCase();
        assert(/^JTV-[A-F0-9]{12}$/.test(publicId) && typeof d.password==='string','ID or password is incorrect',401);
        const profile=await store.memberByPublicId(publicId);
        assert(profile,'ID or password is incorrect',401);
        return json(await accountResult(profile,d.password,d.forApp===true));
      }
      if(path.startsWith('/account/')){
        const current=await member(req);
        if(path==='/account/session' && req.method==='GET')return json({profile:{id:current.id,publicId:current.public_id,phone:current.jio_phone,name:current.name}});
        if(path==='/account/state' && req.method==='GET'){
          const [plugin,channels]=await Promise.all([store.mainPlugin(),store.ownedChannels(current.id)]);
          return json({role:'user',profile:{publicId:current.public_id,phone:current.jio_phone,name:current.name},plugins:plugin?[plugin]:[],users:[],keys:[],
            channels:channels.map(c=>({...metadata(c),pluginId:c.plugin_id,audience:'users',enabled:c.enabled,streamFormat:c.stream_format,userIds:[current.id]}))});
        }
        if(path==='/account/jio'||path.startsWith('/account/jio/'))return await jioRoute(req,u,current.auth_user_id);
        if(path==='/account/channels' && req.method==='POST')return json(await saveChannel(await body(req),current));
        const preview=path.match(/^\/account\/channels\/([a-f0-9-]+)\/preview$/i);
        if(preview && req.method==='POST'){
          const c=await store.channel(preview[1]);assert(c?.owner_user_id===current.id,'Channel access denied',403);
          return json({name:c.name,url:c.stream_url,format:c.stream_format,headers:c.stream_headers||{}});
        }
        const own=path.match(/^\/account\/channels\/([a-f0-9-]+)$/i);
        if(own && req.method==='DELETE'){
          const c=await store.channel(own[1]);assert(c?.owner_user_id===current.id,'Channel access denied',403);
          await store.remove('jtv_channels',c.id);return json({ok:true});
        }
        throw new HttpError(404,'Not found');
      }
      const match = path.match(/^\/plugin\/([a-z0-9-]+)\/(manifest|channels|play)$/);
      if (match) {
        const [,slug,action] = match;
        const key = await identify(req, slug);
        if (action === 'manifest' && req.method === 'GET') return json({ schemaVersion:1, name:key.plugin.name,
          catalogUrl:`/api/plugin/${slug}/channels`, playbackUrl:`/api/plugin/${slug}/play` });
        if (action === 'channels' && req.method === 'GET') {
          const [channels, assignments] = await Promise.all([store.channels(key.plugin_id, publicColumns), store.assignments(key.user_id)]);
          const assigned = new Set(assignments.map(a => a.channel_id));
          return json({ channels:channels.filter(c => c.enabled && (c.audience === 'all' || assigned.has(c.id))).map(metadata) });
        }
        if (action === 'play' && req.method === 'POST') {
          const data = await body(req);
          assert(text(data.channelId,200), 'Missing channel ID');
          const c = await store.channel(data.channelId);
          assert(c && c.plugin_id === key.plugin_id && c.enabled, 'Channel access denied', 403);
          if (c.audience !== 'all') assert(await store.assigned(c.id, key.user_id), 'Channel access denied', 403);
          return json({ url:c.stream_url, format:c.stream_format, headers:c.stream_headers || {} });
        }
        throw new HttpError(405, 'Method not allowed');
      }
      if (path.startsWith('/admin/')) {
        const current = await admin(req);
        if (path === '/admin/session' && req.method === 'GET') return json({ email:current.email });
        if (path === '/admin/state' && req.method === 'GET') {
          const [plugins,users,channels,keys,assignments] = await Promise.all([
            store.list('jtv_plugins'), store.list('jtv_users'), store.list('jtv_channels',publicColumns),
            store.list('jtv_keys','id,user_id,plugin_id,key_prefix,enabled,created_at'), store.list('jtv_assignments')]);
          return json({role:'admin',plugins,users,channels:channels.map(c=>({...metadata(c),pluginId:c.plugin_id,audience:c.audience,enabled:c.enabled,streamFormat:c.stream_format,ownerUserId:c.owner_user_id,
            userIds:assignments.filter(a=>a.channel_id===c.id).map(a=>a.user_id)})),keys});
        }
        if(path==='/admin/jio'||path.startsWith('/admin/jio/'))return await jioRoute(req,u,current.id);
        if (path === '/admin/plugins' && req.method === 'POST') {
          const d = await body(req), name = text(d.name,120), slug = text(d.slug,60).toLowerCase();
          assert(name && /^[a-z0-9][a-z0-9-]{1,59}$/.test(slug), 'Enter a name and a lowercase slug with 2–60 letters, numbers or hyphens');
          const value = {name,slug,enabled:d.enabled !== false};
          const row = d.id ? await store.patch('jtv_plugins',d.id,value) : await store.insert('jtv_plugins',value);
          return json(row);
        }
        if (path === '/admin/users' && req.method === 'POST') {
          const d = await body(req), name = text(d.name), email = text(d.email,254);
          assert(name, 'Enter a user name');
          assert(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email');
          const value = {name,email:email || null,enabled:d.enabled !== false};
          return json(d.id ? await store.patch('jtv_users',d.id,value) : await store.insert('jtv_users',value));
        }
        if (path === '/admin/keys' && req.method === 'POST') {
          const d = await body(req);
          const [plugin,user] = await Promise.all([store.one('jtv_plugins',d.pluginId),store.one('jtv_users',d.userId)]);
          assert(plugin?.enabled && user?.enabled, 'Choose an active plugin and user');
          const bytes = crypto.getRandomValues(new Uint8Array(32));
          const token = 'jtv_' + btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
          const row = await store.insert('jtv_keys',{plugin_id:plugin.id,user_id:user.id,key_hash:await hash(token),key_prefix:token.slice(0,12),enabled:true});
          return json({id:row.id,key:token,pluginId:plugin.id,userId:user.id});
        }
        const keyAction = path.match(/^\/admin\/keys\/([a-f0-9-]+)$/i);
        if (keyAction && req.method === 'PATCH') {
          const d = await body(req);
          const saved = await store.patch('jtv_keys',keyAction[1],{enabled:d.enabled===true});
          return json({id:saved.id,enabled:saved.enabled});
        }
        if (path === '/admin/channels' && req.method === 'POST') {
          return json(await saveChannel(await body(req)));
        }
        const review=path.match(/^\/admin\/channels\/([a-f0-9-]+)\/review$/i);
        const preview=path.match(/^\/admin\/channels\/([a-f0-9-]+)\/preview$/i);
        if(preview && req.method==='POST'){
          const c=await store.channel(preview[1]);assert(c,'Channel not found',404);
          return json({name:c.name,url:c.stream_url,format:c.stream_format,headers:c.stream_headers||{}});
        }
        if(review && req.method==='GET'){
          const c=await store.channel(review[1]);assert(c,'Channel not found',404);
          return json({id:c.id,name:c.name,streamUrl:c.stream_url,headers:c.stream_headers||{},ownerUserId:c.owner_user_id||null});
        }
        const channelAction = path.match(/^\/admin\/channels\/([a-f0-9-]+)$/i);
        if (channelAction && req.method === 'DELETE') { await store.remove('jtv_channels',channelAction[1]); return json({ok:true}); }
        throw new HttpError(404,'Not found');
      }
      throw new HttpError(404,'Not found');
    } catch (error) {
      return json({error:error instanceof HttpError ? error.message : 'The request could not be completed.'}, error instanceof HttpError ? error.status : 500);
    }
  };
}

export class SupabaseStore {
  constructor(url,key) { this.url=url.replace(/\/$/,''); this.key=key; }
  async request(path,{method='GET',body:payload,prefer='return=representation'}={}) {
    const response = await fetch(`${this.url}/rest/v1/${path}`,{method,headers:{apikey:this.key,Authorization:`Bearer ${this.key}`,
      'Content-Type':'application/json',Prefer:prefer},body:payload===undefined?undefined:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
    const value = await response.json().catch(()=>null);
    if(!response.ok) throw new HttpError(response.status===409?409:503,response.status===409?'A record with these details already exists.':'Database request failed.');
    return value;
  }
  query(table,params={}) { return this.request(`${table}?${new URLSearchParams(params)}`); }
  beginRecovery(id,kind){return this.request('jtv_account_recovery',{method:'POST',body:{challenge_id:id,kind}});}
  async recoveryChallenge(id,kind){return (await this.query('jtv_account_recovery',{select:'challenge_id',challenge_id:`eq.${id}`,kind:`eq.${kind}`,verified:'eq.false',expires_at:`gt.${new Date().toISOString()}`,limit:'1'}))[0];}
  completeRecovery(id,value){return this.request(`jtv_account_recovery?challenge_id=eq.${encodeURIComponent(id)}`,{method:'PATCH',body:value});}
  claimRecoveryTicket(value){return this.request('rpc/jtv_claim_password_recovery',{method:'POST',body:{p_hash:value}});}
  async jioConnection(id){return (await this.query('jtv_jio_connections',{select:'*',auth_user_id:`eq.${id}`,limit:'1'}))[0];}
  saveJioConnection(id,value){return this.request('jtv_jio_connections?on_conflict=auth_user_id',{method:'POST',body:{auth_user_id:id,...value},prefer:'resolution=merge-duplicates,return=representation'});}
  deleteJioConnection(id){return this.request(`jtv_jio_connections?auth_user_id=eq.${encodeURIComponent(id)}`,{method:'DELETE'});}
  async memberByAuth(id){return (await this.query('jtv_users',{select:'*',auth_user_id:`eq.${id}`,limit:'1'}))[0];}
  async memberByPhone(phone){return (await this.query('jtv_users',{select:'*',jio_phone:`eq.${phone}`,limit:'1'}))[0];}
  async memberByPublicId(id){return (await this.query('jtv_users',{select:'*',public_id:`eq.${id}`,limit:'1'}))[0];}
  async mainPlugin(){return (await this.query('jtv_plugins',{select:'*',slug:'eq.jtv-channels',limit:'1'}))[0];}
  ownedChannels(id){return this.all('jtv_channels',{select:publicColumns,owner_user_id:`eq.${id}`,order:'created_at.desc'});}
  beginEnrollment(phone){return this.request('rpc/jtv_begin_enrollment',{method:'POST',body:{p_phone:phone}});}
  attemptEnrollment(id){return this.request('rpc/jtv_attempt_enrollment',{method:'POST',body:{p_id:id}});}
  consumeEnrollment(id){return this.request('rpc/jtv_consume_enrollment',{method:'POST',body:{p_id:id}});}
  async settings() { const rows=await this.query('jtv_settings',{select:'admin_email,bootstrap_hash,admin_initialized',singleton:'eq.true'}); assert(rows[0],'Portal setup is unavailable',503); return rows[0]; }
  async initialize() { return this.request('jtv_settings?singleton=eq.true',{method:'PATCH',body:{admin_initialized:true}}); }
  async all(table,params={}) {
    const rows=[];
    for(let offset=0;offset<50000;offset+=1000){
      const batch=await this.query(table,{...params,limit:'1000',offset:String(offset)});
      rows.push(...batch);if(batch.length<1000)return rows;
    }
    throw new HttpError(413,'This workspace is too large to load in one request.');
  }
  list(table,select='*') { return this.all(table,{select,order:table==='jtv_assignments'?'channel_id':'created_at.desc'}); }
  async one(table,id) { return (await this.query(table,{select:'*',id:`eq.${id}`,limit:'1'}))[0]; }
  channel(id) { return this.one('jtv_channels',id); }
  async identify(keyHash) { return (await this.query('jtv_keys',{select:'id,user_id,plugin_id,enabled,user:jtv_users(id,enabled),plugin:jtv_plugins(id,name,slug,enabled)',key_hash:`eq.${keyHash}`,limit:'1'}))[0]; }
  channels(pluginId,select=publicColumns) { return this.all('jtv_channels',{select,plugin_id:`eq.${pluginId}`,enabled:'eq.true',order:'channel_number.asc'}); }
  assignments(userId) { return this.all('jtv_assignments',{select:'channel_id',user_id:`eq.${userId}`}); }
  async assigned(channelId,userId) { return (await this.query('jtv_assignments',{select:'channel_id',channel_id:`eq.${channelId}`,user_id:`eq.${userId}`,limit:'1'})).length>0; }
  async insert(table,value) { return (await this.request(table,{method:'POST',body:value}))[0]; }
  async patch(table,id,value) { const row=(await this.request(`${table}?id=eq.${encodeURIComponent(id)}`,{method:'PATCH',body:value}))[0]; assert(row,'Record not found',404); return row; }
  saveChannel(channel,userIds) { return this.request('rpc/jtv_save_channel',{method:'POST',body:{p_channel:channel,p_user_ids:userIds}}); }
  remove(table,id) { return this.request(`${table}?id=eq.${encodeURIComponent(id)}`,{method:'DELETE'}); }
}

export function supabaseAuth(url,key) {
  async function call(path,body,token=key) {
    const r=await fetch(`${url}/auth/v1/${path}`,{method:body===undefined?'GET':'POST',headers:{apikey:key,Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
    if(!r.ok) throw new HttpError(401,'Email or password is incorrect');
    return r.json();
  }
  // Internal email identifiers allow ID/password login without a second SMS provider.
  const identityEmail=async phone=>'jio-'+(await hash(phone)).slice(0,40)+'@accounts.jtv.invalid';
  return {resetMemberPassword:async(id,password)=>{
      const r=await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(id)}`,{method:'PUT',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({password}),signal:AbortSignal.timeout(15000)});
      if(!r.ok)throw new HttpError(r.status===422||r.status===400?400:503,r.status===422||r.status===400?'Choose a different password with at least 8 characters. Verify your number again to retry.':'Password reset is unavailable. Please verify your number again to retry.');
    },updateAdminPassword:async(id,password)=>{
      const r=await fetch(`${url}/auth/v1/admin/users/${encodeURIComponent(id)}`,{method:'PUT',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({password}),signal:AbortSignal.timeout(15000)});
      if(!r.ok)throw new HttpError(503,'Administrator sign-in is temporarily unavailable.');
    },phoneLogin:async(phone,password)=>call('token?grant_type=password',{email:await identityEmail(phone),password}),
    createPhoneUser:async(phone,password)=>{
      const r=await fetch(`${url}/auth/v1/admin/users`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({email:await identityEmail(phone),password,email_confirm:true}),signal:AbortSignal.timeout(15000)});
      if(r.ok){const data=await r.json();const user=data.user||data;assert(typeof user.id==='string','Could not create the account. Please retry.',503);return user;}
      const session=await call('token?grant_type=password',{email:await identityEmail(phone),password});return session.user;
    },login:(email,password)=>call('token?grant_type=password',{email,password}),user:token=>call('user',undefined,token),
    createAdmin:async(email,password)=>{
      // If the account already exists, its existing password must authenticate; it is never reset here.
      const r=await fetch(`${url}/auth/v1/admin/users`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({email,password,email_confirm:true}),signal:AbortSignal.timeout(15000)});
      if(!r.ok) await call('token?grant_type=password',{email,password});
    }};
}

const jioCache=new Map();
function jioHeaders(session){return {'User-Agent':'okhttp/4.12.0',appname:'RJIL_JioTV',os:'android',devicetype:'phone',ssoToken:session.ssoToken,Accesstoken:session.authToken||'',Crmid:session.crmid||'',uniqueId:session.uniqueId||'',deviceId:session.deviceId||'',userId:session.userId||''};}
async function jioJson(url,session){
  let r;try{r=await fetch(url,{headers:jioHeaders(session),signal:AbortSignal.timeout(12000)});}catch{throw new HttpError(502,'Jio is not reachable right now. Please retry.');}
  if(r.status===401||r.status===403)throw new HttpError(428,'Jio refused this session. Connect Jio again.');
  assert(r.ok,'Jio data is temporarily unavailable.',502);
  try{return await r.json();}catch{throw new HttpError(502,'Jio returned an invalid response. Please retry.');}
}
export async function searchJio(query,session) {
  query=text(query,100).toLowerCase(); if(query.length<2) return [];
  assert(session?.ssoToken,'Connect Jio for channel details and EPG.',428);
  const cacheKey=await hash(session.ssoToken);let cached=jioCache.get(cacheKey);
  if(!cached || Date.now()-cached.time>1800000) {
    const root='https://jiotvapi.cdn.jio.com/apis';
    const [data,dict]=await Promise.all([jioJson(`${root}/v3.1/getMobileChannelList/get/?langId=6&os=android&devicetype=phone&usertype=JIO&version=422`,session),jioJson(`${root}/v1.3/dictionary/dictionary?langId=6`,session)]);
    assert(Array.isArray(data.result)&&data.result.length>0,'Jio returned no channel catalogue. Please retry.',502);
    const languages={'1':'Hindi','2':'Marathi','3':'Punjabi','4':'Urdu','5':'Bengali','6':'English','7':'Malayalam','8':'Tamil','9':'Gujarati','10':'Odia','11':'Telugu','12':'Bhojpuri','13':'Kannada','14':'Assamese','15':'Nepali','16':'French'};
    cached={time:Date.now(),channels:data.result.filter(c=>c.channel_id&&c.channel_name).map(c=>({id:String(c.channel_id),name:c.channel_name,logoUrl:c.logoUrl?`https://jiotvimages.cdn.jio.com/dare_images/images/${c.logoUrl}`:'',
      category:dict.channelCategoryMapping?.[String(c.channelCategoryId)] || 'Other',language:languages[String(c.channelLanguageId)] || 'Other',
      channelNumber:Number(c.channel_id),tvNumber:Number(c.stbChannelNumber || 0),jioChannelId:String(c.channel_id),aspectRatio:c.aspectRatio||''}))};
    if(jioCache.size>=30)jioCache.delete(jioCache.keys().next().value);jioCache.set(cacheKey,cached);
  }
  return cached.channels.filter(c=>c.name.toLowerCase().includes(query)).sort((a,b)=>(a.name.toLowerCase()!==query)-(b.name.toLowerCase()!==query)).slice(0,12);
}

export async function fetchJioEpg(channelId,session){
  const d=await jioJson(`https://jiotvapi.cdn.jio.com/apis/v1.3/getepg/get?offset=0&channel_id=${encodeURIComponent(channelId)}&langId=6`,session);
  assert(Array.isArray(d.epg),'Jio returned no guide for this channel.',502);
  const millis=v=>{const n=Number(v);return n<1e12?n*1000:n;};
  return d.epg.map(p=>({title:text(p.showname,500),description:text(p.description,4000),startMs:millis(p.startEpoch),stopMs:millis(p.endEpoch)}))
    .filter(p=>p.title&&Number.isFinite(p.startMs)&&p.startMs>0&&p.stopMs>p.startMs&&p.stopMs>Date.now()).sort((a,b)=>a.startMs-b.startMs).slice(0,8);
}
function jioSessionExpiry(session){
  let end=Date.now()+12*60*60*1000;
  try{const payload=JSON.parse(atob(session.authToken.split('.')[1].replaceAll('-','+').replaceAll('_','/')));if(Number.isFinite(payload.exp))end=Math.min(end,payload.exp*1000);}catch{}
  return end;
}
export function createJioCipher(secret){
  const key=crypto.subtle.digest('SHA-256',new TextEncoder().encode('jtv-jio-session-v1:'+secret)).then(raw=>crypto.subtle.importKey('raw',raw,'AES-GCM',false,['encrypt','decrypt']));
  const encode=b=>btoa(String.fromCharCode(...new Uint8Array(b)));
  const decode=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
  return {async seal(value,id){const iv=crypto.getRandomValues(new Uint8Array(12));const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(id)},await key,new TextEncoder().encode(JSON.stringify(value)));return encode(iv)+'.'+encode(encrypted);},
    async open(value,id){try{const [iv,data]=value.split('.');return JSON.parse(new TextDecoder().decode(await crypto.subtle.decrypt({name:'AES-GCM',iv:decode(iv),additionalData:new TextEncoder().encode(id)},await key,decode(data))));}catch{throw new HttpError(428,'Connect Jio again to restore channel details and EPG.');}}};
}

export function normalizeJioPhone(value){
  let digits=String(value||'').replace(/[^0-9]/g,'');if(digits.length===12&&digits.startsWith('91'))digits=digits.slice(2);
  assert(/^[6-9][0-9]{9}$/.test(digits),'Sign in with a valid Jio mobile number');return '+91'+digits;
}
export const jioNumberVerification={
  async request(action,phone,otp){
    const deviceId=crypto.randomUUID();
    const r=await fetch('https://jiotvapi.media.jio.com/userservice/apis/v1/loginotp/'+action,{method:'POST',headers:{'Content-Type':'application/json','User-Agent':'okhttp/4.12.0',os:'android',devicetype:'phone',appname:'RJIL_JioTV'},body:JSON.stringify({number:btoa(phone),...(otp?{otp,deviceInfo:{consumptionDeviceName:'JTV',info:{type:'android',platform:{name:'android'},androidId:deviceId}}}:{})}),signal:AbortSignal.timeout(15000)});
    if(!r.ok)throw new HttpError(action==='send'?502:401,action==='send'?'Jio could not send the code. Please retry later.':'Jio did not accept this code.');
    if(action==='verify'){const d=await r.json();assert(typeof d.ssoToken==='string'&&d.ssoToken.length>0,'Jio did not verify this number',401);const user=d.sessionAttributes?.user||{};return {ssoToken:d.ssoToken,authToken:d.authToken||'',refreshToken:d.refreshToken||'',crmid:user.subscriberId||'',uniqueId:user.unique||'',deviceId:d.deviceId||deviceId,userId:user.uid||''};}
  },send(phone){return this.request('send',phone);},verify(phone,otp){return this.request('verify',phone,otp);}
};
