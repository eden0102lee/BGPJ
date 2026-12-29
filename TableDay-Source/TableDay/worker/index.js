// D1 CAS keeps the last seat, payments and duplicate checks atomic.
const D=tableDay(), encoder=new TextEncoder()
const reply=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=UTF-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}})
const signature=async(bytes,sig,secret)=>{
  try{
    const key=await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['verify'])
    return await crypto.subtle.verify('HMAC',key,Uint8Array.from(atob(sig),c=>c.charCodeAt(0)),bytes)
  }catch{return false}
}
async function readLimited(response,max){
  if(Number(response.headers.get('content-length'))>max)throw Error('檔案太大。')
  const reader=response.body?.getReader();if(!reader)throw Error('內容為空。')
  let size=0;const parts=[]
  for(;;){
    const {done,value}=await reader.read()
    if(done)break
    if((size+=value.length)>max){await reader.cancel();throw Error('檔案太大。')}
    parts.push(value)
  }
  const data=new Uint8Array(size);let pos=0
  for(const v of parts){data.set(v,pos);pos+=v.length}
  return data
}
async function txn(env,fn){
  for(let i=0;i<8;i++){
    const row=await env.DB.prepare('SELECT revision,data FROM club WHERE id=1').first()
    const s=row?JSON.parse(row.data):D.fresh(),revision=row?.revision||0
    const result=fn(s,revision)
    if(result.readOnly&&row)return result.value
    const next=JSON.stringify(s)
    if(encoder.encode(next).length>1900000)throw Error('此空間即將達到資料上限，請先備份並整理歷史活動。')
    const op=row?env.DB.prepare('UPDATE club SET revision=revision+1, data=? WHERE id=1 AND revision=?').bind(next,revision):env.DB.prepare('INSERT OR IGNORE INTO club (id,revision,data) VALUES (1,1,?)').bind(next)
    const saved=await op.run()
    if(saved.meta.changes)return result.value
  }
  throw Error('同時操作人數較多，請再試一次。')
}
const hasLogin=env=>!!(env.NODE_SERVICE&&env.LINE_LOGIN_CHANNEL_ID&&env.LIFF_ID)
async function verifyLine(req,env){
  const idToken=req.headers.get('x-line-id-token')
  if(!idToken||idToken.length>8000)throw Error('請先登入 LINE。')
  const res=await (env.lineFetch||fetch)('https://api.line.me/oauth2/v2.1/verify',{
    method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({id_token:idToken,client_id:env.LINE_LOGIN_CHANNEL_ID})
  })
  if(!res.ok)throw Error('LINE 登入已過期，請重新登入。')
  const data=await res.json()
  if(data.iss!=='https://access.line.me'||String(data.aud)!==String(env.LINE_LOGIN_CHANNEL_ID)||!(Number(data.exp)>Date.now()/1000)||!/^U[a-f0-9]{32}$/i.test(data.sub)||typeof data.name!=='string'||!data.name.trim())throw Error('無法驗證 LINE 帳號或名稱，請確認授權。')
  return {user:'line:'+data.sub,name:data.name.trim()}
}
async function sendLine(env,token,text,quick=[]){
  const message={type:'text',text:text.slice(0,4800)}
  if(quick.length)message.quickReply={items:quick.map(([label,data])=>({type:'action',action:{type:'postback',label:label.slice(0,20),data,displayText:label}}))}
  const response=await (env.lineFetch||fetch)('https://api.line.me/v2/bot/message/reply',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN},body:JSON.stringify({replyToken:token,messages:[message]})})
  if(!response.ok)throw Error('LINE 回覆未送達。')
}
async function fetchProfile(env,userId,group=''){
  const path=group?'group/'+encodeURIComponent(group)+'/member/':'profile/'
  try{
    const r=await (env.lineFetch||fetch)('https://api.line.me/v2/bot/'+path+encodeURIComponent(userId),{headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN}})
    if(!r.ok)return null
    const v=await r.json()
    return v.userId===userId&&typeof v.displayName==='string'&&v.displayName.trim()?v.displayName.trim():null
  }catch{return null}
}
async function handleLine(evt,env){
  // Never reply to a group or room, including file messages, postbacks and mentions.
  if(evt.source?.type!=='user'||evt.mode==='standby'||!evt.replyToken||!evt.source.userId)return
  const msg=evt.type==='postback'?{type:'text',text:evt.postback?.data}:evt.type==='message'?evt.message:null
  if(!msg||!['text','file'].includes(msg.type))return
  if(msg.type==='text'&&(typeof msg.text!=='string'||msg.text.length>350))return
  const id=evt.source.userId,tester=env.LINE_TEST_USER_ID
  if(tester&&(!env.NODE_SERVICE||tester!==id))return
  const user='line:'+id,host=!tester&&!!env.LINE_ADMIN_USER_ID&&id===env.LINE_ADMIN_USER_ID
  const fingerprint=evt.webhookEventId||msg.id
  if(!fingerprint)return
  const command=(msg.text||'').trim(),joinKey=command.match(/^加入\s+([a-f0-9]{32})$/i)?.[1]||''
  const access=await txn(env,s=>{
    D.upgrade(s)
    return {readOnly:true,value:{dup:s.seen.includes(fingerprint),known:!!D.actor(s,user),valid:!!joinKey&&s.invite===joinKey}}
  })
  if(access.dup)return
  let display='',allowed=!!tester,order=null,answer=''
  if(!host){
    if(!allowed&&!access.known&&!access.valid&&env.LINE_GROUP_ID){
      display=await fetchProfile(env,id,env.LINE_GROUP_ID)
      allowed=!!display
    }
    if(access.known||access.valid||allowed){
      if(!display&&(!access.known||/^(?:報名|參加|\+1|開團|新增活動|更新名稱|加入)/.test(command)))display=await fetchProfile(env,id)
      if(!display&&!access.known)answer='請先加官方帳號好友並同意提供 LINE 名稱，再傳送一次邀請指令。'
    }else answer='這是信義桌遊小屋的私訊助手。請向屋主取得「加入」邀請指令，私訊傳送一次即可。'
  }
  if(msg.type==='file'&&!answer){
    if(!/\.pdf$/i.test(msg.fileName||'')||msg.fileSize>5242880)answer='請上傳 5 MB 以內的 Uber Eats PDF 電子明細。'
    else{
      const response=await (env.lineFetch||fetch)('https://api-data.line.me/v2/bot/message/'+encodeURIComponent(msg.id)+'/content',{headers:{Authorization:'Bearer '+env.LINE_CHANNEL_ACCESS_TOKEN}})
      if(!response.ok)throw Error('LINE 附件下載失敗。')
      try{order=D.R.parse(await D.R.extract(await readLimited(response,5242880)))}
      catch{answer='明細格式或金額無法核對，這筆未入帳。請到網站檢查或手動補登。'}
    }
  }
  const output=await txn(env,s=>{
    D.upgrade(s)
    if(s.seen.includes(fingerprint))return {readOnly:true,value:null}
    let out=answer,buttons=[]
    const canUse=host||!!D.actor(s,user)||allowed||s.invite===joinKey
    try{
      if(!out&&!canUse)out='這份邀請已失效。'
      if(!out&&!host&&display)D.register(s,user,display,'line')
      if(order){
        const o=D.addOrder(s,order,'line');o.creator=host?'owner':D.actor(s,user).id;o.creatorName=host?'屋主':D.actor(s,user).name
        out='已整理 '+o.date+' 的外送單\n'+D.bill(o)+'\n請到網站將點餐人連結至會員，朋友即可查帳。'
      }else if(!out&&/^分帳(?:\s|$)/.test(command)){
        const d=command.split(/\s+/)[1]||D.day()
        out=s.orders.filter(o=>o.date===d&&(host||o.creator===D.actor(s,user)?.id)).map(D.bill).join('\n\n')||'這天尚無外送單。'
      }else if(!out)out=D.bot(s,command,user,'',host)
    }catch(e){out=e.message}
    if(host||D.actor(s,user))buttons=D.quick(s,user,host,command)
    s.seen.push(fingerprint);s.seen=s.seen.slice(-800)
    return {value:{out,buttons}}
  })
  if(output){
    if(tester)env.lineSignal?.('private')
    await sendLine(env,evt.replyToken,(tester?'【單人測試】\n':'')+output.out,output.buttons)
    if(tester)env.lineSignal?.('reply')
  }
}
async function webhook(req,env,ctx){
  if(!env.LINE_CHANNEL_SECRET||!env.LINE_CHANNEL_ACCESS_TOKEN)return reply({error:'尚未設定 LINE'},503)
  const bytes=await readLimited(req,1024*1024)
  if(!await signature(bytes,req.headers.get('x-line-signature')||'',env.LINE_CHANNEL_SECRET))return reply({},401)
  let parsed
  try{parsed=JSON.parse(new TextDecoder().decode(bytes))}catch{return reply({},400)}
  if(!Array.isArray(parsed.events))return reply({},400)
  if(env.LINE_BOT_ID&&env.LINE_BOT_ID!==parsed.destination)return reply({},403)
  if(!parsed.events.length)env.lineSignal?.('verify')
  async function processBatch(){for(const ev of parsed.events)await handleLine(ev,env)}
  // Reply 200 once the database is updated. Network failures return 5xx so LINE can retry.
  try{await processBatch()}catch{return reply({error:'請稍後重試'},502)}
  return reply({ok:true})
}
export default {
  async fetch(req,env,ctx){
    const url=new URL(req.url),path=url.pathname
    if(path==='/'&&req.method==='GET')return new Response(SHELL,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','X-Frame-Options':'SAMEORIGIN','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline' https://static.line-scdn.net; connect-src 'self' https://*.line.me https://*.line-scdn.net; base-uri 'none'; form-action 'self'"}})
    if(path==='/api/line/config'&&req.method==='GET')return reply({liffId:hasLogin(env)?env.LIFF_ID:'',incomplete:!hasLogin(env)&&!!(env.LIFF_ID||env.LINE_LOGIN_CHANNEL_ID)})
    if(req.method!=='POST')return reply({},404)
    try{
      if(path==='/api/line/webhook')return await webhook(req,env,ctx)
      if(path!=='/api/club'&&path!=='/api/pdf')return reply({},404)
      if(req.headers.has('origin')&&req.headers.get('origin')!==url.origin)return reply({},403)
      const token=req.headers.get('x-table-user')||'',invite=req.headers.get('x-invite')||''
      if(!/^[a-f0-9]{32}$/.test(token))return reply({},403)
      const lineRequest=!!invite||req.headers.has('x-line-id-token')
      if(lineRequest&&!hasLogin(env)&&(env.LIFF_ID||env.LINE_LOGIN_CHANNEL_ID||req.headers.has('x-line-id-token')))
        return reply({error:'LINE 登入設定不完整，請聯絡屋主。'},503)
      const profile=lineRequest&&hasLogin(env)?await verifyLine(req,env):null
      if(lineRequest&&env.LINE_TEST_USER_ID&&profile?.user!=='line:'+env.LINE_TEST_USER_ID)return reply({error:'單人測試期間，網站只接受屋主和指定的 LINE 測試者登入。'},403)
      const user=profile?.user||'web:'+token
      const owner=env.NODE_SERVICE?null:req.headers.get('oai-authenticated-user-id')
      const adminOf=s=>!lineRequest&&!!(env.LOCAL_ADMIN || (env.ADMIN_KEY&&req.headers.get('x-admin')===env.ADMIN_KEY) || (owner && owner===(env.SITE_OWNER_ID||s.owner)))
      const allowed=s=>invite?invite===s.invite:profile?!!D.actor(s,user):adminOf(s)
      if(path==='/api/pdf'){
        if(!await txn(env,s=>({readOnly:true,value:allowed(s)})))return reply({},403)
        const bytes=await readLimited(req,5242880)
        let t
        try{t=await D.R.extract(bytes)}catch{return reply({error:'無法讀取電子明細，請改用含文字的 PDF。'},422)}
        const order=D.R.parse(t)
        return reply({order})
      }
      const a=JSON.parse(new TextDecoder().decode(await readLimited(req,100000)))
      const data=await txn(env,s=>{
        // Only an authenticated visitor of the initial owner-private Site may initialize ownership.
        const init=!lineRequest&&owner&&!s.owner&&!env.SITE_OWNER_ID&&!env.ADMIN_KEY&&a.type==='load'&&!invite
        if(init)s.owner=owner
        const admin=adminOf(s)&&!invite
        D.upgrade(s)
        if(!allowed(s))return {readOnly:true,value:null}
        const previous=profile&&invite&&D.actor(s,'web:'+token)
        const bind=a.type==='bindLine'
        if(bind&&(!previous||previous.kind!=='web'||previous.id!==a.member||D.actor(s,user)))
          throw Error('會員狀態已變更，請重新登入。')
        if(previous&&!D.actor(s,user)){
          if(!bind){
            if(a.type!=='load')throw Error('請先確認綁定。')
            return {readOnly:true,value:{pendingLink:{id:previous.id,name:previous.name,lineName:profile.name}}}
          }
          // Preserve member/seat IDs used by payments, claims, orders and aliases.
          for(const e of s.events)for(const seat of [...e.people,...e.waitlist]){
            if(seat.user===previous.user){seat.user=user;seat.name=profile.name}
          }
          previous.user=user
          D.register(s,user,profile.name,'line')
        }
        const changed=!!profile&&D.actor(s,user)?.name!==profile.name
        if(changed)D.register(s,user,profile.name,'line')
        const result=bind?'已綁定 LINE':a.type==='load'?'':D.apply(s,a,user,admin)
        return {readOnly:a.type==='load'&&!init&&!changed,value:{...D.view(s,user,admin),result,lineTest:!!env.LINE_TEST_USER_ID,lineEnabled:hasLogin(env),connected:admin&&!!(env.LINE_CHANNEL_SECRET&&env.LINE_CHANNEL_ACCESS_TOKEN&&(env.LINE_ADMIN_USER_ID||env.LINE_TEST_USER_ID))}}
      })
      if(data?.admin&&env.LOCAL_LINE_SETUP)data.localLineSetup=true
      return data?reply(data):reply({error:profile&&!invite?'此 LINE 尚未加入，請先使用屋主的活動邀請連結。':'請使用有效的活動邀請連結。'},403)
    }catch(e){return reply({error:/[\u3400-\u9fff]/.test(e.message)?e.message:'要求無法完成，請重新整理再試。'},400)}
  }
}
