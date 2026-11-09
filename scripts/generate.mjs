import {generate} from '../lib/generator.mjs';
try{
 const result=await generate({date:process.env.LESSON_DATE||undefined});
 console.log(JSON.stringify(result));
 if(result.status==='busy')process.exitCode=1;
}catch{console.error('Lesson generation failed. Check Actions secrets, provider status and generation_runs. No partial lesson is committed.');process.exitCode=1;}
