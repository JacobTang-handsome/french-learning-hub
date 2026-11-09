import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve,extname,sep} from 'node:path';
import {api,securityHeaders} from './lib/http.mjs';
const root=fileURLToPath(new URL('./public/',import.meta.url));
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.json':'application/json; charset=utf-8','.webmanifest':'application/manifest+json','.png':'image/png','.svg':'image/svg+xml'};
export function createAppServer(options={}){
 return createServer(async(req,res)=>{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname.startsWith('/api/'))return api(req,res,options);
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,securityHeaders);return res.end();}
  let path;try{path=decodeURIComponent(url.pathname);}catch{res.writeHead(400);return res.end();}
  const file=resolve(root,'.'+(path==='/'?'/index.html':path));
  if(!file.startsWith(root.endsWith(sep)?root:root+sep)){res.writeHead(403);return res.end();}
  try{const body=await readFile(file);res.writeHead(200,{...securityHeaders,'Content-Type':types[extname(file)]||'application/octet-stream','Cache-Control':path==='/sw.js'?'no-cache':'public, max-age=0, must-revalidate'});res.end(req.method==='HEAD'?undefined:body);}
  catch{res.writeHead(404,securityHeaders);res.end('Not found');}
 });
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const port=Number(process.env.PORT||4173),host=process.env.HOST||'127.0.0.1';
 createAppServer().listen(port,host,()=>console.log(`French Learning Hub: http://localhost:${port}`));
}
