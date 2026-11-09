import {spawn} from 'node:child_process';
import {createAppServer} from '../server.mjs';

const port=Number(process.env.PORT||4173);
if(!Number.isInteger(port)||port<1||port>65535){console.error('PORT 必须是 1–65535 之间的整数。');process.exit(1);}
const url=`http://localhost:${port}`;
const openBrowser=()=>{
  if(process.argv.includes('--no-open'))return;
  const opener=spawn('open',[url],{stdio:'ignore'});
  opener.on('error',()=>console.log(`请在浏览器打开：${url}`));
};
const server=createAppServer();
server.on('error',async error=>{
  if(error.code==='EADDRINUSE'){
    try{
      const response=await fetch(`${url}/api/health`,{signal:AbortSignal.timeout(2500)});
      const health=await response.json();
      if(response.ok && health.application==='french-learning-hub'){
        console.log(`学习册已经在运行：${url}`);openBrowser();return;
      }
    }catch{}
    console.error(`端口 ${port} 被其他程序占用。请在 .env 中选择其他 PORT 后重试。`);
  }else console.error('本地服务未能启动，请确认系统允许本地网络访问。');
  process.exitCode=1;
});
server.listen(port,'127.0.0.1',()=>{
  console.log(`\nFrench Learning Hub 已启动：${url}\n保留此窗口即可继续学习。关闭窗口或按 Ctrl+C 会停止本地服务。\n`);
  openBrowser();
});
