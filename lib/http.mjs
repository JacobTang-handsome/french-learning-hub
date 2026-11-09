import {timingSafeEqual} from 'node:crypto';
import {Database} from './database.mjs';
import {generate} from './generator.mjs';
import {mergePackages} from './content.mjs';
import {progressApi} from './progress-api.mjs';
export const securityHeaders={
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'same-origin','X-Frame-Options':'DENY',
 'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; worker-src 'self'; manifest-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
 'Permissions-Policy':'camera=(), microphone=(), geolocation=()'
};
export function json(res,status,body){res.writeHead(status,{...securityHeaders,'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body));}
export function authorized(req,env){
 const secret=env.GENERATION_SECRET;if(!secret||secret.length<32)return false;
 const expected=Buffer.from('Bearer '+secret),actual=Buffer.from(req.headers.authorization||'');
 return actual.length===expected.length&&timingSafeEqual(actual,expected);
}
export async function api(req,res,{env=process.env,db,generateFn=generate}={}){
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/progress')return progressApi(req,res,env,db,json);
 if(path==='/api/health'){if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});return json(res,200,{ok:true,application:'french-learning-hub',mode:env.SUPABASE_URL&&env.SUPABASE_SERVICE_ROLE_KEY?'database':'local',version:'2.1.0'});}
 if(path==='/api/library'){
   if(req.method!=='GET')return json(res,405,{error:'Method not allowed'});
   if(!env.SUPABASE_URL||!env.SUPABASE_SERVICE_ROLE_KEY)return json(res,200,{mode:'local',data:null});
   try{db??=new Database(env);const {packages,versions}=await db.rpc('library_packages');
     if(!packages.length)return json(res,503,{error:'Database history has not been imported'});
     return json(res,200,{mode:'database',data:mergePackages(packages),versions});
   }catch{return json(res,503,{error:'Library temporarily unavailable; use the saved offline library'});}
 }
 if(path==='/api/generate'){
   if(req.method!=='POST')return json(res,405,{error:'Method not allowed'});
   if(!authorized(req,env))return json(res,401,{error:'Unauthorized'});
   if(req.headers.origin && req.headers.origin!==env.APP_ORIGIN)return json(res,403,{error:'Origin denied'});
   if(!String(req.headers['content-type']||'').startsWith('application/json'))return json(res,415,{error:'Expected application/json'});
   try{
     let body='';
     if(req.body!==undefined)body=typeof req.body==='string'?req.body:JSON.stringify(req.body);
     else for await(const chunk of req){body+=chunk;if(Buffer.byteLength(body)>1024)return json(res,413,{error:'Body too large'});}
     if(Buffer.byteLength(body)>1024)return json(res,413,{error:'Body too large'});
     let data;try{data=JSON.parse(body||'{}');}catch{return json(res,400,{error:'Invalid JSON'});}
     if(!data||Array.isArray(data)||Object.keys(data).some(k=>k!=='date')||(data.date!==undefined&&typeof data.date!=='string'))return json(res,400,{error:'Only an optional date string is accepted'});
     const result=await generateFn({env,db,date:data.date});return json(res,result.status==='busy'?409:200,result);
   }catch{return json(res,503,{error:'Generation failed; check server configuration and generation_runs. No incomplete lesson was published.'});}
 }
 return json(res,404,{error:'Not found'});
}
