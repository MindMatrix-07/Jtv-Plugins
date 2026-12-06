import test from 'node:test';
import assert from 'node:assert/strict';
import {createBackend} from '../server/backend.js';
import {fixture} from './fixture.mjs';
import {parsePlaylist,streamUrl} from '../public/playlist.js';
test('preview returns the owner source on demand but denies other users and unauthenticated callers',async()=>{
  const f=await fixture(),handle=createBackend({...f,jio:async()=>[]});
  async function call(path,token){const r=await handle(new Request('https://provider.test'+path,{method:'POST',headers:token?{Authorization:'Bearer '+token}:{}}));return {status:r.status,data:await r.json()};}
  const path='/account/channels/'+f.privateChannel.id+'/preview';
  const own=await call(path,'user-test-'+f.alice.auth_user_id);
  assert.equal(own.status,200);assert.equal(own.data.url,f.privateChannel.stream_url);assert.deepEqual(own.data.headers,f.privateChannel.stream_headers);
  assert.equal((await call(path,'user-test-'+f.bob.auth_user_id)).status,403);
  assert.equal((await call(path)).status,401);
  assert.equal((await call('/admin/channels/'+f.privateChannel.id+'/preview','user-test-'+f.alice.auth_user_id)).status,403);
  assert.equal((await call('/admin/channels/'+f.privateChannel.id+'/preview','admin-test-jwt')).status,200);
  f.alice.enabled=false;assert.equal((await call(path,'user-test-'+f.alice.auth_user_id)).status,403);
});
test('M3U parser distinguishes HLS and resolves safe playlist entries without executing metadata',()=>{
  assert.equal(parsePlaylist('#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\npart.ts','https://media.test/live/index.m3u8').hls,true);
  const parsed=parsePlaylist('\uFEFF#EXTM3U\n#EXTINF:-1,News <script>\nnews/index.m3u8\n#EXTINF:-1,Bad\njavascript:alert(1)\nhttps://cdn.test/movie.m3u8','https://media.test/list.m3u');
  assert.equal(parsed.entries.length,2);assert.equal(parsed.entries[0].name,'News <script>');assert.equal(parsed.entries[0].url,'https://media.test/news/index.m3u8');
  assert.throws(()=>streamUrl('http://media.test/a.m3u8','https://media.test/'),/HTTPS/);
  assert.throws(()=>parsePlaylist('<html>error</html>','https://media.test/'),/did not return/);
  assert.throws(()=>parsePlaylist('#EXTM3U\ndata:video/mp4,blah','https://media.test/'),/No supported/);
});
