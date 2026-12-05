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
const publicColumns = 'id,plugin_id,name,logo_url,category,language,channel_number,tv_number,jio_channel_id,aspect_ratio,audience,enabled,stream_format,created_at,updated_at';

export function createBackend({ store, auth, jio = searchJio }) {
  async function admin(req) {
    const token = bearer(req); assert(token, 'Please sign in', 401);
    const user = await auth.user(token);
    const settings = await store.settings();
    assert(user?.email?.toLowerCase() === settings.admin_email.toLowerCase(), 'Admin access required', 403);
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
        const session = await auth.login(data.email, data.password);
        assert(session?.user?.email?.toLowerCase() === settings.admin_email.toLowerCase(), 'Email or password is incorrect', 401);
        if (!settings.admin_initialized) await store.initialize();
        return json({ accessToken:session.access_token, email:session.user.email, expiresIn:session.expires_in || 3600 });
      }
      if (path === '/admin/setup' && req.method === 'POST') {
        const data = await body(req), settings = await store.settings();
        assert(!settings.admin_initialized, 'Admin setup is already complete', 409);
        assert(typeof data.setupToken === 'string' && (await hash(data.setupToken)) === settings.bootstrap_hash, 'Invalid setup link', 403);
        assert(typeof data.password === 'string' && data.password.length >= 12, 'Use at least 12 characters for your password');
        await auth.createAdmin(settings.admin_email, data.password);
        const session = await auth.login(settings.admin_email, data.password);
        await store.initialize();
        return json({ accessToken:session.access_token, email:settings.admin_email, expiresIn:session.expires_in || 3600 });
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
          return json({plugins,users,channels:channels.map(c=>({...metadata(c),pluginId:c.plugin_id,audience:c.audience,enabled:c.enabled,streamFormat:c.stream_format,
            userIds:assignments.filter(a=>a.channel_id===c.id).map(a=>a.user_id)})),keys});
        }
        if (path === '/admin/jio' && req.method === 'GET') return json({channels:await jio(u.searchParams.get('q') || '')});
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
          const d = await body(req), old = d.id ? await store.channel(d.id) : null;
          assert(!d.id || old, 'Channel not found', 404);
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
            stream_url:streamUrl,stream_format:format,stream_headers:headers};
          const id = await store.saveChannel(c,d.audience==='users'?userIds:[]);
          return json({id}); // never echo stream URLs or headers back into the admin list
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
  async request(path,{method='GET',body:payload}={}) {
    const response = await fetch(`${this.url}/rest/v1/${path}`,{method,headers:{apikey:this.key,Authorization:`Bearer ${this.key}`,
      'Content-Type':'application/json',Prefer:'return=representation'},body:payload===undefined?undefined:JSON.stringify(payload),signal:AbortSignal.timeout(15000)});
    const value = await response.json().catch(()=>null);
    if(!response.ok) throw new HttpError(response.status===409?409:503,response.status===409?'A record with these details already exists.':'Database request failed.');
    return value;
  }
  query(table,params={}) { return this.request(`${table}?${new URLSearchParams(params)}`); }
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
  return {login:(email,password)=>call('token?grant_type=password',{email,password}),user:token=>call('user',undefined,token),
    createAdmin:async(email,password)=>{
      // If the account already exists, its existing password must authenticate; it is never reset here.
      const r=await fetch(`${url}/auth/v1/admin/users`,{method:'POST',headers:{apikey:key,Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({email,password,email_confirm:true}),signal:AbortSignal.timeout(15000)});
      if(!r.ok) await call('token?grant_type=password',{email,password});
    }};
}

let jioCache;
export async function searchJio(query) {
  query=text(query,100).toLowerCase(); if(query.length<2) return [];
  if(!jioCache || Date.now()-jioCache.time>1800000) {
    const root='https://jiotvapi.cdn.jio.com/apis';
    const responses=await Promise.all([fetch(`${root}/v3.1/getMobileChannelList/get/?langId=6&os=android&devicetype=phone&usertype=JIO&version=422`,{signal:AbortSignal.timeout(12000)}),fetch(`${root}/v1.3/dictionary/dictionary?langId=6`,{signal:AbortSignal.timeout(12000)})]);
    if(!responses[0].ok) throw new HttpError(502,'Jio catalogue is temporarily unavailable');
    const [data,dict]=await Promise.all([responses[0].json(),responses[1].ok?responses[1].json():Promise.resolve({})]);
    const languages={'1':'Hindi','2':'Marathi','3':'Punjabi','4':'Urdu','5':'Bengali','6':'English','7':'Malayalam','8':'Tamil','9':'Gujarati','10':'Odia','11':'Telugu','12':'Bhojpuri','13':'Kannada','14':'Assamese','15':'Nepali','16':'French'};
    jioCache={time:Date.now(),channels:(data.result||[]).map(c=>({id:String(c.channel_id),name:c.channel_name,logoUrl:`https://jiotvimages.cdn.jio.com/dare_images/images/${c.logoUrl}`,
      category:dict.channelCategoryMapping?.[String(c.channelCategoryId)] || 'Other',language:languages[String(c.channelLanguageId)] || 'Other',
      channelNumber:Number(c.channel_id),tvNumber:Number(c.stbChannelNumber || 0),jioChannelId:String(c.channel_id),aspectRatio:c.aspectRatio||''}))};
  }
  return jioCache.channels.filter(c=>c.name.toLowerCase().includes(query)).sort((a,b)=>(a.name.toLowerCase()!==query)-(b.name.toLowerCase()!==query)).slice(0,12);
}
