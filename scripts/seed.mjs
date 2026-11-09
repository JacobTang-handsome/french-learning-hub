import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {Database} from '../lib/database.mjs';
import H from '../public/core.js';

function explainFailure(error){
 if(!process.env.SUPABASE_URL?.trim())return '没有收到 Project URL。';
 const key=process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
 if(!key)return '没有收到密钥，请重新复制 Legacy service_role key。';
 if(error.code==='ERR_INVALID_URL')return 'Project URL 格式不正确，请复制完整的 https://…supabase.co。';
 if(error.status===401)return 'Supabase 拒绝了密钥（HTTP 401）。请确认是同一个项目的 Legacy service_role key。';
 if(error.status===403||error.code==='42501')return '密钥没有导入权限。请确认复制的是 Legacy service_role，而不是 anon 或 publishable key。';
 if(error.code==='PGRST202'||error.status===404)return '没有找到课库导入接口。请核对 Project URL 指向运行了 001_initial.sql 的同一个项目。';
 const networkCode=error.cause?.code;
 if(networkCode==='ENOTFOUND'||networkCode==='EAI_AGAIN')return '无法解析 Supabase 的网址。请检查 Project URL 拼写，并确认当前网络可访问该域名。';
 if(error.name==='TimeoutError'||networkCode==='ETIMEDOUT'||networkCode==='UND_ERR_CONNECT_TIMEOUT')return '连接 Supabase 超时。请检查当前网络是否可访问项目网址后重试。';
 if(error instanceof TypeError && error.cause)return '未能连通 Supabase。请检查网络连接和 Project URL 后重试。';
 const status=Number.isInteger(error.status)?` HTTP ${error.status}`:'';
 const code=typeof error.code==='string'&&/^[A-Z0-9_]{1,24}$/.test(error.code)?` ${error.code}`:'';
 return `导入未完成。${status}${code} 请核对项目配置和初始化 SQL。`;
}
try{
 const raw=await readFile(new URL('../public/data/history.json',import.meta.url),'utf8'),p=JSON.parse(raw);
 H.merge({format:'french-learning-hub',version:1,courses:[],words:[],grammar:[]},p);
 const result=await new Database().rpc('import_history',{p_package:p,p_hash:createHash('sha256').update(raw).digest('hex')});
 console.log(JSON.stringify(result));
}catch(e){console.error('历史课库导入失败。'+explainFailure(e));process.exitCode=1;}
