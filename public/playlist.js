export function streamUrl(value,base) {
  const url=new URL(value,base);
  if(url.protocol!=='https:' && !(url.protocol==='http:' && globalThis.location?.protocol==='http:'))
    throw new Error('Browser preview requires an HTTPS stream. HTTP links may still work in the Android app.');
  if(url.username||url.password)throw new Error('Links with embedded credentials cannot be previewed.');
  return url.href;
}
export function parsePlaylist(text,base) {
  text=text.replace(/^\uFEFF/,'').trim();
  if(!text.startsWith('#EXTM3U'))throw new Error('The source did not return an HLS or M3U playlist.');
  if(/^#EXT-X-/m.test(text))return {hls:true,entries:[]};
  let name='';const entries=[];
  for(const line of text.split(/\r?\n/).map(s=>s.trim())) {
    if(line.startsWith('#EXTINF:')) {name=line.slice(line.indexOf(',')+1).trim();continue;}
    if(!line||line.startsWith('#'))continue;
    try {entries.push({name:name||`Stream ${entries.length+1}`,url:streamUrl(line,base)});}catch{}
    name='';if(entries.length>=500)break;
  }
  if(!entries.length)throw new Error('No supported stream entries were found in this playlist.');
  return {hls:false,entries};
}
