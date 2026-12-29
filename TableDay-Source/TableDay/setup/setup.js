'use strict'
const el=id=>document.getElementById(id)
const show=(id,on)=>{el(id).hidden=!on}
const put=(id,text)=>{el(id).textContent=text}
let state=null, busy=false, editing=false, polling=false
function issue(text){
  put('alert',text)
  show('alert',!!text)
  if(text)el('alert').scrollIntoView({block:'nearest'})
}
async function request(action,body={}){
  let response
  try{
    response=await fetch('/local/'+action,{method:'POST',credentials:'same-origin',cache:'no-store',
      headers:{'Content-Type':'application/json','X-TableDay-Setup':'1'},body:JSON.stringify(body)})
  }catch{throw Error('本機服務沒有回應。請確認 Start-LINE.cmd 仍在執行。')}
  if(response.status===403)throw Error('本機工作階段已過期，請重新整理。')
  const data=await response.json()
  if(!response.ok)throw Error(data.error||'檢查未完成，請稍後重試。')
  return data
}
function stage(id,ok,message,current){
  const item=el('stage'+id)
  item.className=ok?'ok':current?'current':''
  item.querySelector('small').textContent=message
}
function render(s){
  state=s
  const run=s.running,addr=!!s.endpoint
  const verified=s.verify>0||s.private>0
  const enabled=s.target==='same'&&s.enabled
  const replied=s.reply>0
  show('credentials',!run)
  show('prereq',!run&&!s.hasCloudflared)
  for(const k of ['connected','addressPanel','endnote'])show(k,run)
  show('instructions',run&&addr)
  show('preview',!run)
  show('diag',false)
  put('state',!run?'待設定':replied?'已回覆私訊':verified?'已收到事件':'接收中')
  el('state').classList.toggle('live',run)
  stage('Bot',run,run?s.bot:'等待頻道資料',!run)
  stage('Hook',verified,s.checked?'空白事件已通過本機驗證':verified?'已收到簽章有效的事件':addr?'等待接收端驗證':'等待 HTTPS 網址',run&&!verified)
  const targetText=!run?'尚未核對啟用狀態':enabled?'網址一致，已啟用':s.target==='different'?'現有網址不同':s.target==='same'?'尚未啟用':s.target==='empty'?'尚未設定網址':s.target==='existing'?'頻道已有網址':'請至後台確認'
  stage('Active',enabled,targetText,verified&&!enabled)
  stage('Message',replied,replied?'LINE 已接受 '+s.reply+' 次回覆':s.private?'已收到指定帳號的私訊':'等待首次私訊與回覆',enabled&&!replied)
  if(!run)return
  put('bot',s.bot)
  put('profile',s.profile?'已從 LINE 讀取指定測試者的個人檔案。':'尚未讀到測試者資料。請加官方帳號為好友，並核對同頻道的 Your user ID。')
  put('directions','在個人 LINE 加官方帳號為好友，私訊「活動」。'+(s.code?'再傳「參加 '+s.code+' +2」及「帳單」，確認 3 席合計 NT$300。若已報名，可直接查帳單。':'先在測試帳本新增一場活動，再私訊報名及查詢「帳單」。'))
  const note={
    unknown:'未能讀取目前的 Webhook，請先到 LINE 後台確認是否已有服務。',
    empty:'此頻道尚未設定 Webhook。工具不會代為修改 LINE 後台。',
    existing:'這個頻道已有 Webhook。請保留原設定並確認用途，避免中斷原服務。',
    different:'現有 Webhook 指向別處。請勿直接覆蓋，仍可單獨測試新網址。',
    same:enabled?'LINE 後台網址一致，Use webhook 已啟用。':'網址已一致。驗證成功後請開啟 Use webhook。'
  }
  put('registered',note[s.target])
  el('registered').classList.toggle('good',enabled||s.target==='empty')
  document.querySelectorAll('.port').forEach(node=>{node.textContent=s.port})
  put('target','http://127.0.0.1:'+s.port+'/api/line/webhook')
  show('chooser',!addr||editing)
  show('prepared',addr&&!editing)
  show('missing',!s.hasCloudflared)
  show('tunnel',s.hasCloudflared&&!s.tunnel)
  if(addr){
    el('endpoint').value=s.endpoint
    put('addressNote',s.tunnel?'臨時網址僅在通道運作時有效。':'請確認轉送目的地為接收埠 '+s.port+'。')
    put('verify',s.checked?'再次驗證接收端':'請 LINE 傳送空白驗證事件')
  }
  const diag=s.lost?'臨時通道已中斷，請建立新網址。':({
    401:'有簽章無效的請求已被拒絕。若是驗證失敗，請重新確認 Channel secret。',
    403:'事件的官方帳號與權杖不符，請確認使用同一頻道。',
    502:'收到事件，但處理或回覆失敗。請先查帳本再決定是否重送。'
  })[s.error]
  if(diag){show('diag',true);put('diag',diag)}
}
async function act(button,action,values={}){
  if(busy)return
  busy=true
  issue('')
  const original=button.textContent
  document.querySelectorAll('button').forEach(b=>{b.disabled=true})
  button.textContent=action==='tunnel'?'正在建立通道…':'正在檢查…'
  try{
    const data=await request(action,values)
    if(action==='dry'){
      put('dryResult','本機試跑通過\n私訊報名 '+data.seats+' 席，帳單 NT$'+data.amount+'。\n屋主核銷後，測試實收 NT$'+data.paid+'。')
      show('dryResult',true)
      return
    }
    if(action==='start'||action==='stop'){
      el('start').reset()
      el('address').reset()
      show('dryResult',false)
      window.scrollTo(0,0)
    }
    if(['start','stop','address','tunnel'].includes(action))editing=false
    state=data
  }catch(e){
    if(action==='dry')show('dryResult',false)
    issue(e.message)
  }finally{
    button.textContent=original
    document.querySelectorAll('button').forEach(b=>{b.disabled=false})
    if(state)render(state)
    busy=false
  }
}
el('start').onsubmit=e=>{
  e.preventDefault()
  act(el('go'),'start',{secret:el('secret').value,token:el('token').value,tester:el('tester').value,seed:el('seed').checked})
}
el('address').onsubmit=e=>{
  e.preventDefault()
  act(e.submitter||e.target.querySelector('button'),'address',{url:el('url').value})
}
for(const id of ['tunnel','dry','verify','inspect'])el(id).onclick=()=>act(el(id),id)
el('stop').onclick=()=>{
  if(confirm('請先關閉測試 Webhook 或恢復原設定。確定停止接收並清除本次金鑰？測試帳本會保留。'))act(el('stop'),'stop')
}
el('editAddress').onclick=()=>{
  editing=true;render(state);el('url').focus()
}
el('copy').onclick=async()=>{
  try{
    await navigator.clipboard.writeText(el('endpoint').value)
    put('copy','已複製')
    setTimeout(()=>put('copy','複製'),1800)
  }catch{el('endpoint').select();issue('請按 Ctrl+C 複製已選取的網址。')}
}
async function refresh(){
  if(busy||polling||document.hidden&&state)return
  polling=true
  const previous=state
  try{
    const next=await request('status')
    if(!busy&&state===previous){
      render(next)
      el('go').disabled=el('dry').disabled=false
    }
  }catch(e){if(!busy)issue(e.message)}
  finally{polling=false}
}
window.addEventListener('pageshow',refresh)
document.addEventListener('visibilitychange',refresh)
setInterval(()=>{if(state?.running)refresh()},4000)
refresh()
