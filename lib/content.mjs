import H from '../public/core.js';
export const PROMPT_VERSION = 'french-b1-v1';
export function canonical(s) {
  return s.normalize('NFC').toLowerCase().replace(/[’‘]/g, "'").replace(/[‐‑–—]/g, '-')
    .replace(/\s+/g, ' ').trim().replace(/^(?:(?:le|la|les|un|une|des)\s+|l')/, '');
}
export function aliases(w) { return [...new Set([w.lemma, ...w.term.split('/'), ...(w.aliases || [])].map(canonical))]; }
export function localDate(now = new Date()) { return new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit' }).format(now); }
export function validDate(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s)) && new Date(s+'T00:00:00Z').toISOString().slice(0,10) === s; }
export function scheduled(s) { return validDate(s) && [2,4,6].includes(new Date(s+'T00:00:00Z').getUTCDay()); }
const str = {type:'string'};
const obj = properties => ({type:'object', additionalProperties:false,properties,required:Object.keys(properties)});
export const lessonSchema = obj({
  theme:str, level:{type:'string',enum:['B1','B2']},
  grammar:obj({title:str,zh:str,summary:str,content:str}),
  words:{type:'array',minItems:15,maxItems:15,items:obj({term:str,lemma:str,pos:str,meaning:str,example:str,translation:str,aliases:{type:'array',items:str}})}
});
export function validateCandidate(c, existingAliases=[], existingGrammar=[]) {
  if (!c || typeof c!=='object' || !Array.isArray(c.words) || c.words.length!==15) throw Error('Candidate requires exactly 15 words');
  const check=(v,max)=>{if(typeof v!=='string'||!v.trim()||v.length>max)throw Error('Invalid candidate text');};
  check(c.theme,200); if(!['B1','B2'].includes(c.level))throw Error('Invalid CEFR level');
  for(const k of ['title','zh','summary','content'])check(c.grammar?.[k],k==='content'?20000:5000);
  if(existingGrammar.map(canonical).includes(canonical(c.grammar.title)))throw Error('Duplicate grammar topic');
  const used=new Set(existingAliases.map(canonical));
  for(const w of c.words){
    for(const k of ['term','lemma','pos','meaning','example','translation'])check(w[k],k==='example'||k==='translation'?3000:500);
    if(!Array.isArray(w.aliases)||w.aliases.length>12)throw Error('Invalid aliases');
    w.aliases.forEach(a=>check(a,200));
    const keys=aliases(w); if(keys.some(k=>!k||used.has(k)))throw Error('Duplicate vocabulary: '+w.lemma);
    keys.forEach(k=>used.add(k));
  }
  return c;
}
export function toPackage(c, day, date, metadata={}) {
  const cid=`auto-${date}`, gid=`g-auto-${date}`;
  const words=c.words.map((w,i)=>({id:`w-auto-${date}-${i+1}`,term:w.term,lemma:w.lemma,pos:w.pos,meanings:[w.meaning],aliases:w.aliases,ipa:'',ipaNote:'未人工核定，未生成音标。',occurrences:[{courseId:cid,term:w.term,meaning:w.meaning,example:w.example,translation:w.translation}]}));
  return {format:'french-learning-hub',version:1,kind:'courses',generatedAt:new Date().toISOString(),provenance:metadata,
    courses:[{id:cid,day,date,dateBasis:'Asia/Shanghai 自动生成日期',label:`Day ${day}`,theme:c.theme,level:c.level,source:'OpenAI API · '+(metadata.model||'configured model'),sourceText:JSON.stringify(c,null,2),targetCount:15,wordIds:words.map(w=>w.id),grammarId:gid}],words,
    grammar:[{id:gid,...c.grammar,courseIds:[cid],lessons:[{courseId:cid,content:c.grammar.content}]}]};
}
export function mergePackages(packages) {
  let data={format:'french-learning-hub',version:1,courses:[],words:[],grammar:[],progress:{},settings:{}};
  for(const p of packages) data=H.merge(data,p).data;
  return data;
}
