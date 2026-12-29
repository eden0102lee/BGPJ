// Production site: password and LINE sign-in, sessions, member API and the owner's back office.
const MINUTE=60000,DAY=86400000,SESSION=30*DAY,ROUNDS=600000
const OWNER={id:'owner',name:'屋主'}
const hex=b=>Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('')
const sha=async text=>hex(await crypto.subtle.digest('SHA-256',encoder.encode(text)))
const refuse=(text,status=400)=>{throw Object.assign(Error(text),{status})}
const isHex=(v,n)=>typeof v==='string'&&v.length===n&&/^[a-f0-9]+$/.test(v)
async function hmac(secret,text){
  const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  return hex(await crypto.subtle.sign('HMAC',key,encoder.encode(text)))
}
const secure=req=>new URL(req.url).protocol==='https:'
const cookieName=(req,name)=>(secure(req)?'__Host-':'')+name
function cookie(req,name){
  const key=cookieName(req,name)+'='
  return (req.headers.get('cookie')||'').split(/;\s*/).find(c=>c.startsWith(key))?.slice(key.length)||''
}
const setCookie=(req,name,value,age)=>`${cookieName(req,name)}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${secure(req)?'; Secure':''}`
function withCookie(res,...cookies){for(const c of cookies)res.headers.append('Set-Cookie',c);return res}

// Passwords are stretched in the browser (PBKDF2, 600,000 rounds). The server stores only a hash of that result.
const sealed=(member,proof)=>sha('tableday|'+member+'|'+proof)
function credentials(a){
  if(!isHex(a.salt,32)||!isHex(a.proof,64))refuse('密碼資料不正確，請重新整理再試。')
  return a
}
function username(value){
  const name=typeof value==='string'?value.trim().toLowerCase():''
  if(!/^[a-z0-9][a-z0-9_.-]{2,23}$/.test(name))refuse('帳號請用 3 至 24 個英文字母、數字、點、底線或減號，開頭須為字母或數字。')
  return name
}
async function saveLogin(env,member,name,a){
  const now=Date.now()
  return env.DB.prepare(`INSERT INTO accounts(member_id,username,salt,hash,created,last_login,password_changed) VALUES(?1,?2,?3,?4,?5,?5,?5)
    ON CONFLICT(member_id) DO UPDATE SET username=excluded.username,salt=excluded.salt,hash=excluded.hash,last_login=excluded.last_login,password_changed=excluded.password_changed`)
    .bind(member,name,a.salt,await sealed(member,a.proof),now)
}
async function newSession(req,env,member){
  const token=uid(),now=Date.now()
  return {
    statement:env.DB.prepare('INSERT INTO sessions(hash,member_id,created,seen,expires) VALUES(?,?,?,?,?)').bind(await sha(token),member,now,now,now+SESSION),
    cookie:setCookie(req,'tableday',token,180*86400)
  }
}
const endSessions=(env,member,except='')=>env.DB.prepare('DELETE FROM sessions WHERE member_id=? AND hash<>?').bind(member,except)
async function session(req,env){
  const token=cookie(req,'tableday')
  if(!isHex(token,64))return null
  const hash=await sha(token),now=Date.now()
  const row=await ready(env,()=>env.DB.prepare(`SELECT s.member_id,s.seen,a.username,a.hash password,a.status,(SELECT revision FROM ledger WHERE id=1) revision
    FROM sessions s LEFT JOIN accounts a ON a.member_id=s.member_id WHERE s.hash=? AND s.expires>?`).bind(hash,now).first())
  if(!row||row.status==='suspended')return null
  if(now-row.seen>DAY)await env.DB.prepare('UPDATE sessions SET seen=?,expires=? WHERE hash=?').bind(now,now+SESSION,hash).run()
  return {hash,id:row.member_id,owner:row.member_id==='owner',username:row.username||'',password:!!row.password,revision:row.revision}
}
// Counts the attempt before checking it, so parallel guesses cannot slip past the limit.
async function throttle(env,limits){
  const now=Date.now()
  const results=await ready(env,()=>env.DB.batch(limits.map(([key])=>env.DB.prepare(`INSERT INTO throttle(key,count,until) VALUES(?1,1,?2)
    ON CONFLICT(key) DO UPDATE SET count=CASE WHEN until>?3 THEN count+1 ELSE 1 END,until=CASE WHEN until>?3 THEN until ELSE ?2 END RETURNING count`).bind(key,now+15*MINUTE,now))))
  if(results.some((r,i)=>r.results[0].count>limits[i][1]))refuse('嘗試次數過多，請 15 分鐘後再試。',429)
}
const clearThrottle=(env,key)=>env.DB.prepare('DELETE FROM throttle WHERE key=?').bind(key)
const cleanup=(env,now=Date.now())=>[
  env.DB.prepare('DELETE FROM sessions WHERE expires<?').bind(now),env.DB.prepare('DELETE FROM tokens WHERE expires<?').bind(now),
  env.DB.prepare('DELETE FROM throttle WHERE until<?').bind(now),env.DB.prepare('DELETE FROM audit WHERE at<?').bind(now-400*DAY)]
// Only a digest of the address is kept, and only while the limit is active.
const visitor=async(req,env)=>'ip:'+(await sha((env.ADMIN_KEY||'')+(req.headers.get('cf-connecting-ip')||'local'))).slice(0,24)
const lineLogin=env=>!!(env.LINE_LOGIN_CHANNEL_ID&&env.LINE_LOGIN_CHANNEL_SECRET)
const lineChat=env=>!!(env.LINE_CHANNEL_SECRET&&env.LINE_CHANNEL_ACCESS_TOKEN)
// Explicitly opt in at deployment; configuring login or private replies alone must not enable charges.
const linePush=env=>lineLogin(env)&&lineChat(env)&&env.LINE_PUSH_ENABLED==='true'
const sameName=(s,name,except='')=>s.members.some(m=>m.id!==except&&m.name.normalize('NFKC').replace(/\s/g,'').toLowerCase()===name.normalize('NFKC').replace(/\s/g,'').toLowerCase())

async function auth(req,env,action,a){
  if(action==='status'){
    const ledger=await ready(env,async()=>await env.DB.prepare("SELECT revision,(SELECT count(*) FROM accounts WHERE member_id='owner' AND hash IS NOT NULL) owner FROM ledger WHERE id=1").first()||undefined)
    return reply({owner:!!ledger.owner,setup:(env.ADMIN_KEY||'').length>=24,line:lineLogin(env)})
  }
  const ip=await visitor(req,env)
  if(action==='salt'){
    // Unknown names get a stable made-up salt, so this cannot be used to look up who has an account.
    const name=username(a.username)
    await throttle(env,[['salt:'+ip,120]])
    const row=await env.DB.prepare('SELECT l.secret,a.salt FROM ledger l LEFT JOIN accounts a ON a.username=? WHERE l.id=1').bind(name).first()
    return reply({salt:row.salt||(await hmac(row.secret,name)).slice(0,32),rounds:ROUNDS})
  }
  if(action==='login'){
    const name=username(a.username),key='login:'+name+':'+ip
    if(!isHex(a.proof,64))refuse('帳號或密碼不正確。',401)
    await throttle(env,[[key,8],['login:'+ip,60],['login:'+name,100]])
    const row=await env.DB.prepare('SELECT member_id,hash,status FROM accounts WHERE username=?').bind(name).first()
    if(!row?.hash||await sealed(row.member_id,a.proof)!==row.hash)refuse('帳號或密碼不正確。',401)
    if(row.status==='suspended')refuse('這個帳號已停用，請聯絡屋主。',403)
    const next=await newSession(req,env,row.member_id)
    await env.DB.batch([next.statement,clearThrottle(env,key),env.DB.prepare('UPDATE accounts SET last_login=? WHERE member_id=?').bind(Date.now(),row.member_id),...cleanup(env)])
    return withCookie(reply({ok:true,owner:row.member_id==='owner'}),next.cookie)
  }
  if(action==='owner'){
    // First setup, and recovery when the owner forgets the password.
    await throttle(env,[['setup:'+ip,8],['setup',40]])
    if((env.ADMIN_KEY||'').length<24)refuse('伺服器尚未設定至少 24 碼的 ADMIN_KEY。',503)
    if(typeof a.key!=='string'||await sha(a.key)!==await sha(env.ADMIN_KEY))refuse('管理金鑰不正確。',401)
    const next=await newSession(req,env,'owner'),login=await saveLogin(env,'owner',username(a.username),credentials(a))
    await txn(env,()=>({value:true,statements:[login,endSessions(env,'owner'),next.statement],audit:[{...OWNER,action:'設定屋主帳號'}]}))
    return withCookie(reply({ok:true,owner:true}),next.cookie)
  }
  if(action==='register'){
    await throttle(env,[['join:'+ip,30]])
    const name=username(a.username);credentials(a)
    const id=uid().slice(0,32),login=await saveLogin(env,id,name,a),next=await newSession(req,env,id)
    await txn(env,s=>{
      if(!isHex(a.invite,32)||a.invite!==s.invite)refuse('邀請連結已失效，請向屋主索取新的連結。',403)
      const m=D.register(s,'acct:'+id,a.name,'web')
      m.id=id
      if(sameName(s,m.name,id))refuse('已有同名會員，請換一個能辨識的名稱。若你就是原本的會員，請向屋主索取啟用連結，保留原有報名和帳單。')
      return {value:true,statements:[login,next.statement],audit:[{id,name:m.name,action:'註冊會員',target:name}]}
    })
    return withCookie(reply({ok:true}),next.cookie)
  }
  if(action==='invite'){
    await throttle(env,[['join:'+ip,30]])
    return reply({valid:await txn(env,s=>({readOnly:true,value:isHex(a.invite,32)&&s.invite===a.invite}))})
  }
  if(action==='link'||action==='reset'){
    await throttle(env,[['reset:'+ip,30]])
    const hash=isHex(a.token,64)?await sha(a.token):''
    const row=hash&&await env.DB.prepare('SELECT t.member_id,m.name,a.username,a.status FROM tokens t JOIN members m ON m.id=t.member_id LEFT JOIN accounts a ON a.member_id=t.member_id WHERE t.hash=? AND t.expires>?').bind(hash,Date.now()).first()
    if(!row||row.status==='suspended')refuse('這個連結已使用或過期，請向屋主索取新的連結。',403)
    if(action==='link')return reply({name:row.name,username:row.username||''})
    const name=row.username||username(a.username),login=await saveLogin(env,row.member_id,name,credentials(a)),next=await newSession(req,env,row.member_id)
    await txn(env,()=>({value:true,statements:[login,env.DB.prepare('DELETE FROM tokens WHERE member_id=?').bind(row.member_id),endSessions(env,row.member_id),next.statement],
      audit:[{id:row.member_id,name:row.name,action:row.username?'重設密碼':'啟用帳號',target:name}]}))
    return withCookie(reply({ok:true}),next.cookie)
  }
  const me=await session(req,env)
  if(action==='logout'){
    if(me)await env.DB.prepare('DELETE FROM sessions WHERE hash=?').bind(me.hash).run()
    return withCookie(reply({ok:true}),setCookie(req,'tableday','',0))
  }
  if(action==='line')return lineStart(req,env,a,me)
  if(!me)refuse('請重新登入。',401)
  if(action==='logoutOthers'){
    await endSessions(env,me.id,me.hash).run()
    return reply({ok:true})
  }
  if(action==='password'){
    await throttle(env,[['password:'+me.id,10]])
    if(me.password){
      const row=await env.DB.prepare('SELECT hash FROM accounts WHERE member_id=?').bind(me.id).first()
      if(!isHex(a.current,64)||await sealed(me.id,a.current)!==row.hash)refuse('目前的密碼不正確。',403)
    }
    const name=me.username||username(a.username),login=await saveLogin(env,me.id,name,credentials(a))
    await txn(env,s=>({value:true,statements:[login,endSessions(env,me.id,me.hash),clearThrottle(env,'password:'+me.id)],audit:[{id:me.id,name:me.owner?OWNER.name:D.byId(s,me.id)?.name||'',action:'變更密碼'}]}))
    return reply({ok:true})
  }
  if(action==='unlinkLine'){
    if(!me.password)refuse('請先設定帳號密碼，再解除 LINE 連結。')
    const receipts=lineReceiptStore(env)
    await receipts.cleanup()
    await txn(env,s=>{
      const m=D.byId(s,me.id)
      if(m?.kind!=='line')refuse('這個帳號尚未連結 LINE。')
      D.rebind(s,m,'acct:'+m.id);m.kind='web'
      return {value:true,statements:[receipts.invalidateActor(m.id)],audit:[{id:m.id,name:m.name,action:'解除 LINE 連結'}]}
    })
    return reply({ok:true})
  }
  return reply({},404)
}

// LINE Login, authorization code flow. The browser only ever holds a short-lived HttpOnly state cookie.
async function lineStart(req,env,a,me){
  if(!lineLogin(env))refuse('網站尚未開通 LINE 登入。',503)
  if(a.bind&&(!me||me.owner))refuse('請先以會員帳號登入。',403)
  const flow={state:uid(),nonce:uid(),invite:isHex(a.invite,32)?a.invite:'',event:/^\d{1,9}$/.test(a.event)?a.event:'',page:[3,5].includes(a.page)?a.page:0,bind:a.bind?me.id:''}
  const url=new URL('https://access.line.me/oauth2/v2.1/authorize')
  for(const [k,v] of Object.entries({response_type:'code',client_id:env.LINE_LOGIN_CHANNEL_ID,redirect_uri:new URL(req.url).origin+'/api/auth/line/callback',state:flow.state,nonce:flow.nonce,scope:'profile openid',bot_prompt:'normal'}))url.searchParams.set(k,v)
  return withCookie(reply({url:url.href}),setCookie(req,'line',btoa(JSON.stringify(flow)),600))
}
async function lineCallback(req,env){
  const url=new URL(req.url)
  const back=(hash,...cookies)=>withCookie(new Response(null,{status:302,headers:{Location:'/'+(hash?'#'+hash:''),'Cache-Control':'no-store'}}),setCookie(req,'line','',0),...cookies)
  let flow
  try{flow=JSON.parse(atob(cookie(req,'line')))}catch{}
  const returnPage=[3,5].includes(flow?.page)?flow.page:0
  const sorry=text=>back('notice='+encodeURIComponent(text)+(flow?.invite?'&invite='+flow.invite+(flow.event?'&event='+flow.event:''):'')+(returnPage?'&page='+returnPage:''))
  if(!lineLogin(env)||!flow?.state||flow.state!==url.searchParams.get('state'))return sorry('LINE 登入已逾時，請重新登入。')
  if(url.searchParams.has('error'))return sorry(flow.bind?'已取消 LINE 授權，尚未連結。可在「我的空間」重試。':'已取消 LINE 授權，尚未登入。')
  try{
    const call=env.lineFetch||fetch,form=(to,fields)=>call(to,{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)})
    const granted=await form('https://api.line.me/oauth2/v2.1/token',{grant_type:'authorization_code',code:url.searchParams.get('code')||'',redirect_uri:url.origin+'/api/auth/line/callback',client_id:env.LINE_LOGIN_CHANNEL_ID,client_secret:env.LINE_LOGIN_CHANNEL_SECRET})
    if(!granted.ok)return sorry('LINE 未完成登入，請重新授權。')
    const checked=await form('https://api.line.me/oauth2/v2.1/verify',{id_token:(await granted.json()).id_token||'',client_id:env.LINE_LOGIN_CHANNEL_ID,nonce:flow.nonce})
    const p=checked.ok?await checked.json():{}
    if(p.iss!=='https://access.line.me'||String(p.aud)!==String(env.LINE_LOGIN_CHANNEL_ID)||p.nonce!==flow.nonce||!(Number(p.exp)>Date.now()/1000)||!/^U[a-f0-9]{32}$/i.test(p.sub)||typeof p.name!=='string'||!p.name.trim())return sorry('無法驗證 LINE 帳號，請重新登入。')
    const user='line:'+p.sub,name=p.name.trim().slice(0,64)
    if(flow.bind){
      const me=await session(req,env)
      if(me?.id!==flow.bind)return sorry('登入狀態已變更，請重新登入後再連結。')
      await txn(env,s=>{
        const m=D.byId(s,me.id),other=D.actor(s,user)
        if(!m||m.kind==='line')refuse('這個會員已連結 LINE。')
        if(other)refuse('這個 LINE 已是另一位會員「'+other.name+'」，系統不會自動合併，請聯絡屋主。')
        D.rebind(s,m,user,name);D.register(s,user,name,'line')
        return {value:true,audit:[{id:m.id,name,action:'連結 LINE'}]}
      })
      return back('notice='+encodeURIComponent('已連結 LINE，原有報名與帳單都已保留。'))
    }
    if(await suspended(env,user))return sorry('這個帳號已停用，請聯絡屋主。')
    const token=uid(),hash=await sha(token),now=Date.now()
    await txn(env,s=>{
      const known=D.actor(s,user)
      if(!known&&(!flow.invite||flow.invite!==s.invite))refuse('這個 LINE 尚未加入，請使用屋主的邀請連結。若你已有帳號密碼，請先登入，再到「我的空間」連結 LINE。')
      const m=D.register(s,user,name,'line')
      return {value:true,audit:known?[]:[{id:m.id,name,action:'註冊會員',target:'LINE'}],statements:[
        env.DB.prepare('INSERT INTO accounts(member_id,created,last_login) VALUES(?1,?2,?2) ON CONFLICT(member_id) DO UPDATE SET last_login=excluded.last_login').bind(m.id,now),
        env.DB.prepare('INSERT INTO sessions(hash,member_id,created,seen,expires) VALUES(?,?,?,?,?)').bind(hash,m.id,now,now,now+SESSION)]}
    })
    return back(flow.event?'event='+flow.event:returnPage?'page='+returnPage:'',setCookie(req,'tableday',token,180*86400))
  }catch(e){
    if(!/[\u3400-\u9fff]/.test(e.message))console.error(e)
    return sorry(/[\u3400-\u9fff]/.test(e.message)?e.message:'LINE 登入暫時無法使用，請稍後再試。')
  }
}
const suspended=async(env,user)=>!!await ready(env,async()=>await env.DB.prepare("SELECT count(*) n FROM members m JOIN accounts a ON a.member_id=m.id WHERE m.user=? AND a.status='suspended'").bind(user).first('n')??0)

const LABELS={profile:'變更名稱',join:'報名',attend:'修改報名',leave:'取消報名',waitlist:'加入候補',leaveWaitlist:'取消候補',propose:'申請開團',acceptRequest:'承接開團',save:'儲存活動',cancelEvent:'取消活動',
  add:'代為報名',remove:'移除報名',party:'調整人數',linkSeat:'報名連結會員',waitApprove:'核准候補',waitRemove:'移除候補',waitMove:'調整候補',claim:'申請核銷',claimMany:'申請核銷',approveClaims:'確認收款',review:'審核',remind:'提醒未繳',
  pay:'變更收費狀態',foodPaid:'變更餐費收款',receipt:'匯入外送單',manual:'新增外送單',linkDiners:'餐費連結會員',linkFood:'餐費連結會員',method:'變更分攤方式',rename:'變更點餐人',deleteOrder:'刪除外送單',
  expense:'儲存支出',deleteExpense:'刪除支出',ratios:'調整預算',role:'變更會員等級',invite:'更換邀請連結',saveWish:'儲存許願',removeWish:'移除許願',grantWish:'核准許願'}
// Described before the change is applied, while deleted records can still be named.
function describe(s,a){
  const find=(list,id)=>list.find(x=>x.id===id)
  const event=s.events.find(e=>e.code===(a.code||a.event?.code)),person=event&&[...event.people,...event.waitlist].find(p=>p.id===a.person)
  const order=find(s.orders,a.orderId),claim=find(s.claims,a.id),amount=n=>Number.isSafeInteger(n)?D.cash(n):''
  const parts={
    review:()=>[{approved:'核准',rejected:'退回',withdrawn:'撤回'}[a.decision],claim?claim.name+' '+claim.title+' '+amount(claim.amount):find(s.proposals,a.id)?.event.title],
    approveClaims:()=>[a.ids?.length+' 筆',amount(s.claims.filter(c=>a.ids?.includes(c.id)).reduce((n,c)=>n+c.amount,0))],
    claimMany:()=>[a.items?.length+' 筆',a.method],claim:()=>[amount(a.amount),a.method],
    role:()=>[D.byId(s,a.id)?.name,D.roles[a.role]],pay:()=>[{paid:'已收費',free:'免收費',due:'未收費'}[a.state]],foodPaid:()=>[a.name,a.on?'已收款':'未收款'],
    expense:()=>[a.label,amount(a.amount)],deleteExpense:()=>{const x=find(s.expenses,a.id);return [x?.label,amount(x?.amount)]},ratios:()=>[a.month,a.ratios?.join(' / ')],
    acceptRequest:()=>[find(s.proposals,a.id)?.event.title],remind:()=>[a.members?.length+' 位'],manual:()=>[a.order?.shop],grantWish:()=>[a.label,amount(a.amount)],removeWish:()=>[find(s.wishes,a.id)?.title],saveWish:()=>[a.title]
  }[a.type]?.()||[]
  return [event?'#'+event.code+' '+event.title:a.event?.title,person?.name,order?.shop,...parts].filter(v=>typeof v==='string'&&v).join(' · ')
}
const stamp=revision=>revision+':'+D.day()
async function club(req,env,a){
  const me=await session(req,env)
  if(!me)refuse('請重新登入。',401)
  if(a.type==='load'&&a.stamp&&a.stamp===stamp(me.revision))return reply({unchanged:true})
  // Simulated chat and browser-bound LINE linking belong to the self-hosted build.
  if(['bot','bindLine'].includes(a.type))refuse('這項操作不適用於正式網站。')
  if(a.type==='history')return reply(await history(env,me,a.month))
  let tidy=false
  const data=await txn(env,(s,revision)=>{
    tidy=archiveDue(s)
    const m=me.owner?null:D.byId(s,me.id)
    if(!me.owner&&!m)refuse('找不到會員資料，請聯絡屋主。',401)
    const user=m?.user||'host',load=a.type==='load'
    if(a.type==='profile'&&m&&typeof a.name==='string'&&sameName(s,a.name,m.id))refuse('已有同名會員，請換一個能辨識的名稱。')
    const target=load?'':describe(s,a),result=load?'':D.apply(s,a,user,me.owner)
    return {readOnly:load,value:{...D.view(s,user,me.owner),result,stamp:stamp(load?revision:revision+1)},
      audit:LABELS[a.type]?[{id:me.id,name:m?.name||OWNER.name,action:LABELS[a.type],target}]:[]}
  })
  // Once a month, or when a reopened month expires. A failure only means trying again on the next request.
  if(tidy)await archive(env).catch(e=>console.error(e))
  return reply({...data,account:{username:me.username,password:me.password},lineEnabled:lineLogin(env),lineChat:lineChat(env)})
}

// Stored-away bills for one month. Members get their own, those allowed to read payments get the list.
async function history(env,me,month){
  if(typeof month!=='string'||!D.validDate(month+'-01'))refuse('月份不正確。')
  const {s}=await loadState(env),m=me.owner?null:D.byId(s,me.id)
  if(!me.owner&&!m)refuse('找不到會員資料，請聯絡屋主。',401)
  const rows=(await env.DB.prepare("SELECT 'events' t,data FROM events WHERE archived=1 AND date LIKE ?1 UNION ALL SELECT 'orders',data FROM orders WHERE archived=1 AND date LIKE ?1").bind(month+'-%').all()).results
  const pick=t=>rows.filter(r=>r.t===t).map(r=>JSON.parse(r.data)),old={...s,events:pick('events'),orders:pick('orders'),claims:[]}
  return {bills:D.bills(old,m),records:me.owner||D.rights(m.role).paymentRead?D.paymentRecords(old):[]}
}
const plainState=({seen,closed,archivedBefore,reopened,...rest})=>rest
// Monthly copy in KV, apart from the database. The schedule runs daily, so a failed month is retried the next day.
const SAVED='monthly/',KEEP=400*86400
const savedList=async env=>(await env.BACKUPS.list({prefix:SAVED})).keys.map(k=>({month:k.name.slice(SAVED.length),...k.metadata})).sort((a,b)=>b.month.localeCompare(a.month))
async function monthlyBackup(env,now=Date.now()){
  if(!env.BACKUPS)throw Error('BACKUPS is not configured')
  const month=D.day().slice(0,7)
  if((await savedList(env)).some(b=>b.month===month))return null
  const [head,meta,...parts]=await ready(env,()=>env.DB.batch(['SELECT revision FROM ledger WHERE id=1','SELECT key,value FROM meta',...LOADS_ALL].map(q=>env.DB.prepare(q))))
  // Nothing has been saved on this site yet.
  if(!head.results.length||!meta.results.length)return null
  // Rows already hold JSON, so they are joined as text: parsing years of records could exceed the CPU limit.
  const lists=new Map(TABLES.map(([t])=>[t,[]]))
  for(const part of parts)for(const r of part.results)lists.get(r.t).push(r.data)
  const keep=new Set(Object.keys(plainState(Object.fromEntries(meta.results.map(r=>[r.key,1])))))
  const state=[...meta.results.filter(r=>keep.has(r.key)).map(r=>JSON.stringify(r.key)+':'+r.value),...TABLES.map(([t,field])=>JSON.stringify(field)+':['+lists.get(t).join(',')+']')]
  const text='{"format":"tableday-backup","version":1,"exported":'+JSON.stringify(new Date(now).toISOString())+',"state":{'+state.join(',')+'}}'
  const info={at:now,members:lists.get('members').length,events:lists.get('events').length,orders:lists.get('orders').length}
  await env.BACKUPS.put(SAVED+month,text,{metadata:info,expirationTtl:KEEP})
  await auditRow(env,{id:'system',name:'系統',action:'自動備份',target:month+' · '+info.members+' 位會員 · '+info.events+' 場活動'}).run()
  return month
}
// Accepts a site backup, a self-hosted club.json, or the older plain export of a full ledger.
function readBackup(input){
  let s=input?.format==='tableday-backup'?input.state:typeof input?.data==='string'?JSON.parse(input.data):input
  if(!s||typeof s!=='object'||!['events','orders'].every(k=>Array.isArray(s[k]))||!Number.isSafeInteger(s.next))refuse('備份格式不符。')
  if(!Array.isArray(s.members)||s.members.some(m=>!m?.user))refuse('這份檔案缺少會員登入資料，請改用完整備份或伺服器的 club.json。')
  s=Object.fromEntries(['events','orders','next','members','claims','proposals','history','expenses','dinerAliases','reminders','wishes','ratios'].filter(k=>s[k]!==undefined).map(k=>[k,s[k]]))
  D.upgrade(s)
  if(s.members.some(m=>m.kind==='sim'))refuse('這是示範模式的資料，無法匯入正式網站。')
  const id=v=>typeof v==='string'&&/^[a-zA-Z0-9-]{1,80}$/.test(v),text=v=>typeof v==='string'
  for(const h of s.history)h.id??=uid().slice(0,32)
  const unique=(list,key)=>new Set(list.map(x=>x[key])).size===list.length
  const ok=s.members.every(m=>id(m.id)&&m.id!=='owner'&&text(m.name)&&text(m.user))&&unique(s.members,'user')&&
    s.events.every(e=>/^\d{1,9}$/.test(e.code)&&text(e.title)&&D.validDate(e.date)&&[e.start,e.end].every(t=>/^\d\d:\d\d$/.test(t))&&Number.isSafeInteger(e.cap)&&Number.isSafeInteger(e.fee)&&Number.isSafeInteger(e.art)&&[...e.people,...e.waitlist].every(p=>id(p.id)&&text(p.name)))&&
    s.orders.every(o=>id(o.id)&&D.validDate(o.date)&&/^[\d:]*$/.test(o.clock||'')&&Array.isArray(o.items)&&Array.isArray(o.fees)&&Array.isArray(o.paid)&&(o.links||[]).every(l=>text(l.name)&&(!l.id||id(l.id))&&id(l.member))&&unique(o.links||[],'name'))&&
    s.claims.every(c=>id(c.id)&&id(c.ref)&&(!c.batch||id(c.batch))&&Number.isSafeInteger(c.amount))&&s.proposals.every(p=>id(p.id)&&p.event)&&
    s.expenses.every(x=>id(x.id)&&D.validDate(x.date)&&[0,1,2].includes(x.cat)&&Number.isSafeInteger(x.amount))&&s.wishes.every(w=>id(w.id)&&[0,1,2].includes(w.cat)&&Array.isArray(w.votes))&&
    s.dinerAliases.every(x=>id(x.id))&&s.reminders.every(r=>id(r.member))&&s.history.every(h=>id(h.id))&&
    ['orders','claims','proposals','expenses','wishes','members'].every(k=>unique(s[k],'id'))&&unique(s.events,'code')&&s.next>Math.max(0,...s.events.map(e=>+e.code))
  if(!ok)refuse('備份內有不完整或重複的資料，未匯入任何內容。')
  D.view(structuredClone(s),'host',true)
  return s
}
// Send one private request per recipient, never a broadcast or group message.
// Recompute the unpaid rows on the server, and include a non-personal link to the protected member page.
function reminderBody(to,rows,origin){
  const total=D.cash(rows.reduce((n,r)=>n+r.amount,0)),url=origin+'/#page=5'
  const lines=rows.map(r=>r.date+' ｜ '+r.kind+' ｜ '+r.title+(r.count>1?'（'+r.count+' 人）':'')+' ｜ '+D.cash(r.amount))
  const header='揪一桌｜未繳費用提醒\n以下是目前尚未付款、未送核銷的項目：\n'
  const footer='\n合計應付 '+total+'\n已付款後請登入「我的帳單」申請核銷：\n'+url
  let text=header,n=0
  // LINE text is limited to 5,000 UTF-16 code units. Show as many whole lines as fit, with the full total and link.
  while(n<lines.length&&text.length+lines[n].length+footer.length+80<=4800)text+=lines[n++]+'\n'
  if(n<lines.length)text+='其餘 '+(lines.length-n)+' 筆請登入網站查看完整明細。\n'
  return JSON.stringify({to,messages:[{type:'text',text:text+footer,
    quickReply:{items:[{type:'action',action:{type:'uri',label:'申請核銷',uri:url}}]}}]})
}
async function remindViaLine(req,env,id){
  if(!linePush(env)||!secure(req))refuse('LINE 主動提醒尚未啟用，請先確認正式 HTTPS、LINE 登入與私訊設定。',503)
  if(typeof id!=='string'||!id||id.length>80)refuse('請選擇一位會員。')
  const {s,revision}=await loadState(env),m=D.byId(s,id)
  if(!m||m.kind!=='line'||!/^line:U[a-f0-9]{32}$/i.test(m.user))return {status:'skipped',reason:'尚未連結 LINE'}
  if(await suspended(env,m.user))return {status:'skipped',reason:'會員已停用'}
  const rows=D.bills(s,m).filter(b=>!b.paid&&!b.waiting)
  if(!rows.length)return {status:'skipped',reason:'沒有待付款項'}
  const body=reminderBody(m.user.slice(5),rows,new URL(req.url).origin),recipient=await sha(m.user),memberHash=await sha('member:'+id),fingerprint=await sha(body)
  const now=Date.now(),key=crypto.randomUUID(),lease=crypto.randomUUID()
  // Reserve a retry key *before* any network call. Concurrent requests cannot both acquire a lease.
  // Keep the same fingerprint, recipient, request body and retry key on a retry; never retry old bill details.
  // Both the stable member digest and recipient digest independently enforce the cooldown across rebindings.
  // The ledger revision check also closes the gap between loading dues and reserving a delivery.
  let reservation
  const reserve=()=>env.DB.prepare(`INSERT INTO line_reminder_deliveries(recipient,member_hash,retry_key,fingerprint,started,attempted,status,lease)
    SELECT ?1,?12,?2,?3,?4,?4,'sending',?5
    WHERE EXISTS(SELECT 1 FROM ledger WHERE id=1 AND revision=?6)
      AND EXISTS(SELECT 1 FROM members WHERE id=?7 AND user=?8)
      AND NOT EXISTS(SELECT 1 FROM accounts WHERE member_id=?7 AND status='suspended')
      AND NOT EXISTS(SELECT 1 FROM line_reminder_deliveries WHERE member_hash=?12 AND recipient<>?1 AND attempted>?9)
    ON CONFLICT(recipient) DO UPDATE SET
      retry_key=CASE WHEN attempted<=?9 THEN excluded.retry_key ELSE retry_key END,
      member_hash=excluded.member_hash,
      fingerprint=excluded.fingerprint,
      started=CASE WHEN attempted<=?9 THEN excluded.started ELSE started END,
      attempted=excluded.attempted,status='sending',lease=excluded.lease
    WHERE attempted<=?9 OR (member_hash=excluded.member_hash AND fingerprint=excluded.fingerprint AND status IN ('retry','sending') AND attempted<=?10 AND started>?11)
    RETURNING retry_key`).bind(recipient,key,fingerprint,now,lease,revision,id,m.user,now-DAY,now-MINUTE,now-DAY+5*MINUTE,memberHash).first()
  try{reservation=await reserve()}catch(e){
    // Existing deployments need only this additive migration, not a destructive schema reset.
    if(!/no such table/i.test(e.message))throw e
    await env.DB.batch(SCHEMA.filter(q=>q.startsWith('CREATE TABLE IF NOT EXISTS line_reminder_deliveries(')||q.startsWith('CREATE INDEX IF NOT EXISTS line_reminder_member ON ')).map(q=>env.DB.prepare(q)))
    reservation=await reserve()
  }
  if(!reservation){
    const old=await env.DB.prepare('SELECT recipient,member_hash,status,fingerprint,started,attempted FROM line_reminder_deliveries WHERE recipient=? OR member_hash=? ORDER BY attempted DESC LIMIT 1').bind(recipient,memberHash).first()
    const reason=old?.status==='accepted'&&old.attempted>now-DAY?'24 小時內已提醒':(old?.recipient!==recipient||old?.member_hash!==memberHash)&&old?.attempted>now-DAY?'LINE 綁定已變動，為避免重複請改用網頁提醒':old?.fingerprint!==fingerprint&&old?.attempted>now-DAY?'帳款已變動，為避免重複請改用網頁提醒':old?.status==='rejected'&&old.attempted>now-DAY?'上次推播遭拒，請檢查 LINE 設定或額度':old?.attempted>now-MINUTE?'處理中或冷卻時間內，請稍候再試':'帳款已變動或重試期限已到，請重新整理'
    return {status:'skipped',reason}
  }
  // Network errors and server failures are ambiguous. Only official accepted responses are marked accepted.
  // A 409 with LINE's accepted-request-id proves the same retry key was previously accepted.
  let status='retry',reason='LINE 暫時無法確認，保留原重試識別碼，請至少 1 分鐘後再試'
  try{
    const res=await (env.lineFetch||fetch)('https://api.line.me/v2/bot/message/push',{method:'POST',
      headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN,'X-Line-Retry-Key':reservation.retry_key},
      body,signal:AbortSignal.timeout(10000)})
    if(res.ok||res.status===409&&res.headers.get('x-line-accepted-request-id')){
      status='accepted';reason='LINE 已接受請求（不保證會員實際收到）'
    }else if(res.status>=400&&res.status<500&&res.status!==429&&res.status!==409){
      status='rejected';reason='LINE 拒絕請求，請檢查頻道設定（HTTP '+res.status+'）'
    }else if(res.status===429)reason='LINE 額度或頻率受限，請先檢查再重試'
  }catch{}
  // If this worker dies after push, the lease expires and subsequent retries use the same key.
  const saved=await env.DB.prepare('UPDATE line_reminder_deliveries SET status=? WHERE recipient=? AND lease=? RETURNING recipient').bind(status,recipient,lease).first()
  if(saved&&status==='accepted'){
    // A successful owner operation also enables the existing web reminder with the latest eligible rows.
    // If bills were settled in the meantime, there is no web reminder to create.
    try{await txn(env,current=>{
      const due=D.dues(current).find(d=>d.id===id)
      if(due)D.apply(current,{type:'remind',members:[id]},'host',true)
      return {value:true,audit:[{...OWNER,action:'LINE 未繳提醒',target:m.name+' · '+rows.length+' 筆'}]}
    })}catch{reason+='；網頁提醒未更新，請使用原網頁提醒功能'}
  }
  return {status,reason}
}

async function admin(req,env,a){
  const me=await session(req,env)
  if(!me)refuse('請重新登入。',401)
  if(!me.owner)refuse('只有屋主可以使用後台。',403)
  const now=Date.now(),log=(action,target)=>[{...OWNER,action,target}]
  const member=s=>D.byId(s,a.id)||refuse('找不到會員，請重新整理。')
  const link=async id=>{
    const token=uid()
    return {url:new URL(req.url).origin+'/#reset='+token,statements:[env.DB.prepare('DELETE FROM tokens WHERE member_id=?').bind(id),env.DB.prepare('INSERT INTO tokens(hash,member_id,expires) VALUES(?,?,?)').bind(await sha(token),id,now+DAY)]}
  }
  switch(a.type){
  case 'load':{
    const [accounts,sessions,audit,ledger]=await env.DB.batch([
      env.DB.prepare('SELECT member_id id,username,status,hash IS NOT NULL password,created,last_login lastLogin FROM accounts'),
      env.DB.prepare('SELECT member_id id,count(*) n,max(seen) seen FROM sessions WHERE expires>? GROUP BY member_id').bind(now),
      env.DB.prepare('SELECT id,at,actor_name name,action,target FROM audit ORDER BY id DESC LIMIT 8'),env.DB.prepare('SELECT revision,created,(SELECT count(*) FROM events) events,(SELECT count(*) FROM orders) orders,(SELECT count(*) FROM events WHERE archived=1)+(SELECT count(*) FROM orders WHERE archived=1) archived FROM ledger')])
    return reply({accounts:accounts.results,sessions:sessions.results,audit:audit.results,
      system:{size:ledger.meta?.size_after||0,revision:ledger.results[0].revision,...ledger.results[0],lineLogin:lineLogin(env),lineChat:lineChat(env),linePush:linePush(env)&&secure(req),lineOwner:!!env.LINE_ADMIN_USER_ID,callback:new URL(req.url).origin+'/api/auth/line/callback',webhook:new URL(req.url).origin+'/api/line/webhook'}})
  }
  case 'lineReminder':return reply(await remindViaLine(req,env,a.id))
  case 'audit':{
    const before=Number.isSafeInteger(a.before)?a.before:Number.MAX_SAFE_INTEGER,q=typeof a.q==='string'?a.q.trim().slice(0,40):''
    const rows=await env.DB.prepare('SELECT id,at,actor_name name,action,target FROM audit WHERE id<?1 AND (?2=\'\' OR instr(lower(actor_name||\' \'||action||\' \'||target),lower(?2))>0) ORDER BY id DESC LIMIT 51').bind(before,q).all()
    return reply({rows:rows.results.slice(0,50),more:rows.results.length>50})
  }
  case 'addMember':{
    const id=uid().slice(0,32),l=await link(id)
    await txn(env,s=>{
      const m=D.register(s,'acct:'+id,a.name,'web')
      m.id=id
      if(sameName(s,m.name,id))refuse('已有同名會員，請換一個能辨識的名稱。')
      return {value:true,statements:l.statements,audit:log('新增會員',m.name)}
    })
    return reply({id,url:l.url})
  }
  case 'resetLink':{
    const l=await link(a.id)
    await txn(env,s=>({value:true,statements:l.statements,audit:log('產生登入連結',member(s).name)}))
    return reply({url:l.url})
  }
  case 'renameMember':
    await txn(env,s=>{
      const m=member(s),old=m.name
      if(m.kind==='line')refuse('LINE 顯示名稱會自動更新，無法在這裡修改。')
      D.register(s,m.user,a.name,'web')
      if(sameName(s,m.name,m.id))refuse('已有同名會員，請換一個能辨識的名稱。')
      return {value:true,audit:log('修改會員名稱',old+' → '+m.name)}
    })
    return reply({ok:true})
  case 'suspend':{
    if(typeof a.on!=='boolean')refuse('操作不正確。')
    const receipts=lineReceiptStore(env)
    if(a.on)await receipts.cleanup()
    await txn(env,s=>{
      const m=member(s)
      return {value:true,audit:log(a.on?'停用會員':'恢復會員',m.name),statements:[
        env.DB.prepare('INSERT INTO accounts(member_id,status,created) VALUES(?,?,?) ON CONFLICT(member_id) DO UPDATE SET status=excluded.status').bind(m.id,a.on?'suspended':'active',now),
        ...(a.on?[endSessions(env,m.id),env.DB.prepare('DELETE FROM tokens WHERE member_id=?').bind(m.id),receipts.invalidateActor(m.id)]:[])]}
    })
    return reply({ok:true})
  }
  case 'signOut':
    await txn(env,s=>({value:true,statements:[endSessions(env,member(s).id)],audit:log('登出會員裝置',member(s).name)}))
    return reply({ok:true})
  case 'reopen':{
    if(typeof a.month!=='string'||!D.validDate(a.month+'-01'))refuse('月份不正確。')
    await txn(env,s=>{
      if(!s.closed[a.month])refuse('這個月份沒有封存的帳目。')
      delete s.closed[a.month];s.reopened[a.month]=now+7*DAY
      return {value:true,audit:log('重新開啟月份',a.month),statements:['events','orders'].map(t=>env.DB.prepare('UPDATE '+t+' SET archived=0 WHERE archived=1 AND date LIKE ?').bind(a.month+'-%'))}
    })
    return reply({ok:true})
  }
  case 'backup':{
    const state=await txn(env,s=>({value:plainState(s),audit:log('下載備份')}),true)
    return reply({format:'tableday-backup',version:1,exported:new Date(now).toISOString(),state})
  }
  case 'savedBackups':return reply({on:!!env.BACKUPS,list:env.BACKUPS?await savedList(env):[]})
  case 'savedBackup':{
    if(typeof a.month!=='string'||!/^\d{4}-\d\d$/.test(a.month))refuse('月份不正確。')
    const text=await env.BACKUPS?.get(SAVED+a.month)
    if(!text)refuse('找不到這份備份，請重新整理。',404)
    await auditRow(env,{...OWNER,action:'下載自動備份',target:a.month}).run()
    return new Response(text,{headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
  }
  case 'restore':{
    const next=readBackup(a.backup),receipts=lineReceiptStore(env)
    // Do not redeliver a balance or transaction result computed from the replaced ledger.
    // Keep the event tombstones to prevent accidental re-execution after restoration.
    await receipts.cleanup()
    const value=await txn(env,s=>{
      const keep={invite:s.invite,seen:s.seen,archivedBefore:''}
      for(const k of Object.keys(s))delete s[k]
      Object.assign(s,D.fresh(),structuredClone(next),keep)
      return {statements:[...ARCHIVED.map(t=>env.DB.prepare('UPDATE '+t+' SET archived=0 WHERE archived=1')),receipts.invalidate()],value:{members:s.members.length,events:s.events.length,orders:s.orders.length},audit:log('還原備份',s.members.length+' 位會員 · '+s.events.length+' 場活動')}
    },true)
    return reply(value)
  }
  }
  return reply({},404)
}

const notFound='<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>找不到頁面｜揪一桌</title><link rel="stylesheet" href="/site.css"><main class="wrap onboarding"><section class="panel"><h2>找不到這個頁面</h2><p>網址可能已變更。</p><p><a href="/">回到首頁</a></p></section></main></html>'
export default {
  // A thrown error marks the run as failed in the Cloudflare dashboard.
  async scheduled(_event,env){try{await lineReceiptStore(env).cleanup()}finally{await monthlyBackup(env)}},
  async fetch(req,env){
    const url=new URL(req.url),path=url.pathname
    env={...env,PDF_ON_WEB:true,WEB_RECEIPT_URL:url.origin+'/#page=3',WEB_HOME_URL:url.origin+'/',WEB_BILLS_URL:url.origin+'/#page=5',LINE_TEST_USER_ID:'',isSuspended:user=>suspended(env,user)}
    if(!path.startsWith('/api/'))return new Response(notFound,{status:404,headers:{'Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'}})
    try{
      if(path==='/api/auth/line/callback'&&req.method==='GET')return await lineCallback(req,env)
      if(req.method!=='POST')return reply({},405)
      if(path==='/api/line/webhook')return await webhook(req,{...env,lineReceipts:lineReceiptStore(env)})
      // Cookies are only honoured for requests made by this site itself.
      if(req.headers.get('origin')!==url.origin)return reply({error:'請從網站操作。'},403)
      let a
      try{a=JSON.parse(new TextDecoder().decode(await readLimited(req,path==='/api/admin'?15000000:100000)))}catch{refuse('資料格式不正確或檔案太大。')}
      if(!a||typeof a!=='object')refuse('資料格式不正確。')
      if(path==='/api/club')return await club(req,env,a)
      if(path==='/api/admin')return await admin(req,env,a)
      if(path.startsWith('/api/auth/'))return await auth(req,env,path.slice(10),a)
      return reply({},404)
    }catch(e){
      const known=/[\u3400-\u9fff]/.test(e.message)
      if(!known)console.error(e)
      return reply({error:known?e.message:'系統暫時無法處理，請稍後再試。'},e.status||(known?400:500))
    }
  }
}
