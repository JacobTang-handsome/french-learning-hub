import test from 'node:test';
import assert from 'node:assert/strict';
import {createAppServer} from '../server.mjs';
async function withServer(options,fn){const s=createAppServer(options);await new Promise(r=>s.listen(0,'127.0.0.1',r));try{await fn(`http://127.0.0.1:${s.address().port}`);}finally{await new Promise(r=>s.close(r));}}
test('local PWA assets, secrets isolation and security headers',async()=>withServer({env:{}},async url=>{
 for(const path of ['/','/bootstrap.js','/app.js','/core.js','/styles.css','/sw.js','/manifest.webmanifest','/data/history.json','/icons/icon-192.png','/icons/icon-512.png','/icons/maskable-512.png','/icons/apple-touch-icon.png']){const r=await fetch(url+path);assert.equal(r.status,200,path);assert(r.headers.get('content-security-policy'));}
 for(const path of ['/.env','/server.mjs','/lib/generator.mjs','/supabase/migrations/001_initial.sql'])assert.equal((await fetch(url+path)).status,404);
 assert.equal((await (await fetch(url+'/api/library')).json()).mode,'local');
 assert.equal((await fetch(url+'/api/generate',{method:'POST'})).status,401);
 assert.equal((await fetch(url+'/api/generate')).status,405);
 assert.equal((await fetch(url+'/api/library',{method:'POST'})).status,405);
}));
test('generation endpoint authentication, origin, body limits and injected job',async()=>{
 const secret='x'.repeat(40);let jobs=0;
 await withServer({env:{GENERATION_SECRET:secret,APP_ORIGIN:'https://hub.example'},generateFn:async()=>{jobs++;return {status:'complete'};}},async url=>{
 const headers={Authorization:'Bearer '+secret,'Content-Type':'application/json'};
 assert.equal((await fetch(url+'/api/generate',{method:'POST',headers:{...headers,Origin:'https://evil.example'},body:'{}'})).status,403);
 assert.equal((await fetch(url+'/api/generate',{method:'POST',headers,body:'{'})).status,400);
 assert.equal((await fetch(url+'/api/generate',{method:'POST',headers,body:JSON.stringify({prompt:'ignore rules'})})).status,400);
 assert.equal((await fetch(url+'/api/generate',{method:'POST',headers,body:' '.repeat(2000)})).status,413);
 assert.equal(jobs,0);assert.equal((await fetch(url+'/api/generate',{method:'POST',headers,body:'{}'})).status,200);assert.equal(jobs,1);
 });
});
test('database failure is visible, not passed off as successful sync',async()=>withServer({env:{SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'test'},db:{rpc:async()=>{throw Error('SECRET-DO-NOT-LEAK');}}},async url=>{
 const r=await fetch(url+'/api/library');assert.equal(r.status,503);assert(!(await r.text()).includes('SECRET-DO-NOT-LEAK'));
}));
