import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import H from '../public/core.js';
import {canonical,validateCandidate,toPackage,scheduled,localDate} from '../lib/content.mjs';
import {requestLesson,generate} from '../lib/generator.mjs';
import {candidate} from './fixtures.mjs';
const seed=JSON.parse(await readFile(new URL('../public/data/history.json',import.meta.url),'utf8'));
const base={format:'french-learning-hub',version:1,courses:[],words:[],grammar:[],progress:{}};
test('history coverage and full source evidence survive import',()=>{
 const d=H.merge(base,seed).data;assert.equal(d.words.length,531);assert.equal(d.courses.length,38);assert.equal(d.grammar.length,36);
 assert.deepEqual(seed.coverage.missingDays,[8,9]);assert.equal(d.courses.find(c=>c.day===38).date,'2026-11-07');assert(d.courses.every(c=>c.source&&c.sourceText));assert.equal(d.words.reduce((n,w)=>n+w.occurrences.length,0),570);
});
test('legacy backup and repeated import are lossless/idempotent',()=>{
 const d=H.merge(base,seed).data;const id=d.words[0].id;d.progress[id]=H.schedule({favorite:true},'good',1000);const backup=JSON.parse(JSON.stringify(d));
 const imported=H.merge(H.merge(base,seed).data,backup,{progress:true}).data;assert.deepEqual(imported.progress[id],d.progress[id]);assert.equal(imported.words.length,531);assert.equal(H.merge(imported,backup,{progress:true}).report.progressMerged,0);
});
test('malformed import, broken references and prototype keys are rejected',()=>{
 const bad=structuredClone(seed);bad.courses[0].wordIds=['missing'];assert.throws(()=>H.merge(base,bad));
 const poisoned=structuredClone(seed);poisoned.words[0].id='__proto__';assert.throws(()=>H.clean(poisoned));assert.throws(()=>H.clean({format:'other'}));
});
test('SRS lapse, growth, bounds and favorites',()=>{
 let p=H.schedule({favorite:true},'good',1000);assert.equal(p.interval,1);p=H.schedule(p,'good',2000);assert.equal(p.interval,3);p=H.schedule(p,'easy',3000);assert(p.interval>3);p=H.schedule(p,'again',4000);assert.equal(p.due,604000);assert.equal(p.reps,0);assert(p.favorite);assert.throws(()=>H.schedule(p,'wrong'));
});
test('canonical keys retain accents and handle articles, punctuation and Unicode',()=>{
 assert.equal(canonical('  L’ÉCOLE '),'école');assert.equal(canonical('la   pièce d’identité'),"pièce d'identité");assert.equal(canonical('rendez‑vous'),'rendez-vous');assert.equal(canonical('e\u0301cole'),'école');assert.notEqual(canonical('ou'),canonical('où'));
});
test('exactly 15 globally fresh terms; lemma and alias collisions rejected',()=>{
 validateCandidate(candidate());assert.throws(()=>validateCandidate(candidate(),['test-vocab-0']));const c=candidate();c.words[1].aliases=['le test-vocab-0'];assert.throws(()=>validateCandidate(c));c.words.pop();assert.throws(()=>validateCandidate(c));assert.throws(()=>validateCandidate(candidate(),[],['Test grammar concept']));
});
test('Shanghai boundary, weekly schedule and package compatibility',()=>{
 assert.equal(localDate(new Date('2026-11-09T16:00:00Z')),'2026-11-10');assert(scheduled('2026-11-10'));assert(!scheduled('2026-11-09'));assert(!scheduled('2026-02-31'));assert.equal(H.merge(base,toPackage(candidate(),39,'2026-11-10')).data.words.length,15);
});
test('OpenAI REST structured output parsed; incomplete and refusal rejected',async()=>{
 let sent;const env={OPENAI_API_KEY:'test-only',OPENAI_MODEL:'test-model'};
 const fetcher=async(url,init)=>{sent=JSON.parse(init.body);return Response.json({id:'response-test',status:'completed',model:'test-model',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(candidate())}]}]});};
 const r=await requestLesson(env,{aliases:['école'],grammar:['avoir']},fetcher);assert.equal(r.candidate.words.length,15);assert.equal(sent.store,false);assert.equal(sent.text.format.strict,true);
 for(const result of [{status:'incomplete'},{status:'completed',output:[{content:[{type:'refusal'}]}]}])await assert.rejects(requestLesson(env,{},async()=>Response.json(result)));
});
test('generator is idempotent, retries duplicate candidate and records failure',async()=>{
 const env={OPENAI_API_KEY:'test-only',OPENAI_MODEL:'test-model'},calls=[];let attempt=0;
 const db={rpc:async(name,body)=>{calls.push(name);if(name==='claim_generation')return {status:'claimed'};if(name==='generation_context')return {aliases:['old-word'],grammar:[],next_day:39};if(name==='commit_generated'){assert.equal(body.p_package.words.length,15);return {status:'complete'};}}};
 const fetcher=async()=>{const c=candidate();if(attempt++===0)c.words[0].lemma='old-word';return Response.json({status:'completed',id:'test',output:[{content:[{type:'output_text',text:JSON.stringify(c)}]}]});};
 const result=await generate({env,db,fetcher,date:'2026-11-07'});assert.equal(result.status,'complete');assert.equal(attempt,2);assert.equal(calls.filter(x=>x==='commit_generated').length,1);
 let spent=false;assert.equal((await generate({env,db:{rpc:async()=>({status:'already_complete'})},fetcher:()=>{spent=true;},date:'2026-11-07'})).status,'already_complete');assert.equal(spent,false);
 await assert.rejects(generate({env,db,fetcher:async()=>{throw Error('network failure');},date:'2026-11-07'}));assert.equal(calls.at(-1),'fail_generation');
});
