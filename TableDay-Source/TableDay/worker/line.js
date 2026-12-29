// Shared by the self-hosted worker and the production site. Each build supplies its own txn().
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
  const user='line:'+id
  if(await env.isSuspended?.(user))return
  const host=!tester&&!!env.LINE_ADMIN_USER_ID&&id===env.LINE_ADMIN_USER_ID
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
  // Hosted Workers parse receipt PDFs in the browser; self-hosted Node still imports private LINE attachments.
  const receiptHelp=env.PDF_ON_WEB?'請登入網站的「外送分帳」匯入 5 MB 以內的 Uber Eats PDF 電子明細（LINE 私訊不支援直接匯入）。'+(env.WEB_RECEIPT_URL?'\n'+env.WEB_RECEIPT_URL:''):undefined
  if(msg.type==='file'&&!answer){
    if(env.PDF_ON_WEB)answer='這份附件未入帳。'+receiptHelp+'\n確認明細後即可分給朋友。'
    else if(!/\.pdf$/i.test(msg.fileName||'')||msg.fileSize>5242880)answer='請上傳 5 MB 以內的 Uber Eats PDF 電子明細。'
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
    let out=answer,buttons=[],done=false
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
      }else if(!out){out=D.bot(s,command,user,'',host,receiptHelp);done=true}
    }catch(e){out=e.message}
    if(host||D.actor(s,user))buttons=D.quick(s,user,host,command)
    s.seen.push(fingerprint);s.seen=s.seen.slice(-800)
    // The production site records who changed what. The self-hosted worker ignores this field.
    const audit=done&&/^(?:報名|參加|\+1|取消|-1|候補|同行|到離|備註|承接|核准|退回|申請核銷|已付款|我已付款|開團|新增活動|申請活動)/.test(command)?[{id:host?'owner':D.actor(s,user)?.id||'',name:host?'屋主':D.actor(s,user)?.name||'',action:'LINE 私訊',target:command.slice(0,80)}]:[]
    return {value:{out,buttons},audit}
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
