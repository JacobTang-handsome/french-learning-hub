import {timingSafeEqual} from 'node:crypto';
import {Database} from './database.mjs';
import H from '../public/core.js';

const limit = 2 * 1024 * 1024;
const codePattern = /^[a-f0-9]{64}$/;
const envelope = {format:'french-learning-hub',version:1,courses:[],words:[],grammar:[]};

export async function progressApi(req,res,env,db,json) {
  if (req.method !== 'POST') return json(res,405,{error:'Method not allowed'});
  const configured = env.PROGRESS_SYNC_CODE || '';
  if (!codePattern.test(configured) || !env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)
    return json(res,503,{error:'Progress sync is not configured'});
  const code = /^Bearer ([a-f0-9]{64})$/.exec(req.headers.authorization || '')?.[1];
  if (!code || !timingSafeEqual(Buffer.from(code),Buffer.from(configured)))
    return json(res,401,{error:'Invalid sync code'});
  if (req.headers.origin && req.headers.origin !== env.APP_ORIGIN)
    return json(res,403,{error:'Origin denied'});
  if (!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type'] || ''))
    return json(res,415,{error:'Expected application/json'});
  let progress;
  try {
    let raw = req.body === undefined ? '' : typeof req.body === 'string' ? req.body : JSON.stringify(req.body);
    if (req.body === undefined) {
      const chunks = [];
      let size = 0;
      for await (const chunk of req) {
        size += chunk.length;
        if (size > limit) return json(res,413,{error:'Body too large'});
        chunks.push(chunk);
      }
      raw = Buffer.concat(chunks).toString('utf8');
    }
    if (Buffer.byteLength(raw) > limit) return json(res,413,{error:'Body too large'});
    const input = JSON.parse(raw)?.progress;
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 10000)
      return json(res,400,{error:'Invalid progress payload'});
    progress = H.clean({...envelope,progress:input}).progress;
    const futureLimit = Date.now() + 10 * 60_000;
    for (const record of Object.values(progress)) {
      if (!Number.isSafeInteger(record.updatedAt) || record.updatedAt > futureLimit)
        return json(res,400,{error:'Invalid progress timestamp'});
    }
  } catch {
    return json(res,400,{error:'Invalid progress payload'});
  }
  try {
    db ??= new Database(env);
    const merged = await db.rpc('merge_personal_progress',{p_progress:progress});
    return json(res,200,{progress:merged});
  } catch {
    return json(res,503,{error:'Progress sync temporarily unavailable'});
  }
}
