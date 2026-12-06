import {parsePlaylist,streamUrl} from './playlist.js';
const $=s=>document.querySelector(s),video=$('#preview-video');
let hls,controller,run=0,source,entries=[],startedTimer;
const say=(text,error=false)=>{$('#player-status').textContent=text;$('#player-status').classList.toggle('error',error);};
function stop(){run++;clearTimeout(startedTimer);controller?.abort();controller=null;hls?.destroy();hls=null;video.pause();video.removeAttribute('src');video.load();}
function headersForBrowser(headers){
  const usable={};let omitted=false;
  for(const [key,value] of Object.entries(headers||{})) {
    if(/^(cookie|cookie2|referer|origin|host|user-agent|connection|content-length|accept-encoding|sec-.*|proxy-.*)$/i.test(key)){omitted=true;continue;}
    usable[key]=value;
  }
  $('#player-warning').textContent=omitted?'This stream uses headers that browsers cannot set. Preview may fail even if the app can play it.':'';
  return usable;
}
async function readPlaylist(response){
  if(!response.ok)throw new Error(`Source returned HTTP ${response.status}.`);
  const reader=response.body.getReader();let size=0;const chunks=[];
  try {while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>2*1024*1024)throw new Error('Playlist is too large to preview (maximum 2 MB).');chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  const result=new Uint8Array(size);let offset=0;for(const part of chunks){result.set(part,offset);offset+=part.length;}
  return new TextDecoder().decode(result);
}
async function load(url,depth=0){
  stop();const current=run;controller=new AbortController();say('Loading stream…');
  try {
    if(depth>3)throw new Error('This playlist contains too many nested playlists.');
    url=streamUrl(url,location.href);
    const headers=headersForBrowser(source.headers);
    const timeout=setTimeout(()=>controller?.abort(),15000);
    let response,text;
    try{response=await fetch(url,{headers,credentials:'omit',referrerPolicy:'no-referrer',signal:controller.signal});text=await readPlaylist(response);}
    finally{clearTimeout(timeout);}
    if(current!==run)return;
    const playlist=parsePlaylist(text,response.url||url);
    if(!playlist.hls){
      entries=playlist.entries;const select=$('#playlist-channel');select.replaceChildren(...entries.map((entry,i)=>{const o=document.createElement('option');o.value=i;o.textContent=entry.name;return o;}));
      $('#playlist-picker').hidden=false;say(`Playlist loaded · ${entries.length} streams`);
      return load(entries[0].url,depth+1);
    }
    if(window.Hls?.isSupported()){
      hls=new window.Hls({enableWorker:false,manifestLoadingTimeOut:15000,levelLoadingTimeOut:15000,fragLoadingTimeOut:20000,
        xhrSetup(xhr){xhr.withCredentials=false;for(const [key,value] of Object.entries(headers))xhr.setRequestHeader(key,value);}});
      hls.on(window.Hls.Events.ERROR,(_,data)=>{if(current!==run||!data.fatal)return;const reason=data.type===window.Hls.ErrorTypes.NETWORK_ERROR?'The source blocked or failed a media request. Check HTTPS, CORS, access headers, or link expiry.':'This browser could not decode the stream. Its codecs or encryption may be unsupported.';stop();say(reason,true);});
      hls.on(window.Hls.Events.MANIFEST_PARSED,()=>{if(current===run)video.play().catch(()=>say('Stream loaded. Press Play to start.'));});
      hls.loadSource(response.url||url);hls.attachMedia(video);
    }else if(video.canPlayType('application/vnd.apple.mpegurl')){
      if(Object.keys(headers).length)throw new Error('This browser cannot attach custom headers to native HLS playback. Try a browser with HLS.js support or use the app.');
      video.src=response.url||url;video.play().catch(()=>say('Stream loaded. Press Play to start.'));
    }else throw new Error('HLS playback is not supported by this browser.');
    startedTimer=setTimeout(()=>{if(current===run && video.readyState<2)say('Still waiting for video. The source may be slow, blocked, expired, or incompatible with this browser.',true);},25000);
  }catch(error){if(current!==run)return;stop();say(error.name==='AbortError'?'The stream request timed out. Try again.':error instanceof TypeError?'Browser could not reach the source. Check HTTPS, CORS, network access, or the stream link.':error.message,true);}
}
video.addEventListener('playing',()=>{clearTimeout(startedTimer);say('Playing · stream works in this browser');});
video.addEventListener('waiting',()=>{if(video.currentSrc)say('Buffering…');});
video.addEventListener('error',()=>{if(video.getAttribute('src')){stop();say('Video playback failed. The source or media format may be unsupported.',true);}});
$('#playlist-channel').addEventListener('change',e=>{const item=entries[Number(e.target.value)];if(item)load(item.url);});
$('#stop-player').addEventListener('click',()=>{stop();say('Stopped');});
$('#retry-player').addEventListener('click',()=>{if(source)load(entries.length?entries[Number($('#playlist-channel').value)]?.url||source.url:source.url);});
window.addEventListener('pagehide',stop);
async function start(){
  try{
    const params=new URLSearchParams(location.search),id=params.get('channel');
    if(!/^[a-f0-9-]{36}$/i.test(id||''))throw new Error('Choose a channel from the channel list.');
    const response=await fetch(`/api/${params.get('mode')==='admin'?'admin':'account'}/channels/${id}/preview`,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:'{}'});
    const data=await response.json();if(!response.ok)throw new Error(response.status===401?'Sign in to preview this channel.':data.error||'Channel access denied.');
    source=data;$('#player-title').textContent=data.name||'Stream preview';
    if(data.format==='dash')throw new Error('This player supports HLS and M3U playlists. DASH playback is available in the Android app.');
    await load(source.url);
  }catch(error){say(error.message,true);}
}
start();
