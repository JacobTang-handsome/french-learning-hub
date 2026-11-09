import H from './core.js';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const KEY='french-hub-pwa-v2';
const SYNC_KEY='french-hub-personal-sync-code';
let syncCode='', syncBusy=false, syncTimer, syncEpoch=0, syncMessage='尚未连接';
try { syncCode=localStorage.getItem(SYNC_KEY)||''; } catch {}
let data,seed,storageOK=true,mode='local',view='today',page=1,pendingImport=null,session=null,installEvent=null,waitingWorker=null;
const filters={q:'',level:'',course:'',status:''};
const empty={format:'french-learning-hub',version:1,courses:[],words:[],grammar:[],progress:{},settings:{}};
const progress=id=>data.progress[id]||H.emptyProgress();
const mastered=id=>progress(id).reps>=3&&progress(id).interval>=21;
const items=()=>[...data.words.map(w=>({...w,type:'word'})),...data.grammar.map(g=>({...g,type:'grammar'}))];
const courses=()=>[...data.courses].sort((a,b)=>(b.day||0)-(a.day||0));
const dueItems=()=>items().filter(w=>progress(w.id).reviews>0&&progress(w.id).due<=Date.now());
function toast(text){$('#toast').textContent=text;$('#toast').hidden=false;clearTimeout(toast.timer);toast.timer=setTimeout(()=>$('#toast').hidden=true,4500);}
function warn(text){$('#warning').textContent=text;$('#warning').hidden=false;}
function connection(){ $('#connection').textContent=navigator.onLine?(syncCode?'● 已设置进度同步':mode==='database'?'● 课库已连接 · 进度在本机':'● 本地课库 · 进度在本机'):'○ 离线阅读 · 已保存课库'; }
function save(scheduleSync=true){
 try{
  // Merge newer progress from another tab before writing.
  const raw=localStorage.getItem(KEY);
  if(raw){const other=H.clean(JSON.parse(raw));for(const [id,p]of Object.entries(other.progress))if(p.updatedAt>(data.progress[id]?.updatedAt||0))data.progress[id]=p;}
  localStorage.setItem(KEY,JSON.stringify(data));storageOK=true;
 }catch{storageOK=false;warn('浏览器未能保存数据。当前操作仍在本页，请到“数据与设置”导出备份。');}
 if(scheduleSync)queueProgressSync();
}
function queueProgressSync(){
 if(!syncCode||!navigator.onLine)return;
 clearTimeout(syncTimer);
 syncTimer=setTimeout(()=>syncProgress(),1200);
}
function setSyncMessage(message){
 syncMessage=message;
 const status=$('#progress-sync-status');
 if(status)status.textContent=message;
}
async function syncProgress({code=syncCode,manual=false}={}){
 if(!data||!code)return;
 if(syncBusy){if(!manual)queueProgressSync();return;}
 if(!navigator.onLine){setSyncMessage('离线中，进度保存在本机。联网后会继续同步。');return;}
 const epoch=syncEpoch, sent={...data.progress};
 syncBusy=true;
 setSyncMessage('正在同步…');
 try{
  const response=await fetch('/api/progress',{
   method:'POST', cache:'no-store', signal:AbortSignal.timeout(15000),
   headers:{Authorization:'Bearer '+code,'Content-Type':'application/json'},
   body:JSON.stringify({progress:sent})
  });
  if(epoch!==syncEpoch)return;
  if(!response.ok){
   throw Error(response.status===401?'同步码不正确或已更换。':
    response.status===403?'同步网址与服务器设置不一致。':
    response.status===400?'进度记录未通过校验，请检查设备时间。':
    '暂时无法连接同步服务，学习进度仍在本机。');
  }
  const result=await response.json();
  if(epoch!==syncEpoch)return;
  const incoming=H.clean({...empty,progress:result.progress}).progress;
  const ids=new Set([...data.words,...data.grammar].map(card=>card.id));
  let changed=false;
  for(const [id,record] of Object.entries(incoming)){
   if(!ids.has(id))continue;
   const current=data.progress[id];
   // Apply the server's result on a timestamp tie only if the card did not change in flight.
   if(!current || record.updatedAt>current.updatedAt ||
      (record.updatedAt===current.updatedAt && current===sent[id] &&
       Object.keys(record).some(key=>record[key]!==current[key]))){
    data.progress[id]=record;
    changed=true;
   }
  }
  const newlyConnected=!syncCode;
  syncCode=code;
  let remembered=true;
  try{localStorage.setItem(SYNC_KEY,code);}catch{remembered=false;}
  if(changed)save(false);
  setSyncMessage(remembered?'上次同步 '+new Date().toLocaleTimeString('zh-CN'):'本次已同步。浏览器无法保存同步码，关闭后需要重输。');
  if(changed||newlyConnected)render();
  connection();
  if(manual)toast('进度已同步。');
 }catch(error){
  if(epoch!==syncEpoch)return;
  setSyncMessage(error instanceof TypeError||error.name==='TimeoutError'?'同步暂不可用，进度仍保存在本机。':error.message);
 }finally{syncBusy=false;}
}
function progressSyncPanel(){
 return `<section class="panel"><h2>手机与 Mac 同步</h2>
 <p>在两台设备打开同一部署网址，输入同一个私人同步码。收藏和复习进度会合并。</p>
 <p class="muted" id="progress-sync-status" role="status">${esc(syncMessage)}</p>
 ${syncCode?`<div class="actions"><button data-action="sync-progress">立即同步</button><button data-action="disconnect-sync">断开本机同步</button></div>`:
 `<form id="progress-sync-form"><label><span>私人同步码</span><input name="code" type="password" autocomplete="off" required maxlength="64" pattern="[a-f0-9]{64}" spellcheck="false"></label><button class="primary" type="submit">连接同步</button></form>`}
 <p class="note">同步码保存在本机，拥有它的人可以读写你的学习进度。离线时可继续学习。两台设备同时修改同一张卡时，保留时间较新的记录。</p></section>`;
}
document.addEventListener('submit',async e=>{
 if(e.target.id!=='progress-sync-form')return;
 e.preventDefault();
 const button=e.target.querySelector('button');
 button.disabled=true;
 await syncProgress({code:new FormData(e.target).get('code').trim(),manual:true});
 button.disabled=false;
});
function fav(id){data.progress[id]={...progress(id),favorite:!progress(id).favorite,updatedAt:Date.now()};save();render();}
function favoriteButton(id){return `<button class="icon ${progress(id).favorite?'favorite':''}" data-action="favorite" data-id="${esc(id)}" aria-label="${progress(id).favorite?'取消收藏':'收藏'}" aria-pressed="${progress(id).favorite}">${progress(id).favorite?'★':'☆'}</button>`;}
function speakButton(text,label='朗读法语'){return `<button class="icon" data-action="speak" data-text="${esc(text)}" aria-label="${esc(label)}">♪</button>`;}
function badge(id){const p=progress(id);return mastered(id)?'已掌握':p.reviews?'学习中':'未开始';}
function wordCard(w){const o=w.occurrences.find(o=>o.courseId===filters.course)||w.occurrences.at(-1);const c=data.courses.find(c=>c.id===o.courseId);return `<article class="card"><div class="card-top"><div><span class="tag soft">${esc(c?.level||'')} · ${esc(c?.label||'历史')}</span><h3 class="term" lang="fr">${esc(w.term)}</h3><div class="word-meta"><span>${esc(w.pos)}</span><span>${esc(w.ipa)}</span></div></div><div class="row">${speakButton(w.term)}${favoriteButton(w.id)}</div></div><p class="meaning">${esc(w.meanings.join('；'))}</p><div class="example"><p lang="fr">${esc(o.example)}</p>${o.translation?`<small>${esc(o.translation)}</small>`:''}</div><div class="row between"><span class="tag soft">${badge(w.id)}</span><button class="link" data-action="speak" data-text="${esc(o.example)}">朗读例句 ♪</button></div></article>`;}
function grammarCard(g){return `<article class="card"><div class="card-top"><div><span class="tag">GRAMMAIRE</span><h3 class="term" lang="fr">${esc(g.title)}</h3><p class="muted">${esc(g.zh)}</p></div>${favoriteButton(g.id)}</div><p>${esc(g.summary)}</p><div class="row between"><span class="tag soft">${badge(g.id)}</span><a class="button small" href="#grammar/${encodeURIComponent(g.id)}">打开笔记 →</a></div></article>`;}
function title(kicker,title,sub=''){return `<p class="eyebrow">${kicker}</p><h1>${title}</h1>${sub?`<p class="intro">${sub}</p>`:''}`;}
function today(){const latest=courses()[0],g=data.grammar.find(x=>x.id===latest.grammarId),d=dueItems().length,m=items().filter(x=>mastered(x.id)).length;return `${title('BONJOUR · 继续你的法语之旅','每一点积累，都算数。','学一节新课，或花几分钟，把学过的再记牢一点。')}<section class="hero"><div><p class="eyebrow">最近一课 · ${esc(latest.label)} · ${esc(latest.date||'日期未记录')}</p><h2>${esc(latest.theme)}</h2><p>${esc(g.summary)}</p><div class="hero-actions"><a class="button primary" href="#lesson/${encodeURIComponent(latest.id)}">打开这节课 →</a><a class="button light" href="#review">开始复习 ↻</a></div></div><div class="hero-aside"><span class="eyebrow">LE POINT DE GRAMMAIRE</span><p class="french" lang="fr">${esc(g.title)}</p><span>${esc(g.zh)}</span><p class="muted">${esc(latest.level)} · ${latest.wordIds.length} 个目标词</p></div></section><section class="stats" aria-label="学习统计"><div class="stat"><strong>${data.words.length}</strong><span>词汇积累</span></div><div class="stat"><strong>${data.grammar.length}</strong><span>语法主题</span></div><div class="stat"><strong>${d}</strong><span>到期复习 · 不含新卡</span></div><div class="stat"><strong>${m}</strong><span>已掌握 · 词汇与语法</span></div></section><div class="section-head"><h2>你的课程档案</h2><span class="muted">${data.courses.length} 份已恢复课程</span></div><div class="course-list">${courses().map(c=>`<a class="course-row" href="#lesson/${encodeURIComponent(c.id)}"><span class="course-number">${c.day?'D'+String(c.day).padStart(2,'0'):'早期'}</span><div class="grow"><h3>${esc(c.theme)}</h3><p>${esc(c.date||'未记录日期')} · ${esc(data.grammar.find(g=>g.id===c.grammarId)?.title||'')}</p></div><span class="tag soft">${esc(c.level)}</span><span class="arrow">↗</span></a>`).join('')}</div><p class="note">历史范围：Day 1–7、10–38，以及两份未编号早期课程。Day 8、9 仍缺失。自动生成课会另行标注来源；未将缺失课次补写为历史。</p>`;}
function filterBar(){return `<div class="filters"><input id="search" type="search" aria-label="搜索词汇、语法或中文" placeholder="搜索法语、中文、例句…" value="${esc(filters.q)}"><select id="level" aria-label="等级"><option value="">全部等级</option>${['A1','A2','B1','B2'].map(x=>`<option ${filters.level===x?'selected':''}>${x}</option>`).join('')}</select><select id="course" aria-label="课程分类"><option value="">全部课程 / 主题</option>${courses().map(c=>`<option value="${esc(c.id)}" ${filters.course===c.id?'selected':''}>${esc(c.label+' · '+c.theme)}</option>`).join('')}</select><select id="status" aria-label="掌握状态">${[['','全部状态'],['new','未开始'],['learning','学习中'],['mastered','已掌握']].map(([k,t])=>`<option value="${k}" ${filters.status===k?'selected':''}>${t}</option>`).join('')}</select></div>`;}
function filtered(rows){const q=H.search(filters.q);return rows.filter(x=>{const ids=x.occurrences?.map(o=>o.courseId)||x.courseIds;return (!q||H.search(JSON.stringify(x)).includes(q))&&(!filters.course||ids.includes(filters.course))&&(!filters.level||ids.some(id=>data.courses.find(c=>c.id===id)?.level.includes(filters.level)))&&(!filters.status||(filters.status==='new'?!progress(x.id).reviews:filters.status==='mastered'?mastered(x.id):progress(x.id).reviews>0&&!mastered(x.id)));});}
function library(type){const all=type==='words'?data.words:type==='grammar'?data.grammar:items().filter(x=>progress(x.id).favorite),rows=filtered(all),pages=Math.max(1,Math.ceil(rows.length/24));page=Math.min(page,pages);return `${title(type==='words'?'LES MOTS':type==='grammar'?'LES STRUCTURES':'MES FAVORIS',type==='words'?'词汇，一点点积累。':type==='grammar'?'让句子有章可循。':'把想记住的，留下。',type==='favorites'?'收藏的词汇和语法都在这里。':'按课程、等级与掌握状态，找到想练习的内容。')}${filterBar()}<p class="count" aria-live="polite">${rows.length} 条结果 · 第 ${page} / ${pages} 页</p>${rows.length?`<div class="grid">${rows.slice((page-1)*24,page*24).map(x=>x.term?wordCard(x):grammarCard(x)).join('')}</div>`:'<div class="empty"><strong>这里暂时没有内容</strong><p class="muted">试试其他搜索词，或放宽筛选条件。</p></div>'}<div class="pagination"><button data-action="page" data-delta="-1" ${page===1?'disabled':''}>← 上一页</button><span>${page} / ${pages}</span><button data-action="page" data-delta="1" ${page===pages?'disabled':''}>下一页 →</button></div>`;}
function grammarDetail(id){const g=data.grammar.find(g=>g.id===id);if(!g)return '<p>未找到这条语法。</p>';return `<a href="#grammar">← 返回语法库</a><div class="section-head"><div>${title('GRAMMAIRE',esc(g.title),esc(g.zh))}</div>${favoriteButton(g.id)}</div><div class="panel"><p>${esc(g.summary)}</p>${g.lessons.map(l=>`<h3>${esc(data.courses.find(c=>c.id===l.courseId)?.label||'课程')}</h3><pre class="prose">${esc(l.content)}</pre>`).join('')}</div>`;}
function lesson(id){const c=data.courses.find(c=>c.id===id);if(!c)return '<p>未找到这节课。</p>';const g=data.grammar.find(g=>g.id===c.grammarId),words=c.wordIds.map(id=>data.words.find(w=>w.id===id)).filter(Boolean);return `<a href="#today">← 返回课程档案</a><div class="section-head">${title(esc(c.label)+' · '+esc(c.level),esc(c.theme),esc(c.date||'日期未记录')+' · '+esc(c.dateBasis))}</div><div class="panel"><div class="card-top"><div><p class="eyebrow">本课语法</p><h2 lang="fr">${esc(g.title)}</h2><p>${esc(g.zh)}</p></div>${favoriteButton(g.id)}</div><p>${esc(g.summary)}</p><details open><summary>规则、例句与常见错误</summary><pre class="prose">${esc(g.lessons.find(l=>l.courseId===id)?.content||g.lessons[0].content)}</pre></details></div><div class="section-head"><h2>本课目标词 · ${words.length}</h2><button data-action="review-lesson" data-id="${esc(c.id)}" class="small">练习这节课 ↻</button></div><div class="grid">${words.map(wordCard).join('')}</div><details class="panel"><summary>课程来源与原始记录</summary><p class="muted">来源：${esc(c.source)}</p><p class="muted">${esc(c.dateBasis)} · 内容版本：${c.id.startsWith('auto-')?'OpenAI API 自动生成':'历史档案 2026-11-09'}</p><pre class="prose full">${esc(c.sourceText)}</pre></details>`;}
function startReview(lessonId){let all=items();if(lessonId){const c=data.courses.find(c=>c.id===lessonId);all=all.filter(x=>c.wordIds.includes(x.id)||c.grammarId===x.id);}else{
 const type=data.settings.reviewType;if(type==='words')all=all.filter(x=>x.type==='word');if(type==='grammar')all=all.filter(x=>x.type==='grammar');if(type==='favorites')all=all.filter(x=>progress(x.id).favorite);
 all=all.filter(x=>!progress(x.id).reviews||progress(x.id).due<=Date.now()).sort((a,b)=>{const pa=progress(a.id),pb=progress(b.id);return Number(!pa.reviews)-Number(!pb.reviews)||pa.due-pb.due;});
 }
 session={cards:all.slice(0,data.settings.sessionSize||10),index:0,revealed:false};location.hash='#review';render();
}
function review(){if(!session)return `${title('RÉVISION ESPACÉE','记住，是一次次想起来。','先尝试回忆，再查看答案。评分会决定下一次复习时间。')}<div class="review-card"><p class="eyebrow">这一轮 · 最多 ${data.settings.sessionSize||10} 张卡</p><h2 class="prompt">${dueItems().length} 张已到期</h2><p class="muted">另有 ${items().filter(x=>!progress(x.id).reviews).length} 张新卡，优先复习到期卡片。</p><button class="primary" data-action="start-review">开始这一轮 →</button><p class="note">“已掌握”表示至少连续通过 3 次、间隔达到 21 天。仍会安排后续复习。</p></div>`;
 if(session.index>=session.cards.length)return `${title('BIEN JOUÉ','这一轮完成了。')}<div class="review-card"><h2 class="prompt">${session.cards.length} 张卡片已复习</h2><p class="muted">${session.cards.length?'下一次见面，已经安排好了。':'当前筛选范围内暂无待复习卡。'}</p><button class="primary" data-action="reset-review">返回复习首页</button></div>`;
 const x=session.cards[session.index],isWord=x.type==='word',reverse=data.settings.direction!=='fr-zh',prompt=isWord?(reverse?x.meanings.join('；'):x.term):x.zh;
 return `${title('RAPPEL ACTIF','给自己一点回忆的时间。')}<div class="row between"><span class="muted">第 ${session.index+1} / ${session.cards.length} 张 · ${isWord?'词汇':'语法'}</span><button class="link" data-action="reset-review">结束本轮</button></div><progress value="${session.index}" max="${session.cards.length}"></progress><section class="review-card"><p class="eyebrow">${isWord?(reverse?'用法语怎么说？':'这个词是什么意思？'):'试着说出规则，并造一个句子。'}</p><h2 class="prompt">${esc(prompt)}</h2>${session.revealed?`<div class="answer" lang="fr">${esc(isWord?(reverse?x.term:x.meanings.join('；')):x.title)}</div>${isWord?`${speakButton(x.term)}<p class="prose">${esc(x.occurrences[0].example)}<br>${esc(x.occurrences[0].translation)}</p>`:`<pre class="prose">${esc(x.lessons[0].content)}</pre>`}<div class="ratings">${[['again','忘记了'],['hard','有些难'],['good','记得'],['easy','很熟悉']].map(([r,t])=>{const p=H.schedule(progress(x.id),r);return `<button class="${r==='good'?'primary':''}" data-action="rate" data-rating="${r}">${t}<small>${p.interval<1?'10 分钟':p.interval+' 天'}后</small></button>`;}).join('')}</div>`:'<button class="primary" data-action="reveal">查看答案</button>'}</section>`;
}
function settings(){return `${title('MON ESPACE','让学习留得住。','备份、设备同步、安装与朗读设置。')}<div class="settings-grid">${progressSyncPanel()}<section class="panel"><h2>备份与迁移</h2><p class="muted">导出包含全部课程、收藏和复习记录。支持旧版单文件 App 的 JSON 备份。</p><div class="actions"><button class="primary" data-action="export">导出完整备份 ↓</button><label class="button file-label">选择 JSON 导入<input type="file" id="import-file" accept=".json,application/json"></label></div>${pendingImport?`<div class="import-preview"><strong>导入预览</strong><p>新增 ${pendingImport.report.coursesAdded} 课 / ${pendingImport.report.wordsAdded} 词 / ${pendingImport.report.grammarAdded} 个语法；合并 ${pendingImport.report.progressMerged} 条较新的进度。</p><button class="primary small" data-action="confirm-import">确认合并</button> <button class="small" data-action="cancel-import">取消</button></div>`:''}<p class="note">导入采用合并方式，同词保留原有例句与来源。连接同步后会同步学习进度。课程和设备设置仍可通过 JSON 备份迁移。</p></section><section class="panel"><h2>法语朗读</h2><label><span>法语声音</span><select id="voice"><option value="">自动选择法语声音</option>${voices().map(v=>`<option value="${esc(v.voiceURI)}" ${data.settings.voice===v.voiceURI?'selected':''}>${esc(v.name)} · ${v.localService?'设备声音':'联网声音'}</option>`).join('')}</select></label><label><span>语速</span><select id="rate">${[.65,.85,1,1.15].map(n=>`<option value="${n}" ${data.settings.rate===n?'selected':''}>${n} ×</option>`).join('')}</select></label><div class="actions"><button data-action="speak" data-text="Bonjour ! Un peu, chaque jour.">试听 ♪</button><button data-action="stop-speech">停止朗读</button></div><p class="note">使用系统 Web Speech 法语声音。离线朗读取决于设备是否已下载法语语音；课库离线不依赖语音服务。</p></section><section class="panel"><h2>复习偏好</h2><label><span>每轮卡片数</span><select id="sessionSize">${[5,10,20,30].map(n=>`<option value="${n}" ${data.settings.sessionSize===n?'selected':''}>${n} 张</option>`).join('')}</select></label><label><span>回忆方向</span><select id="direction"><option value="zh-fr" ${data.settings.direction==='zh-fr'?'selected':''}>看中文，回忆法语</option><option value="fr-zh" ${data.settings.direction==='fr-zh'?'selected':''}>看法语，回忆中文</option></select></label><label><span>复习范围</span><select id="reviewType">${[['all','词汇与语法'],['words','仅词汇'],['grammar','仅语法'],['favorites','仅收藏']].map(([k,t])=>`<option value="${k}" ${data.settings.reviewType===k?'selected':''}>${t}</option>`).join('')}</select></label></section><section class="panel"><h2>安装到你的设备</h2><ol class="install-steps"><li>iPhone：Safari 打开 HTTPS 网址 → 分享 → 添加到主屏幕。</li><li>Mac：Safari“文件 → 添加到程序坞”，或 Chrome 地址栏的安装按钮。</li><li>首次联网打开后，等待离线课库准备完成，再离线使用。</li></ol>${installEvent?'<button class="primary" data-action="install">安装 French Hub</button>':''}<p class="muted" id="offline-status">正在检查离线状态…</p>${waitingWorker?'<button data-action="update-app">更新应用并重新载入</button>':''}</section><section class="panel wide"><div class="row between"><h2>课库更新与记录</h2><button data-action="sync">检查课库更新 ↻</button></div><div class="schedule" aria-label="周二、周四、周六">${['一','二','三','四','五','六','日'].map((t,i)=>`<span class="${[1,3,5].includes(i)?'on':''}">${t}</span>`).join('')}</div><p>计划时间：周二、四、六 08:00 · Asia/Shanghai。</p><p class="muted">${mode==='database'?'已连接部署端课库。定时生成是否成功，以 GitHub Actions 执行记录为准。':'当前使用内置历史档案。尚未连接数据库，定时生成尚未启用。'} ChatGPT 原定时任务未修改，也未连接聊天同步。</p><p class="note">已恢复 ${seed.courses.length} 份课程、${seed.words.length} 个去重词条、${seed.grammar.length} 个语法主题。Day 8、9 缺失。原始课程中的重复词、日期推算依据均保留，可在每课底部查阅。</p><p class="muted">最近成功检查：${esc(data.lastSync||'尚未连接云端')}<br>版本 2.1.0 · ${storageOK?'此浏览器可以保存进度':'本地保存不可用，请立即导出'}</p></section></div>`;}
function render(){if(!data)return;const [route,encoded]=location.hash.slice(1).split('/');view=['today','words','grammar','review','favorites','settings','lesson'].includes(route)?route:'today';let id;try{id=decodeURIComponent(encoded||'');}catch{id='';}document.querySelectorAll('nav a').forEach(a=>{const active=a.dataset.view===(view==='lesson'?'today':view);a.classList.toggle('active',active);if(active)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current');});$('#main').innerHTML=view==='today'?today():view==='lesson'?lesson(id):view==='grammar'&&id?grammarDetail(id):['words','grammar','favorites'].includes(view)?library(view):view==='review'?review():settings();if(view==='settings')offlineStatus();}
function voices(){return window.speechSynthesis?window.speechSynthesis.getVoices().filter(v=>v.lang.toLowerCase().startsWith('fr')):[];}
function speak(text){if(!window.speechSynthesis){toast('此浏览器不支持语音朗读，请用 Safari 或 Chrome。');return;}const available=voices(),voice=available.find(v=>v.voiceURI===data.settings.voice)||available.find(v=>v.localService)||available[0];if(!voice){toast('尚未找到法语声音。请在系统设置中下载法语语音，再试一次。');return;}speechSynthesis.cancel();const u=new SpeechSynthesisUtterance(text);u.lang='fr-FR';u.voice=voice;u.rate=data.settings.rate||.85;u.onerror=e=>{if(!['interrupted','canceled'].includes(e.error))toast('朗读未成功，请检查系统法语语音或网络。');};speechSynthesis.speak(u);}
function download(){const blob=new Blob([JSON.stringify({...data,kind:'backup',generatedAt:new Date().toISOString()},null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=`French-Hub-备份-${new Date().toISOString().slice(0,10)}.json`;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);toast('备份已交给浏览器下载。');}
async function sync(silent=false){try{const r=await fetch('/api/library',{cache:'no-store',signal:AbortSignal.timeout(20000)});if(!r.ok)throw Error();const body=await r.json();mode=body.mode;if(body.data){data=H.merge(data,body.data).data;data.lastSync=new Date().toLocaleString('zh-CN');save();if(!silent)toast('课库已更新，已保留本机学习进度。');render();}else if(!silent)toast('当前为本地模式，数据库尚未配置。');}catch{if(!silent)toast('暂时无法连接，继续使用已保存的离线课库。');}connection();}
async function offlineStatus(){const el=$('#offline-status');if(!el)return;try{const cache=await caches.open('french-hub-shell-v2.1.0');el.textContent=await cache.match('/data/history.json')?'✓ 离线课库已准备完成':'离线课库尚未缓存，请联网重新打开。';}catch{el.textContent='离线缓存不可用，请使用 HTTPS 或 localhost。';}}
document.addEventListener('click',async e=>{const b=e.target.closest('[data-action]');if(!b||b.disabled)return;const a=b.dataset.action;
 if(a==='favorite')fav(b.dataset.id);if(a==='speak')speak(b.dataset.text);if(a==='stop-speech')window.speechSynthesis?.cancel();if(a==='export')download();
 if(a==='page'){page+=Number(b.dataset.delta);render();window.scrollTo(0,0);}if(a==='start-review')startReview();if(a==='review-lesson')startReview(b.dataset.id);
 if(a==='reveal'&&session){session.revealed=true;render();}if(a==='reset-review'){session=null;render();}
 if(a==='rate'&&session?.revealed){const x=session.cards[session.index];data.progress[x.id]=H.schedule(progress(x.id),b.dataset.rating);session.index++;session.revealed=false;save();render();}
 if(a==='confirm-import'&&pendingImport){try{data=H.merge(data,pendingImport.raw,{progress:true}).data;pendingImport=null;save();render();toast('课程与较新的进度已合并。');}catch(err){toast(err.message);}}
 if(a==='cancel-import'){pendingImport=null;render();}if(a==='sync'){b.disabled=true;await sync();b.disabled=false;}
 if(a==='sync-progress')await syncProgress({manual:true});
 if(a==='disconnect-sync'){syncEpoch++;syncCode='';clearTimeout(syncTimer);try{localStorage.removeItem(SYNC_KEY);}catch{}setSyncMessage('已断开本机同步');render();connection();}
 if(a==='install'&&installEvent){await installEvent.prompt();installEvent=null;render();}if(a==='update-app'&&waitingWorker){save();waitingWorker.postMessage('ACTIVATE_UPDATE');}
});
document.addEventListener('input',e=>{if(e.target.id==='search'){const start=e.target.selectionStart;filters.q=e.target.value;page=1;render();$('#search').focus();$('#search').setSelectionRange(start,start);}});
document.addEventListener('change',async e=>{const k=e.target.id;
 if(['level','course','status'].includes(k)){filters[k]=e.target.value;page=1;render();}
 if(['rate','sessionSize','voice','direction','reviewType'].includes(k)){data.settings[k]=['rate','sessionSize'].includes(k)?Number(e.target.value):e.target.value;save();}
 if(k==='import-file'){const f=e.target.files[0];if(!f)return;try{if(f.size>8*1024*1024)throw Error('文件超过 8 MB，请拆分课程包。');const raw=JSON.parse(await f.text()),result=H.merge(data,raw,{progress:true});pendingImport={raw,report:result.report};render();}catch(err){toast('未导入：'+err.message);}}
});
window.addEventListener('hashchange',()=>{page=1;render();window.scrollTo(0,0);$('#main').focus({preventScroll:true});});
window.addEventListener('online',()=>{connection();sync(true).then(()=>syncProgress());});window.addEventListener('offline',connection);
window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();installEvent=e;if(view==='settings')render();});
window.addEventListener('storage',e=>{if(e.key===KEY&&e.newValue){try{data=H.merge(data,JSON.parse(e.newValue),{progress:true}).data;render();}catch{warn('另一窗口的数据无法读取，请先导出当前备份。');}}});
if(window.speechSynthesis)speechSynthesis.addEventListener('voiceschanged',()=>{if(view==='settings')render();});
try{
 seed=await (await fetch('/data/history.json')).json();data=H.merge(empty,seed).data;
 try{const raw=localStorage.getItem(KEY);if(raw){const saved=JSON.parse(raw);data=H.merge(data,saved,{progress:true}).data;if(typeof saved.lastSync==='string')data.lastSync=saved.lastSync;}}catch{storageOK=false;warn('原有本地数据无法读取，已保留原始记录。请先导出当前课库，并检查浏览器存储。');}
 render();connection();if(storageOK)save();
 if('serviceWorker' in navigator){
  navigator.serviceWorker.addEventListener('controllerchange',()=>{if(waitingWorker)location.reload();});
  navigator.serviceWorker.register('/sw.js').then(reg=>{waitingWorker=reg.waiting;reg.addEventListener('updatefound',()=>{const worker=reg.installing;worker?.addEventListener('statechange',()=>{if(worker.state==='installed'&&navigator.serviceWorker.controller){waitingWorker=worker;toast('应用更新已准备好，可在“数据与设置”安装。');if(view==='settings')render();}});});if(view==='settings')offlineStatus();}).catch(()=>warn('离线功能未能启用。请通过 HTTPS 或 localhost 打开应用。'));
 }
 sync(true).then(()=>syncProgress());
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)syncProgress();});
 setInterval(()=>{if(!document.hidden&&navigator.onLine)syncProgress();},60000);
}catch{$('#main').innerHTML='<div class="empty"><strong>课库暂时无法打开</strong><p>首次使用需要联网读取内置课库，请连接网络后重新载入。</p><a class="button" href="/">重新载入</a></div>';}
