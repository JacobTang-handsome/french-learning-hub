export class Database {
  constructor(env=process.env, fetcher=fetch){
    this.url=env.SUPABASE_URL?.trim();this.key=env.SUPABASE_SERVICE_ROLE_KEY?.trim();this.fetcher=fetcher;
    if(!this.url||!this.key)throw Error('Supabase is not configured');
    const u=new URL(this.url);if(u.protocol!=='https:' && !['localhost','127.0.0.1'].includes(u.hostname))throw Error('Supabase requires HTTPS');
  }
  async rpc(name,body={}){
    const response=await this.fetcher(`${this.url.replace(/\/$/,'')}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:this.key,Authorization:`Bearer ${this.key}`,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(30000)});
    if(!response.ok){
      const payload=await response.json().catch(()=>null);
      const err=new Error(`Database operation failed (${response.status})`);
      err.status=response.status;
      err.code=payload?.code;
      throw err;
    }
    return response.json();
  }
}
