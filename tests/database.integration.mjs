import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {canonical,toPackage} from '../lib/content.mjs';
import {candidate} from './fixtures.mjs';
import {progressApi} from '../lib/progress-api.mjs';
import H from '../public/core.js';
const db=new PGlite();
await db.exec('create role anon; create role authenticated; create role service_role bypassrls;');
await db.exec(await readFile(new URL('../supabase/migrations/001_initial.sql',import.meta.url),'utf8'));
const seed=JSON.parse(await readFile(new URL('../public/data/history.json',import.meta.url),'utf8'));
const owner='11111111-1111-4111-8111-111111111111',other='22222222-2222-4222-8222-222222222222';
const rpc=async(name,args=[],types=[])=> (await db.query(`select ${name}(${args.map((_,i)=>'$'+(i+1)+(types[i]?'::'+types[i]:'')).join(',')}) as value`,args)).rows[0].value;
test('PostgreSQL schema: deduplication, leases, atomic commits, permissions and source versions',async t=>{
 await t.test('fresh database rejects generation before seed',async()=>{await assert.rejects(rpc('claim_generation',['2020-01-07',owner]));});
 await t.test('history import is complete and idempotent',async()=>{assert.equal((await rpc('import_history',[seed,'source-sha'])).status,'imported');assert.equal((await rpc('import_history',[seed,'source-sha'])).status,'already_imported');assert.equal((await db.query('select count(*)::int as n from lessons')).rows[0].n,38);assert.deepEqual((await rpc('library_packages')).packages[0],seed);});
 await t.test('SQL normalization matches runtime on all history aliases',async()=>{for(const s of ['  L’ÉCOLE ','la   pièce d’identité','rendez‑vous','e\u0301cole',...seed.words.flatMap(w=>[w.lemma,w.term,...w.aliases])])assert.equal(await rpc('fh_normalize',[s]),canonical(s),s);});
 await t.test('anonymous callers cannot read or mutate private tables or RPCs',async()=>{await db.exec('set role anon');await assert.rejects(rpc('library_packages'));await assert.rejects(db.query('select * from lexemes'));await assert.rejects(rpc('claim_generation',['2020-01-07',owner]));await db.exec('reset role');assert.equal((await db.query("select count(*)::int as n from pg_tables where schemaname='public' and rowsecurity")).rows[0].n,7);});
 await t.test('lease blocks second owner and wrong owner cannot publish',async()=>{assert.equal((await rpc('claim_generation',['2020-01-07',owner])).status,'claimed');assert.equal((await rpc('claim_generation',['2020-01-07',other])).status,'busy');await assert.rejects(rpc('commit_generated',['2020-01-07',other,toPackage(candidate(),39,'2020-01-07'),'hash']));});
  await t.test('a recovered historical date is never generated again',async()=>{assert.equal((await rpc('claim_generation',['2026-11-07',owner])).status,'already_in_history');});
 await t.test('15+1 invariant, duplicates roll back entire lesson',async()=>{let p=toPackage(candidate(),39,'2020-01-07');p.words.pop();await assert.rejects(rpc('commit_generated',['2020-01-07',owner,p,'hash']));p=toPackage(candidate(),39,'2020-01-07');p.words[14].lemma='livre';await assert.rejects(rpc('commit_generated',['2020-01-07',owner,p,'hash']));assert.equal((await db.query('select count(*)::int as n from content_versions')).rows[0].n,1);assert.equal((await db.query("select count(*)::int as n from lexemes where lemma like 'test-vocab%'")).rows[0].n,0);});
 await t.test('alias collision is rejected even with a different lemma',async()=>{const p=toPackage(candidate(),39,'2020-01-07');p.words[0].aliases=['la maison'];await assert.rejects(rpc('commit_generated',['2020-01-07',owner,p,'hash']));});
 await t.test('complete publication assigns day and replay is a no-op',async()=>{const p=toPackage(candidate(),500,'2020-01-07');const r=await rpc('commit_generated',['2020-01-07',owner,p,'hash']);assert.equal(r.status,'complete');assert.equal(r.day,39);assert.equal((await rpc('claim_generation',['2020-01-07',other])).status,'already_complete');assert.equal((await rpc('commit_generated',['2020-01-07',owner,p,'hash'])).status,'already_complete');assert.equal((await db.query("select count(*)::int as n from lesson_words where lesson_id='auto-2020-01-07'")).rows[0].n,15);assert.equal((await rpc('library_packages')).packages.length,2);});
 await t.test('service role has explicit access',async()=>{await db.exec('set role service_role');assert.equal((await rpc('generation_context')).next_day,40);await db.exec('reset role');});
  await t.test('expired and failed leases can be reclaimed',async()=>{await rpc('claim_generation',['2020-01-09',owner]);await db.query("update generation_runs set lease_until=now()-interval '1 minute' where lesson_date='2020-01-09'");assert.equal((await rpc('claim_generation',['2020-01-09',other])).status,'claimed');await rpc('fail_generation',['2020-01-09',other]);assert.equal((await rpc('claim_generation',['2020-01-09',owner])).status,'claimed');});
 await t.test('two devices sync through the private API without stale overwrite',async()=>{
  await db.exec(await readFile(new URL('../supabase/migrations/002_progress_sync.sql',import.meta.url),'utf8'));
  for(const role of ['anon','authenticated']){
   await db.exec('set role '+role);
   await assert.rejects(rpc('merge_personal_progress',[{}]));
   await assert.rejects(db.query('select * from personal_progress'));
   await db.exec('reset role');
  }
  const code='a'.repeat(64);
  const env={PROGRESS_SYNC_CODE:code,SUPABASE_URL:'https://example.test',SUPABASE_SERVICE_ROLE_KEY:'test',APP_ORIGIN:'https://hub.example'};
  const request=(progress,key=code,origin=env.APP_ORIGIN)=>progressApi({
   method:'POST',headers:{authorization:'Bearer '+key,'content-type':'application/json',origin},body:{progress}
  },null,env,{rpc:(name,args)=>rpc(name,[args.p_progress],['jsonb'])},(_,status,body)=>({status,body}));
  await db.exec('set role service_role');
  assert.equal((await request({},'b'.repeat(64))).status,401);
  assert.equal((await request({},code,'https://different.example')).status,403);
  assert.equal((await request({card:{updatedAt:Date.now()+3600_000}})).status,400);
  const original={...H.emptyProgress(),favorite:true,updatedAt:100};
  const newer=H.schedule({...original,favorite:false},'good',200);
  assert.equal((await request({card:original})).status,200);
  assert.deepEqual((await request({})).body.progress.card,original);
  assert.deepEqual((await request({card:newer})).body.progress.card,newer);
  assert.deepEqual((await request({card:original})).body.progress.card,newer);
  assert.equal((await request({other:{...original,updatedAt:300}})).body.progress.card.updatedAt,200);
  await db.exec('reset role');
 });
 await db.close();
});
