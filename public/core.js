'use strict';
const HubCore=(()=>{
 const norm=s=>String(s).normalize('NFC').toLowerCase().replace(/[’‘]/g,"'").replace(/…/g,'...').replace(/\s+/g,' ').trim();
 const search=s=>norm(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/œ/g,'oe');
 const stem=s=>norm(s).replace(/^(?:(?:le|la|les|un|une|des)\s+|l')/,'');
 const family=p=>p.startsWith('n')?'n':p.split('.')[0];
 const clone=o=>JSON.parse(JSON.stringify(o));
 const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
 const union=(a,b,key=x=>JSON.stringify(x))=>[...new Map([...a,...b].map(x=>[key(x),x])).values()];
 const safeObj=o=>o&&typeof o==='object'&&!Array.isArray(o);
 function fail(m){throw Error(m)}
 function str(v,label,max=20000,empty=false){if(typeof v!=='string'||v.length>max||(!empty&&!v.trim()))fail(label+' 需要有效文本（最多 '+max+' 字符）');return v}
 function array(v,label,max=20000){if(!Array.isArray(v)||v.length>max)fail(label+' 必须为数组且不超过 '+max+' 项');return v}
 function id(v,label){str(v,label,160);if(['__proto__','prototype','constructor'].includes(v))fail(label+' 无效');return v}
 function number(v,label,min,max){if(typeof v!=='number'||!Number.isFinite(v)||v<min||v>max)fail(label+' 数值无效');return v}
 function clean(p){
  if(!safeObj(p)||p.format!=='french-learning-hub'||p.version!==1)fail('文件格式不匹配：需要 french-learning-hub，version 1');
  const courses=array(p.courses,'courses',2000).map(c=>{
   if(!safeObj(c))fail('课程记录无效');
   const r={id:id(c.id,'课程 id'),label:str(c.label,'课程名称',200),date:str(c.date??'','日期',10,true),theme:str(c.theme,'主题',200),level:str(c.level,'等级',80),source:str(c.source??'','来源',1000,true),sourceText:str(c.sourceText??'','课程原文',60000,true),dateBasis:str(c.dateBasis??'导入时提供','日期说明',300),targetCount:c.targetCount??0,day:c.day??null,wordIds:array(c.wordIds??[],'wordIds').map(v=>id(v,'wordId')),grammarId:id(c.grammarId,'grammarId')};
   if(r.date&&(!/^\d{4}-\d{2}-\d{2}$/.test(r.date)||isNaN(Date.parse(r.date))||new Date(r.date+'T00:00:00Z').toISOString().slice(0,10)!==r.date))fail('课程日期不合法');
   if(r.day!==null){number(r.day,'Day',1,9999);if(!Number.isInteger(r.day))fail('Day 必须是整数')}
   number(r.targetCount,'目标词数',0,20000);return r;
  });
  const words=array(p.words,'words').map(w=>{
   if(!safeObj(w))fail('词条无效');
   return {id:id(w.id,'词条 id'),term:str(w.term,'法语词条',200),lemma:str(w.lemma,'词元',200),pos:str(w.pos,'词性',50),meanings:array(w.meanings,'meanings',100).map(s=>str(s,'释义',500)),aliases:array(w.aliases??[],'aliases',100).map(s=>str(s,'词形',200)),ipa:str(w.ipa??'','IPA',200,true),ipaNote:str(w.ipaNote??'导入者提供；请核实读音。','IPA 说明',500,true),occurrences:array(w.occurrences,'词条来源',2000).map(o=>({courseId:id(o.courseId,'来源课程 id'),term:str(o.term??w.term,'来源词形',200),meaning:str(o.meaning,'来源释义',500),example:str(o.example??'','例句',3000,true),translation:str(o.translation??'','例句翻译',3000,true)}))};
  });
  const grammar=array(p.grammar,'grammar',2000).map(g=>{
   if(!safeObj(g))fail('语法记录无效');
   return {id:id(g.id,'语法 id'),title:str(g.title,'语法标题',200),zh:str(g.zh,'语法中文标题',200),summary:str(g.summary,'语法摘要',5000),courseIds:array(g.courseIds,'语法课程',2000).map(s=>id(s,'courseId')),lessons:array(g.lessons,'语法正文',2000).map(l=>({courseId:id(l.courseId,'courseId'),content:str(l.content,'语法正文',60000)}))};
  });
  for(const [label,rows] of [['课程',courses],['词条',words],['语法',grammar]])if(new Set(rows.map(r=>r.id)).size!==rows.length)fail(label+' id 在文件内重复；请先修正');
  for(const w of words)if(!w.meanings.length||!w.occurrences.length)fail('每个词条必须有释义及课程来源');
  for(const g of grammar)if(!g.courseIds.length||!g.lessons.length)fail('每个语法必须有课程来源及正文');
  const progress=Object.create(null);
  if(p.progress!==undefined){if(!safeObj(p.progress))fail('progress 必须是对象');for(const [key,v] of Object.entries(p.progress)){
   id(key,'进度 id');if(!safeObj(v))fail('进度记录无效');const r={};
   for(const [name,range] of Object.entries({reviews:[0,1e7],reps:[0,1e7],interval:[0,36500],due:[0,8.64e15],ease:[1.3,5],lastReviewed:[0,8.64e15],updatedAt:[0,8.64e15]})){r[name]=v[name]??(name==='ease'?2.5:0);number(r[name],name,...range)}
   if(v.favorite!==undefined&&typeof v.favorite!=='boolean')fail('favorite 必须是布尔值');r.favorite=!!v.favorite;progress[key]=r;
  }}
  const settings={rate:0.85,sentenceRate:1,voice:'',sessionSize:10,direction:'zh-fr',reviewType:'all'};
  if(p.settings?.sentenceRate!==undefined)settings.sentenceRate=number(p.settings.sentenceRate,'例句语速',0.5,1.25);
  if(p.settings){if(!safeObj(p.settings))fail('settings 无效');settings.rate=number(p.settings.rate??0.85,'语速',0.5,1.25);settings.voice=str(p.settings.voice??'','voice',500,true);settings.sessionSize=number(p.settings.sessionSize??10,'每轮数量',1,50);if(!Number.isInteger(settings.sessionSize))fail('每轮数量应为整数');if(['zh-fr','fr-zh'].includes(p.settings.direction))settings.direction=p.settings.direction;if(['all','words','grammar','favorites'].includes(p.settings.reviewType))settings.reviewType=p.settings.reviewType}
  return {format:p.format,version:1,kind:p.kind??'courses',courses,words,grammar,progress,settings};
 }
 const emptyProgress=()=>({favorite:false,reviews:0,reps:0,interval:0,due:0,ease:2.5,lastReviewed:0,updatedAt:0});
 function schedule(prev,rating,now=Date.now()){
  if(!['again','hard','good','easy'].includes(rating))fail('未知评分');
  const p={...emptyProgress(),...prev};let interval;
  if(rating==='again'){interval=10/1440;p.reps=0;p.ease=Math.max(1.3,p.ease-0.2)}
  if(rating==='hard'){interval=p.reviews?Math.max(1,Math.round(p.interval*1.2)):1;p.ease=Math.max(1.3,p.ease-0.15);p.reps+=1}
  if(rating==='good'){interval=p.reps===0?1:p.reps===1?3:Math.max(1,Math.round(p.interval*p.ease));p.reps+=1}
  if(rating==='easy'){interval=p.reps===0?4:Math.max(4,Math.round(p.interval*(p.ease+0.15)*1.3));p.ease=Math.min(5,p.ease+0.15);p.reps+=1}
  p.interval=Math.min(36500,interval);p.due=now+Math.round(p.interval*86400000);p.reviews+=1;p.lastReviewed=now;p.updatedAt=now;return p;
 }
 const wordKeys=w=>union([stem(w.lemma),...w.term.split('/').map(stem)],w.aliases.map(stem)).map(k=>k+'|'+family(w.pos));
 function merge(base,input,options={}){
  const incoming=clean(input),out=clone(base);out.progress??={};out.settings??={};
  const availableCourses=new Set([...out.courses,...incoming.courses].map(c=>c.id)), availableWords=new Set([...out.words,...incoming.words].map(w=>w.id)), availableGrammar=new Set([...out.grammar,...incoming.grammar].map(g=>g.id));
  for(const c of incoming.courses)if(c.wordIds.some(i=>!availableWords.has(i))||!availableGrammar.has(c.grammarId))fail('导入课程引用不存在：'+c.label);
  for(const w of incoming.words)if(w.occurrences.some(o=>!availableCourses.has(o.courseId)))fail('导入词条来源课程缺失：'+w.term);
  for(const g of incoming.grammar)if([...g.courseIds,...g.lessons.map(l=>l.courseId)].some(i=>!availableCourses.has(i)))fail('导入语法来源课程缺失：'+g.title);
  const report={coursesAdded:0,wordsAdded:0,grammarAdded:0,wordsMerged:0,grammarMerged:0,changed:0,progressMerged:0};
  const courseMap=new Map(out.courses.map(c=>[c.id,c]));
  const wordMap=new Map(out.words.map(w=>[w.id,w]));const keys=new Map();for(const w of out.words)for(const k of wordKeys(w))keys.set(k,w.id);
  const remap=new Map();
  for(const w0 of incoming.words){const w=clone(w0);let found=wordKeys(w).map(k=>keys.get(k)).filter(Boolean);found=[...new Set(found)];if(found.length>1)fail('词形关联到多个已有词条：'+w.term+'。请先核对 aliases');let existing=found.length?wordMap.get(found[0]):undefined;
   if(wordMap.has(w.id)&&existing?.id!==w.id)fail('词条 id 与已有内容冲突：'+w.id);
   if(existing){remap.set(w.id,existing.id);const before=JSON.stringify(existing);existing.aliases=union(existing.aliases,[...w.aliases,w.lemma,w.term]);existing.meanings=union(existing.meanings,w.meanings);existing.occurrences=union(existing.occurrences,w.occurrences);if(!existing.ipa||options.preferIncoming){existing.ipa=w.ipa||existing.ipa;existing.ipaNote=w.ipa?w.ipaNote:existing.ipaNote}if(options.preferIncoming){existing.term=w.term;existing.pos=w.pos}report.wordsMerged++;if(before!==JSON.stringify(existing))report.changed++;for(const k of wordKeys(existing))keys.set(k,existing.id)
   }else{wordMap.set(w.id,w);out.words.push(w);remap.set(w.id,w.id);report.wordsAdded++;for(const k of wordKeys(w))keys.set(k,w.id)}
  }
  const gmap=new Map(out.grammar.map(g=>[g.id,g]));const gtitles=new Map(out.grammar.map(g=>[norm(g.title),g.id]));const gremap=new Map();
  for(const g0 of incoming.grammar){let g=clone(g0);let existing=gmap.get(g.id)||gmap.get(gtitles.get(norm(g.title)));if(existing){if(gmap.has(g.id)&&norm(existing.title)!==norm(g.title)&&!options.preferIncoming)fail('语法 id 对应的标题不同；核对后再选择采用导入内容');gremap.set(g.id,existing.id);const before=JSON.stringify(existing);existing.courseIds=union(existing.courseIds,g.courseIds);existing.lessons=union(existing.lessons,g.lessons);if(options.preferIncoming){existing.summary=g.summary;existing.title=g.title;existing.zh=g.zh}report.grammarMerged++;if(before!==JSON.stringify(existing))report.changed++}else{gmap.set(g.id,g);gtitles.set(norm(g.title),g.id);out.grammar.push(g);gremap.set(g.id,g.id);report.grammarAdded++}}
  for(const c0 of incoming.courses){let c=clone(c0);c.wordIds=c.wordIds.map(i=>remap.get(i)||i);c.grammarId=gremap.get(c.grammarId)||c.grammarId;const existing=courseMap.get(c.id);if(existing){if(options.preferIncoming){if(!eq(existing,c)){Object.assign(existing,c);report.changed++}}else{existing.wordIds=union(existing.wordIds,c.wordIds);if(!existing.sourceText&&c.sourceText)existing.sourceText=c.sourceText}}else{out.courses.push(c);courseMap.set(c.id,c);report.coursesAdded++}}
  const courseIds=new Set(out.courses.map(c=>c.id)),wordIds=new Set(out.words.map(w=>w.id)),grammarIds=new Set(out.grammar.map(g=>g.id));
  for(const c of out.courses){if(c.wordIds.some(i=>!wordIds.has(i))||!grammarIds.has(c.grammarId))fail('课程引用了不存在的词条或语法：'+c.label)}
  for(const w of out.words)if(w.occurrences.some(o=>!courseIds.has(o.courseId)))fail('词条来源课程缺失：'+w.term);
  for(const g of out.grammar)if([...g.courseIds,...g.lessons.map(l=>l.courseId)].some(i=>!courseIds.has(i)))fail('语法来源课程缺失：'+g.title);
  if(options.progress){for(const [key,p]of Object.entries(incoming.progress)){const k=remap.get(key)||gremap.get(key)||key;if(!wordIds.has(k)&&!grammarIds.has(k))fail('进度对应的卡片不存在：'+key);if(!out.progress[k]||p.updatedAt>out.progress[k].updatedAt){out.progress[k]=p;report.progressMerged++}}out.settings={...out.settings,...incoming.settings}}
  return {data:out,report};
 }
 return {norm,search,stem,clone,clean,merge,schedule,emptyProgress,wordKeys};
})();
if(typeof module!=='undefined')module.exports=HubCore;
export default HubCore;
