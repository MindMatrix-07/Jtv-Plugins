import {searchJioPublic,fetchPublicEpg} from './jio-data.js';
const $ = s => document.querySelector(s);
function E(tag,attrs={},...children){const e=document.createElement(tag);for(const[k,v]of Object.entries(attrs)){if(k==='class')e.className=v;else if(k.startsWith('on'))e.addEventListener(k.slice(2),v);else if(v!==undefined&&v!==null){if(k in e)e[k]=v;else e.setAttribute(k,String(v));}}for(const c of children.flat())if(c!==null&&c!==undefined)e.append(c instanceof Node?c:document.createTextNode(String(c)));return e;}
const button=(label,action,style='secondary')=>E('button',{type:'button',class:style,onclick:action},label);
function previewButton(channel){const b=button('▶ Play',()=>openPreview(channel),'secondary preview-button');b.setAttribute('aria-label',`Preview ${channel.name}`);return b;}
function openPreview(channel){
 const dialog=$('#stream-preview'),frame=$('#stream-preview-frame');
 frame.src=`/player?channel=${encodeURIComponent(channel.id)}&mode=${role}`;dialog.showModal();
}
$('#close-preview').addEventListener('click',()=>$('#stream-preview').close());
$('#stream-preview').addEventListener('close',()=>{$('#stream-preview-frame').src='about:blank';});
const adminPage=/^\/admin(?:\/|$)/.test(location.pathname);
let role=adminPage?'admin':'user',profile=null;
const area=()=>role==='admin'?'/admin':'/account';
function serviceMessage(value){return String(value||'').replace(/\bJio (?:mobile )?number\b/gi,'mobile number').replace(/\bJio (?:verification )?code\b/gi,'verification code').replace(/\bJio session\b/gi,'connection').replace(/\bJio catalogue\b/gi,'channel catalogue').replace(/\bJio\b/g,'the channel service');}
let data={plugins:[],users:[],channels:[],keys:[]},view='channels',pluginId='',search='',audience='',submitHandler,setupToken=new URLSearchParams(location.hash.slice(1)).get('setup')||'';
if(setupToken&&!adminPage)location.replace('/admin'+location.hash);
if(setupToken)role='admin';
if(setupToken)history.replaceState(null,'',location.pathname+location.search);
async function api(path,{method='GET',body}={}){const r=await fetch('/api'+path,{method,credentials:'same-origin',headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});const d=await r.json().catch(()=>({error:'Invalid service response'}));if(!r.ok){if(r.status===401&&!['/admin/login','/admin/session','/account/login','/account/session'].includes(path))showLogin('Your session expired. Sign in again.');throw new Error(serviceMessage(d.error||'Request failed'));}return d;}
function toast(message){$('#toast').textContent=message;$('#toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').hidden=true,3500);}
function error(message){$('#global-error').textContent=message;$('#global-error').hidden=!message;}
function badge(label,style){return E('span',{class:'badge '+style},label);}
function pluginUrl(plugin){return location.origin+'/api/plugin/'+plugin.slug+'/manifest';}
async function copy(value){try{await navigator.clipboard.writeText(value);toast('Copied to clipboard');}catch{toast('Clipboard access was blocked. You can select and copy the text.');}}
function logo(channel){const node=E('span',{class:'channel-logo'},channel.name.slice(0,2).toUpperCase());if(channel.logoUrl){const img=E('img',{src:channel.logoUrl,alt:'',loading:'lazy',referrerPolicy:'no-referrer'});img.addEventListener('error',()=>img.remove());node.replaceChildren(img);}return node;}
const pluginName=id=>data.plugins.find(p=>p.id===id)?.name||'Plugin';
const userName=id=>{const u=data.users.find(u=>u.id===id);return u?(u.public_id?u.name+' · '+u.public_id:u.name):'User';};
function showLogin(message=''){ if($('#stream-preview').open)$('#stream-preview').close(); if(!setupToken)authMode(role);$('#workspace').hidden=true;$('#auth-screen').hidden=false;$('#auth-error').textContent=message; }
async function loadState(){data=await api(area()+'/state');if(pluginId&&!data.plugins.some(p=>p.id===pluginId))pluginId='';render();}
async function enter(identity,kind='user'){
 if((kind==='admin')!==adminPage){location.assign(kind==='admin'?'/admin':'/');return;}
 role=kind;profile=identity.profile||null;view='channels';
 $('#auth-screen').hidden=true;$('#workspace').hidden=false;
 $('#admin-email').textContent=kind==='admin'?identity.email:profile?.publicId||'';
 $('.sidebar-bottom strong').textContent=kind==='admin'?'Administrator':'Your account ID';
 document.querySelectorAll('[data-view=plugins],[data-view=users]').forEach(n=>n.hidden=kind!=='admin');
 error('');await loadState();
}
function heading(){const titles={channels:['CHANNEL LIBRARY','Your channels','Manage channels and access.','＋ Add channel'],plugins:['CHANNEL PROVIDERS','Your plugins','Manage your channel collections.','＋ Create plugin'],users:['ACCESS MANAGEMENT','Your people','Manage users, access keys and channel assignments.','＋ Add user']};const t=titles[view];$('#page-title').replaceChildren(t[1],E('span',{},'.'));$('#page-description').textContent=role==='user'?'Manage your channels.':t[2];$('#primary-action').textContent=t[3];document.querySelectorAll('.nav-item').forEach(n=>n.classList.toggle('active',n.dataset.view===view));}
function renderStats(){const channels=pluginId?data.channels.filter(c=>c.pluginId===pluginId):data.channels;const stats=view==='channels'?[['Total channels',channels.length,'Across your selected plugins','▦'],['Enabled channels',channels.filter(c=>c.enabled).length,'Enabled for playback','◉'],['Shared channels',channels.filter(c=>c.audience==='all').length,'Available to all plugin users','◎'],['Assigned channels',channels.filter(c=>c.audience==='users').length,'Selected users only','♙']]:view==='plugins'?[['Plugins',data.plugins.length,'Your channel collections','◈'],['Active plugins',data.plugins.filter(p=>p.enabled).length,'Ready to install','◉'],['Channels',data.channels.length,'Managed in one place','▦'],['Access keys',data.keys.filter(k=>k.enabled).length,'Active user credentials','⚿']]:[['Users',data.users.length,'People in your workspace','♙'],['Active users',data.users.filter(u=>u.enabled).length,'Access enabled','◉'],['Active keys',data.keys.filter(k=>k.enabled).length,'Ready for app installation','⚿'],['Private channels',data.channels.filter(c=>c.audience==='users').length,'Assigned to specific users','▦']];if(role==='user'){stats.splice(0,stats.length,['My channels',channels.length,'','▦']);}$('#stats').classList.toggle('user-stats',role==='user');$('#stats').replaceChildren(...stats.map(([label,value,caption,glyph])=>E('article',{class:'stat'},E('span',{class:'stat-label'},label),E('strong',{class:'stat-value'},value),caption?E('span',{class:'stat-caption'},caption):null,E('span',{class:'stat-glyph','aria-hidden':'true'},glyph))));}
function empty(title,description,cta,action){return E('div',{class:'empty'},E('div',{class:'empty-symbol','aria-hidden':'true'},'▦'),E('h2',{},title),E('p',{},description),button(cta,action,'primary'));}
function table(headers,rows){const t=E('table',{},E('thead',{},E('tr',{},...headers.map(h=>E('th',{scope:'col'},h)))),E('tbody',{},...rows));return E('div',{class:'table-scroll'},t);}
function render(){heading();renderStats();$('#nav-channel-count').textContent=data.channels.length;const content=$('#content');content.replaceChildren();if(view==='channels')renderChannels(content);else if(view==='plugins')renderPlugins(content);else renderUsers(content);}
function renderChannels(content){
 const pluginFilter=E('select',{'aria-label':'Filter by plugin',onchange:e=>{pluginId=e.target.value;render();}},E('option',{value:''},'All plugins'),...data.plugins.map(p=>E('option',{value:p.id},p.name)));pluginFilter.value=pluginId;
 const audienceFilter=E('select',{'aria-label':'Filter by audience',onchange:e=>{audience=e.target.value;render();}},E('option',{value:''},'All audiences'),E('option',{value:'all'},'All users'),E('option',{value:'users'},'Specific users'));audienceFilter.value=audience;
 const searchInput=E('input',{type:'search',class:'search',placeholder:'Search channels…','aria-label':'Search channels',value:search,oninput:e=>{search=e.target.value;renderChannelRows();}});
 const library=E('section',{class:'library'},E('div',{class:'toolbar'},searchInput,role==='admin'?pluginFilter:null,role==='admin'?audienceFilter:null,E('span',{class:'toolbar-count',id:'table-count'})),E('div',{id:'channel-rows'}));content.append(library);renderChannelRows();
}
function renderChannelRows(){const rows=data.channels.filter(c=>(!pluginId||c.pluginId===pluginId)&&(!audience||c.audience===audience)&&`${c.name} ${c.category} ${c.language} ${c.channelNumber}`.toLowerCase().includes(search.toLowerCase()));$('#table-count').textContent=rows.length+' channels';const container=$('#channel-rows');container.replaceChildren();if(!rows.length){container.append(empty(data.channels.length?'No matching channels':'No channels yet',data.channels.length?'Try a different search or filter.':'Add a channel to get started.','Add channel',()=>openChannel()));return;}
 const tableRows=rows.map(c=>E('tr',{},E('td',{},E('div',{class:'channel-cell'},logo(c),E('div',{},E('span',{class:'channel-name'},c.name),E('span',{class:'channel-sub'},c.language+' · '+pluginName(c.pluginId))))),E('td',{class:'number'},c.channelNumber?'# '+c.channelNumber:'—'),E('td',{},c.category),E('td',{},badge(role==='user'?'Only you':c.audience==='all'?'All users':`${c.userIds.length} selected ${c.userIds.length===1?'user':'users'}`,c.audience==='all'?'all':'specific')),E('td',{},E('div',{class:'stream-status'},badge(c.enabled?'Active':'Disabled',c.enabled?'active':'disabled'),previewButton(c))),E('td',{},E('div',{class:'row-actions'},role==='admin'?button('Review links',()=>reviewChannel(c),'subtle'):null,button('Edit',()=>openChannel(c),'subtle'),button('Delete',()=>deleteChannel(c),'subtle')))));
 container.append(table(['CHANNEL','NUMBER','CATEGORY','AUDIENCE','STATUS',''],tableRows),E('div',{class:'table-footer'},E('span',{},rows.length+' channels in this view'),E('span',{},'Stream links stay off the channel list')));
}
function renderPlugins(content){if(!data.plugins.length){content.append(E('section',{class:'library'},empty('Create your first plugin','Give your collection a name. Users install it with a plugin URL and their own access key.','Create plugin',()=>openPlugin())));return;}const grid=E('div',{class:'plugin-grid'});data.plugins.forEach(p=>{const count=data.channels.filter(c=>c.pluginId===p.id).length;grid.append(E('article',{class:'plugin-card'},E('div',{class:'plugin-card-top'},E('span',{class:'plugin-icon'},'◈'),badge(p.enabled?'Active':'Disabled',p.enabled?'active':'disabled')),E('h2',{},p.name),E('p',{},`${count} channels · ${data.keys.filter(k=>k.plugin_id===p.id&&k.enabled).length} active access keys`),E('div',{class:'plugin-url',title:pluginUrl(p)},pluginUrl(p)),E('div',{class:'card-actions'},button('Copy plugin URL',()=>copy(pluginUrl(p))),button('Edit',()=>openPlugin(p),'subtle'),button('Issue key',()=>openKey(p.id),'subtle'))));});content.append(grid);}
function renderUsers(content){if(!data.users.length){content.append(E('section',{class:'library'},empty('Make room for your people','Create a user, issue a plugin access key and assign channels just for them.','Add user',()=>openUser())));return;}const rows=data.users.map(u=>E('tr',{},E('td',{},E('div',{class:'channel-cell'},E('span',{class:'avatar person-avatar','aria-hidden':'true'}),E('div',{},E('span',{class:'channel-name'},u.name),E('span',{class:'channel-sub'},u.jio_phone||'')))),E('td',{},u.public_id||u.email||'—'),E('td',{},data.keys.filter(k=>k.user_id===u.id&&k.enabled).length+' active'),E('td',{},badge(u.enabled?'Active':'Disabled',u.enabled?'active':'disabled')),E('td',{},E('div',{class:'row-actions'},button('Access keys',()=>openUserKeys(u),'subtle'),button('Edit',()=>openUser(u),'subtle')))));content.append(E('section',{class:'library'},table(['USER','ACCOUNT ID / EMAIL','ACCESS KEYS','STATUS',''],rows)));}
function showDialog(title,section,fields,onSave,submit='Save'){$('#editor-form .close-dialog.secondary').textContent='Cancel';const f=$('#editor-form');f.reset();$('#dialog-title').textContent=title;$('#dialog-eyebrow').textContent=section;$('#dialog-fields').replaceChildren(...fields);$('#dialog-error').textContent='';$('#dialog-submit').textContent=submit;$('#dialog-submit').hidden=!onSave;submitHandler=onSave;$('#editor').showModal();}
function closeDialog(){$('#editor').close();$('#editor-form').reset();$('#dialog-fields').replaceChildren();submitHandler=null;}
function inputField(label,name,value='',options={}){const input=E(options.multiline?'textarea':'input',{name,value,...(!options.multiline?{type:options.type||'text'}:{}),...options});return E('label',{class:options.span?'span-2':''},label,input);}
function selectField(label,name,options,value,span=false){const s=E('select',{name},...options.map(([v,l])=>E('option',{value:v},l)));s.value=value;return E('label',{class:span?'span-2':''},label,s);}
function enabledField(value=true){return E('label',{class:'checkline span-2'},E('input',{type:'checkbox',name:'enabled',checked:value}),'Enabled');}
function formValues(){return $('#editor-form').elements;}
function openPlugin(p){showDialog(p?'Edit plugin':'Create a plugin','CHANNEL PROVIDERS',[inputField('Plugin name','name',p?.name||'',{required:true,span:true,placeholder:'e.g. Family channels'}),inputField('Plugin slug','slug',p?.slug||'',{required:true,span:true,placeholder:'family-channels',readOnly:!!p}),E('p',{class:'field-hint span-2'},'The slug is part of the install URL. Existing plugin slugs stay fixed so installed apps keep working.'),enabledField(p?.enabled??true)],async f=>{const saved=await api('/admin/plugins',{method:'POST',body:{id:p?.id,name:f.name.value,slug:f.slug.value,enabled:f.enabled.checked}});pluginId=saved.id;toast(p?'Plugin updated':'Plugin created');},p?'Save plugin':'Create plugin');if(!p){let manual=false;formValues().slug.addEventListener('input',()=>manual=true);formValues().name.addEventListener('input',e=>{if(!manual)formValues().slug.value=e.target.value.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');});}}
function openUser(u){showDialog(u?'Edit user':'Add a user','USERS & ACCESS',[inputField('Display name','name',u?.name||'',{required:true,span:true,placeholder:'e.g. Living room TV'}),inputField('Email (optional)','email',u?.email||'',{type:'email',span:true}),enabledField(u?.enabled??true),E('p',{class:'field-hint span-2'},'Users install plugins with access keys. This email does not create a sign-in account or send an invitation.')],async f=>{await api('/admin/users',{method:'POST',body:{id:u?.id,name:f.name.value,email:f.email.value,enabled:f.enabled.checked}});toast(u?'User updated':'User created');});}
function jioConnectionPanel(onConnected){
 const status=E('p',{class:'field-hint',role:'status'},'Checking connection…');
 const phone=E('input',{type:'tel',value:profile?.phone||'',placeholder:'Mobile number',autocomplete:'tel','aria-label':'Mobile number'});
 const otp=E('input',{type:'text',inputMode:'numeric',maxLength:6,autocomplete:'one-time-code',placeholder:'Six-digit code','aria-label':'Verification code'});
 const message=E('p',{class:'field-hint',role:'status'});let challengeId='';
 const codeRow=E('div',{class:'jio-connect-row',hidden:true});
 const verify=button('Connect',async()=>{verify.disabled=true;message.textContent='Connecting…';try{await api(area()+'/jio/connect/verify',{method:'POST',body:{challengeId,otp:otp.value}});otp.value='';challengeId='';codeRow.hidden=true;await refresh();onConnected();}catch(e){message.textContent=e.message;}finally{verify.disabled=false;}},'primary');
 codeRow.append(otp,verify);
 const send=button('Send code',async()=>{send.disabled=true;message.textContent='Sending code…';try{const d=await api(area()+'/jio/connect/send',{method:'POST',body:{phone:phone.value}});challengeId=d.challengeId;codeRow.hidden=false;message.textContent=serviceMessage(d.message);otp.focus();}catch(e){message.textContent=e.message;}finally{send.disabled=false;}});
 const connectRow=E('div',{class:'jio-connect-row'},phone,send);
 const disconnect=button('Disconnect',async()=>{disconnect.disabled=true;try{await api(area()+'/jio/connection',{method:'DELETE'});await refresh();}catch(e){message.textContent=e.message;}finally{disconnect.disabled=false;}},'subtle');disconnect.hidden=true;
 const panel=E('section',{class:'jio-connect span-2'},E('strong',{},'Channel details & guide'),status,connectRow,codeRow,disconnect,message);
 async function refresh(){try{const d=await api(area()+'/jio/connection');status.textContent=d.connected?'Connected · '+d.phone:d.expired?'Session expired. Connect again to search channels and programme guides.':'Connect your number to search channels and preview their programme guide.';connectRow.hidden=d.connected;disconnect.hidden=!d.connected;message.textContent='';}catch(e){status.textContent=e.message;}}
 refresh();return panel;
}
function openChannel(c){if(!data.plugins.length){toast('Create a plugin first');return openPlugin();}const id=c?.pluginId||pluginId||data.plugins[0].id;
 const audienceBlock=E('div',{class:'span-2'},E('div',{class:'section-label'},'WHO CAN WATCH'),E('div',{class:'audience-options'},E('label',{class:'checkline'},E('input',{type:'radio',name:'audience',value:'all',checked:!c||c.audience==='all'}),'All users'),E('label',{class:'checkline'},E('input',{type:'radio',name:'audience',value:'users',checked:c?.audience==='users'}),'Specific users')));
 const checks=E('div',{class:'user-checks',id:'user-checks',hidden:c?.audience!=='users'});if(!data.users.length)checks.append(E('p',{class:'field-hint'},'Add a user in Users & access before assigning a private channel.'));data.users.forEach(u=>checks.append(E('label',{class:'checkline'},E('input',{type:'checkbox',name:'assignedUser',value:u.id,checked:c?.userIds?.includes(u.id)||false}),userName(u.id)+(u.enabled?'':' (disabled)'))));audienceBlock.append(checks);
 const results=E('div',{class:'jio-results span-2',id:'jio-results'});
 const guide=E('div',{class:'jio-guide span-2',role:'status'});
 const connection=jioConnectionPanel(()=>{if(formValues().name.value.trim())lookup(formValues().name.value.trim());if(formValues().jioChannelId.value)preview(formValues().jioChannelId.value);});
 showDialog(c?'Edit channel':'Add a channel','CHANNEL LIBRARY',[
  selectField('Plugin','pluginId',data.plugins.map(p=>[p.id,p.name]),id,true),connection,inputField('Channel name','name',c?.name||'',{required:true,span:true,placeholder:'Type a channel name…',autocomplete:'off'}),results,guide,
  inputField('Stream URL','streamUrl','',{type:'password',required:!c,span:true,placeholder:c?'Leave blank to keep the current stream':'Paste the streaming URL',autocomplete:'new-password'}),E('p',{class:'field-hint span-2'},c?'The saved stream URL is not returned to this form. Enter a new one only to replace it.':'The link is resolved only when an authorized user starts playback.'),
  inputField('Logo URL','logoUrl',c?.logoUrl||'',{span:true,placeholder:'https://…/logo.png'}),inputField('Channel number','channelNumber',c?.channelNumber||'',{type:'number',min:0}),inputField('TV / STB number','tvNumber',c?.tvNumber||'',{type:'number',min:0}),
  inputField('Category','category',c?.category||'Custom channels'),inputField('Language','language',c?.language||'English'),inputField('EPG ID','jioChannelId',c?.jioChannelId||'',{inputMode:'numeric'}),selectField('Stream format','streamFormat',[['hls','HLS (.m3u8)'],['dash','DASH (.mpd)']],c?.streamFormat||'hls'),
  inputField('Aspect ratio','aspectRatio',c?.aspectRatio||'',{placeholder:'Optional, e.g. 16x9'}),enabledField(c?.enabled??true),audienceBlock,
  inputField('Stream headers (optional JSON)','streamHeaders','',{multiline:true,span:true,placeholder:c?'Leave blank to keep current headers':'{}'}),E('p',{class:'field-hint span-2'},'Headers and stream URLs stay out of saved app catalogues.')
 ],async f=>{let headers;try{if(f.streamHeaders.value.trim())headers=JSON.parse(f.streamHeaders.value);}catch{throw new Error('Stream headers must be valid JSON.');}const d={id:c?.id,pluginId:f.pluginId.value,name:f.name.value,streamUrl:f.streamUrl.value,logoUrl:f.logoUrl.value,category:f.category.value,language:f.language.value,channelNumber:f.channelNumber.value,tvNumber:f.tvNumber.value,jioChannelId:f.jioChannelId.value,aspectRatio:f.aspectRatio.value,streamFormat:f.streamFormat.value,enabled:f.enabled.checked,audience:f.audience.value,userIds:[...$('#user-checks').querySelectorAll('input:checked')].map(i=>i.value)};if(headers!==undefined)d.streamHeaders=headers;await api(area()+'/channels',{method:'POST',body:d});toast(c?'Channel updated':'Channel added');},c?'Save changes':'Add channel');
 if(role==='user'){audienceBlock.hidden=true;formValues().pluginId.closest('label').hidden=true;}
 document.querySelectorAll('input[name=audience]').forEach(n=>n.addEventListener('change',()=>checks.hidden=formValues().audience.value!=='users'));
 let timer,sequence=0,guideSequence=0;
 formValues().name.addEventListener('input',e=>{clearTimeout(timer);sequence++;guideSequence++;formValues().jioChannelId.value='';guide.replaceChildren();const query=e.target.value.trim();if(query.length<2){results.replaceChildren();return;}timer=setTimeout(()=>lookup(query),400);});
 async function lookup(query){const seq=++sequence;try{await api(area()+'/jio/source');const d=await searchJioPublic(query);if(seq!==sequence||!$('#editor').open||!results.isConnected)return;results.replaceChildren(...d.channels.map(j=>E('button',{type:'button',class:'jio-result',onclick:()=>applyJio(j)},E('span',{},j.name),E('small',{},j.language+' · #'+j.channelNumber))));if(!d.channels.length)results.append(E('p',{class:'field-hint'},'No matching channel. You can enter the details manually.'));const exact=d.channels.filter(j=>j.name.toLowerCase()===query.toLowerCase());if(exact.length===1)applyJio(exact[0]);}catch(e){if(seq===sequence&&results.isConnected)results.replaceChildren(E('p',{class:'field-hint'},e.message));}}
 function applyJio(j){sequence++;const f=formValues();for(const k of ['name','logoUrl','category','language','channelNumber','tvNumber','jioChannelId','aspectRatio'])f[k].value=j[k]??'';results.replaceChildren(E('div',{class:'jio-linked'},'Details linked · EPG ID '+j.jioChannelId));preview(j.jioChannelId);}
 async function preview(id){const seq=++guideSequence;guide.replaceChildren(E('p',{class:'field-hint'},'Loading programme guide…'));try{await api(area()+'/jio/source');const d=await fetchPublicEpg(id);if(seq!==guideSequence||!guide.isConnected)return;const fmt=new Intl.DateTimeFormat('en-IN',{hour:'numeric',minute:'2-digit',timeZone:'Asia/Kolkata'});guide.replaceChildren(E('strong',{},'Programme guide · IST'),...d.programs.slice(0,3).map(p=>E('p',{class:'field-hint'},(p.startMs<=Date.now()?'Now':'Upcoming')+' · '+fmt.format(p.startMs)+'–'+fmt.format(p.stopMs)+' · '+p.title)));if(!d.programs.length)guide.append(E('p',{class:'field-hint'},'Channel linked. No upcoming programmes are listed today.'));}catch(e){if(seq===guideSequence&&guide.isConnected)guide.replaceChildren(E('p',{class:'field-hint'},e.message));}}
 formValues().jioChannelId.addEventListener('change',e=>{if(e.target.value)preview(e.target.value);else{guideSequence++;guide.replaceChildren();}});
 if(c?.jioChannelId)preview(c.jioChannelId);
}
async function deleteChannel(c){if(!confirm(`Delete ${c.name}?`))return;try{await api(area()+'/channels/'+c.id,{method:'DELETE'});await loadState();toast('Channel deleted');}catch(e){error(e.message);}}
async function reviewChannel(c){
 try{const d=await api('/admin/channels/'+c.id+'/review');showDialog('Review '+d.name,'ADMIN LINK REVIEW',[
 inputField('Owner','reviewOwner',d.ownerUserId?userName(d.ownerUserId):'Administrator / shared channel',{span:true,readOnly:true}),
 inputField('Stream URL','reviewUrl',d.streamUrl,{span:true,readOnly:true}),
 inputField('Stream headers','reviewHeaders',JSON.stringify(d.headers,null,2),{span:true,multiline:true,readOnly:true}),
 E('p',{class:'field-hint span-2'},'This view is available only to the administrator. Other users cannot inspect this link.')],null);}
 catch(e){error(e.message);}
}
function openKey(pId,uId){if(!data.users.some(u=>u.enabled)){toast('Add an active user first');return openUser();}if(!data.plugins.some(p=>p.enabled)){toast('Create an active plugin first');return openPlugin();}showDialog('Issue an access key','USERS & ACCESS',[selectField('Plugin','pluginId',data.plugins.filter(p=>p.enabled).map(p=>[p.id,p.name]),pId||data.plugins.find(p=>p.enabled).id,true),selectField('User','userId',data.users.filter(u=>u.enabled).map(u=>[u.id,u.name]),uId||data.users.find(u=>u.enabled).id,true),E('p',{class:'field-hint span-2'},'This key belongs to this user and plugin. It grants shared channels plus channels assigned to the user.')],async f=>{const d=await api('/admin/keys',{method:'POST',body:{pluginId:f.pluginId.value,userId:f.userId.value}});await loadState();showIssuedKey(d);return false;},'Generate access key');}
function showIssuedKey(d){const p=data.plugins.find(p=>p.id===d.pluginId);const tokenInput=E('input',{type:'password',readOnly:true,autocomplete:'off',value:d.key,'aria-label':'New access key'});showDialog('Your access key is ready','SHOWN ONCE',[E('div',{class:'one-time span-2'},E('strong',{},'Save this before closing'),E('p',{class:'field-hint'},`Give ${userName(d.userId)} this plugin URL and key. The full key cannot be retrieved later.`),E('label',{},'Plugin URL',E('input',{readOnly:true,value:pluginUrl(p)})),button('Copy plugin URL',()=>copy(pluginUrl(p))),E('label',{},'Access key',tokenInput),button('Copy access key',()=>copy(tokenInput.value),'primary'))],null);$('#editor-form .close-dialog.secondary').textContent='Done';}
function openUserKeys(user){const keys=data.keys.filter(k=>k.user_id===user.id);const nodes=keys.map(k=>E('div',{class:'access-key-row span-2'},E('div',{},E('strong',{},pluginName(k.plugin_id)),E('p',{},E('code',{},k.key_prefix+'…'))),badge(k.enabled?'Active':'Revoked',k.enabled?'active':'disabled'),k.enabled?button('Revoke',async()=>{if(!confirm('Revoke this access key? The user will lose access through it.'))return;try{await api('/admin/keys/'+k.id,{method:'PATCH',body:{enabled:false}});await loadState();closeDialog();openUserKeys(user);}catch(e){$('#dialog-error').textContent=e.message;}},'danger-button'):null));showDialog(user.name+' · access keys','USERS & ACCESS',[...nodes,...(!keys.length?[E('p',{class:'field-hint span-2'},'No keys issued yet.')]:[]),button('Issue a new key',()=>{closeDialog();openKey(undefined,user.id);},'primary span-2')],null);}
$('#primary-action').addEventListener('click',()=>view==='channels'?openChannel():view==='plugins'?openPlugin():openUser());
document.querySelectorAll('[data-view]').forEach(n=>n.addEventListener('click',()=>{view=n.dataset.view;search='';render();}));
document.querySelectorAll('.close-dialog').forEach(n=>n.addEventListener('click',closeDialog));
$('#editor').addEventListener('cancel',()=>{submitHandler=null;$('#editor-form').reset();$('#dialog-fields').replaceChildren();});
$('#editor-form').addEventListener('submit',async e=>{e.preventDefault();if(!submitHandler)return;const save=submitHandler;$('#dialog-error').textContent='';$('#dialog-submit').disabled=true;try{const result=await save(formValues());if(result!==false){closeDialog();await loadState();}}catch(err){$('#dialog-error').textContent=err.message;}finally{$('#dialog-submit').disabled=false;}});
document.querySelectorAll('[data-sign-out]').forEach(n=>n.addEventListener('click',async()=>{try{await api(area()+'/logout',{method:'POST',body:{}});}finally{showLogin();data={plugins:[],users:[],channels:[],keys:[]};}}));
function authMode(kind){
 $('#account-help').hidden=adminPage;
 kind=adminPage?'admin':'user';
 role=kind;setupToken='';
 $('#email-label').hidden=false;$('#login-email').required=true;$('#confirm-label').hidden=true;$('#confirm-password').required=false;$('#login-password').minLength=0;$('#login-password').autocomplete='current-password';
 $('#auth-title').textContent=kind==='admin'?'Admin sign in.':'Sign in.';
 $('#auth-description').textContent=kind==='admin'?'Manage channels and users.':'Use your account ID and password.';
 $('#email-label').firstChild.textContent=kind==='admin'?'Admin email':'Your account ID';
 $('#login-email').type=kind==='admin'?'email':'text';$('#login-email').placeholder=kind==='admin'?'you@example.com':'JTV-…';
 $('#login-email').value='';$('#login-password').value='';$('#auth-error').textContent='';
 $('#login-button').textContent='Sign in';
 $('#service-status').textContent=kind==='admin'?'Administrator access only.':'New here? Open Custom channels in the app and create your account.';
}
$('#auth-form').addEventListener('submit',async e=>{e.preventDefault();$('#auth-error').textContent='';$('#login-button').disabled=true;try{
 if(setupToken&&$('#login-password').value!==$('#confirm-password').value)throw new Error('The passwords do not match.');
 const kind=role;
 const result=await api(setupToken?'/admin/setup':area()+'/login',{method:'POST',body:setupToken?{setupToken,password:$('#login-password').value}:role==='admin'?{email:$('#login-email').value,password:$('#login-password').value}:{id:$('#login-email').value,password:$('#login-password').value}});
 setupToken='';$('#login-password').value='';$('#confirm-password').value='';await enter(result,kind);
 }catch(err){$('#auth-error').textContent=err.message;}finally{$('#login-button').disabled=false;}});
async function start(){try{
 if(setupToken&&!adminPage)return;
 document.title=adminPage?'JTV · Admin portal':'JTV · My channels';
 $('.brand').href=adminPage?'/admin':'/';
 if(!setupToken)authMode(adminPage?'admin':'user');
 const status=await api('/status');
 if(setupToken&&!status.initialized){
 role='admin';$('#auth-title').textContent='Make it yours.';$('#auth-description').textContent='Set a password for the approved administrator account.';
 $('#email-label').hidden=true;$('#login-email').required=false;$('#confirm-label').hidden=false;$('#confirm-password').required=true;
 $('#login-password').minLength=12;$('#login-password').autocomplete='new-password';$('#login-button').textContent='Create admin password';
 }else{
 authMode(adminPage?'admin':'user');
 if(!adminPage){try{const recovered=sessionStorage.getItem('recoveredAccountId');if(/^JTV-[A-F0-9]{12}$/.test(recovered||''))$('#login-email').value=recovered;sessionStorage.removeItem('recoveredAccountId');}catch{}}
 try{const session=await api(adminPage?'/admin/session':'/account/session');await enter(session,adminPage?'admin':'user');}catch{}
 }
 }catch{$('#service-status').textContent='The service is unavailable. Please retry in a moment.';}}
start();
