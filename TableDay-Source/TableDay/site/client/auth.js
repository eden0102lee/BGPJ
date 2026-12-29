// Sign-in, registration and account settings for the production site. Runs before client/app.js.
let siteStatus={},resetToken='',authNotice='',siteNotice=''
// Retain only the numeric navigation page in this tab, never account data.
const hostedPageKey='tableday-member-page'
function rememberHostedPage(value){
  if(!HOSTED||!db||!navPages().includes(value))return
  try{sessionStorage.setItem(hostedPageKey,String(value))}catch{}
}
function retainedHostedPage(){
  try{const value=sessionStorage.getItem(hostedPageKey);return /^[0-6]$/.test(value||'')?Number(value):0}catch{return 0}
}
function clearHostedPage(){
  try{sessionStorage.removeItem(hostedPageKey)}catch{}
}
// A same-origin tab receives only a transient logout notice after the server
// confirms logout. Reload to re-check the real session and discard stale UI.
let logoutChannel
function setupLogoutChannel(){
  if(logoutChannel||typeof BroadcastChannel!=='function')return
  try{
    logoutChannel=new BroadcastChannel('tableday-session-events')
    logoutChannel.onmessage=event=>{
      if(event.data!=='logout')return
      clearHostedPage()
      if(db)location.reload()
    }
  }catch{}
}
function notifyLogout(){try{logoutChannel?.postMessage('logout')}catch{}}

// A short-lived, tab-scoped invitation context survives an ordinary refresh. Never
// retain passwords, reset links or write invitation values to localStorage/URLs.
const inviteContextKey='tableday-invitation-context',inviteContextTTL=10*60*1000
let inviteContextStarted=false,inviteDeadline=0,inviteExpiryTimer
const inviteShape=v=>typeof v==='string'&&/^[0-9a-f]{32}$/i.test(v)
const inviteEvent=v=>typeof v==='string'&&/^\d{1,9}$/.test(v)?v:''
function clearInviteContext(){
  clearTimeout(inviteExpiryTimer);inviteDeadline=0
  try{sessionStorage.removeItem(inviteContextKey)}catch{}
}
function expireInviteContext(){
  clearInviteContext();invite='';initialEvent=''
  authNotice='邀請暫存已到期，請重新開啟屋主原本的邀請連結。'
}
function scheduleInviteExpiry(){
  clearTimeout(inviteExpiryTimer)
  inviteExpiryTimer=setTimeout(()=>{if(inviteDeadline&&Date.now()>=inviteDeadline)expireInviteContext()},Math.max(0,inviteDeadline-Date.now()))
}
function beginInviteContext(){
  if(resetToken){clearInviteContext();invite='';inviteContextStarted=true;return}
  if(inviteContextStarted){
    if(inviteDeadline&&Date.now()>=inviteDeadline)expireInviteContext()
    return
  }
  inviteContextStarted=true
  if(invite){
    clearInviteContext()
    if(!inviteShape(invite)){invite='';initialEvent='';authNotice='邀請連結格式不正確，請重新開啟屋主給你的連結。';return}
    inviteDeadline=Date.now()+inviteContextTTL;scheduleInviteExpiry()
    try{sessionStorage.setItem(inviteContextKey,JSON.stringify({invite,event:inviteEvent(initialEvent),expires:inviteDeadline}))}catch{}
    return
  }
  // A new explicit destination wins over an unfinished invitation from this tab.
  if(location.hash||location.search){clearInviteContext();return}
  try{
    const saved=JSON.parse(sessionStorage.getItem(inviteContextKey)||'null')
    if(!saved)return
    if(!inviteShape(saved.invite)||!Number.isFinite(saved.expires)||saved.expires<=Date.now()||saved.expires>Date.now()+inviteContextTTL){expireInviteContext();return}
    invite=saved.invite;initialEvent=inviteEvent(saved.event);inviteDeadline=saved.expires;scheduleInviteExpiry()
  }catch{clearInviteContext()}
}
const accountField=(value='',locked=false)=>field('帳號',input('username',value,'text','required maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false" '+(locked?'readonly':'placeholder="3 至 24 個英文字母或數字"')))
const passwordFields=()=>field('密碼',input('password','','password','required minlength="10" maxlength="128" autocomplete="new-password"')+'<small>至少 10 個字元。</small>')+field('再輸入一次密碼',input('again','','password','required maxlength="128" autocomplete="new-password"'))
const lineButton=label=>siteStatus.line?'<p class="or"><span>或</span></p>'+btn('lineSignIn',label,'line','outline wide'):''
function authPage(title,body){
  db=null;close();setNetworkStale(false)
  root.innerHTML=`<div class="gate"><header class="gatebar"><div class="wrap brand">${logo}<span><b>揪一桌</b><small>${C.venue}</small></span></div></header>
  <main class="wrap gategrid"><section class="gatehero">${scene}<h1>下一桌，<br>等你入座</h1><p>報名桌遊活動、查看自己的帳單，<br>小屋的收支也都在這裡。</p></section>
  <section class="panel gatecard"><h2>${title}</h2><div class="issue" id="issue" role="alert" ${authNotice?'':'hidden'}>${h(authNotice)}</div>${body}</section></main></div>`
  authNotice=''
}
function loginPage(retry=false){
  clearHostedPage()
  authPage('登入',`<form id="siteLogin" class="stack-form">${field('帳號',input('username','','text','required autofocus maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false"'))}
  ${field('密碼',input('password','','password','required maxlength="128" autocomplete="current-password"'))}<button class="btn primary wide">登入</button></form>${lineButton('使用 LINE 登入')}
  <p class="hint">新朋友請開啟屋主原本給你的邀請連結註冊。</p><details><summary>忘記密碼，或尚未啟用帳號？</summary><p class="hint">忘記密碼或尚未啟用帳號時，請屋主產生登入連結，原有報名與帳單都會保留。</p>${btn('ownerSetup','屋主忘記密碼','','link')}</details>${retry?btn('retryAuth','重新讀取登入方式','refresh','outline wide'):''}`)
}
function registerPage(){
  clearHostedPage()
  authPage('加入信義桌遊小屋',`<form id="siteRegister" class="stack-form">${field('顯示名稱',input('name','','text','required autofocus maxlength="40" autocomplete="nickname" placeholder="朋友認得出你的名字"'))}${accountField()}${passwordFields()}
  <button class="btn primary wide">建立帳號並加入</button></form>${lineButton('使用 LINE 加入')}<p class="hint center">名稱會顯示給活動主辦人與屋主。若重新整理後無法繼續，請重新開啟原始邀請連結。</p>${btn('toLogin','已有帳號，直接登入','','link wide')}`)
}
function ownerPage(){
  clearHostedPage()
  authPage(siteStatus.owner?'重設屋主密碼':'設定屋主帳號',siteStatus.setup?`<p>${siteStatus.owner?'輸入管理金鑰後即可設定新的帳號密碼，其他裝置會登出。':'這是網站第一次啟用。請輸入部署時設定的 ADMIN_KEY，並建立屋主帳號。'}</p>
  <form id="siteOwner" class="stack-form">${field('管理金鑰',input('key','','password','required autofocus autocomplete="off"'))}${accountField()}${passwordFields()}<button class="btn primary wide">${siteStatus.owner?'重設並登入':'建立屋主帳號'}</button></form>`:
  '<p>伺服器尚未設定管理金鑰。請在主機加入至少 24 碼的機密變數 <code>ADMIN_KEY</code>，再重新整理這個頁面。</p>')
  if(siteStatus.owner)$('.gatecard').insertAdjacentHTML('beforeend',btn('toLogin','返回登入','left','link wide'))
}
async function resetPage(){
  clearHostedPage()
  const who=await post('auth/link',{token:resetToken})
  authPage(who.username?'重設密碼':'啟用你的帳號',`<p>${h(who.name)}，${who.username?'請設定新密碼。其他裝置會登出。':'設定帳號密碼後，原有的報名與帳單都會保留。'}</p>
  <form id="siteReset" class="stack-form">${accountField(who.username,!!who.username)}${passwordFields()}<button class="btn primary wide">${who.username?'儲存新密碼':'啟用帳號'}</button></form>`)
}
async function hostedRequest(a){
  const current=db
  try{return await post('club',a)}
  catch(e){
    if(e.status===401&&current&&db===current){authNotice='登入已失效，請重新登入。';loginPage()}
    throw e
  }
}
async function enter(){
  live=await post('club',{type:'load'});setNetworkStale(false)
  const wanted=hash.has('page')?Number(hash.get('page')):initialEvent?0:retainedHostedPage()
  // Cleared only once signed in: a visitor who is not still needs the invitation to register.
  clearInviteContext();invite='';resetToken=''
  history.replaceState(null,'','/')
  page=0;finishLogin()
  if(wanted&&navPages().includes(wanted))goto(wanted)
  else rememberHostedPage(page)
  if(siteNotice){notice(siteNotice);siteNotice=''}
}
async function hostedStart(){
  setupLogoutChannel()
  authPage('正在確認登入狀態…','<p role="status">請稍候，正在讀取網站。若網路中斷，稍後可重新試一次。</p>')
  resetToken=hash.get('reset')||'';siteNotice=hash.get('notice')||''
  beginInviteContext()
  // Links carry one-time secrets, so keep them out of the address bar and history.
  if(location.hash||query.has('invite'))history.replaceState(null,'','/')
  if(!resetToken){
    try{return await enter()}
    catch(e){if(e.status!==401){authNotice=e.message}}
  }
  try{siteStatus=await post('auth/status')}catch(e){authNotice=e.message;return loginPage(true)}
  if(!authNotice){authNotice=siteNotice;siteNotice=''}
  if(!siteStatus.owner)return ownerPage()
  if(resetToken)try{return await resetPage()}catch(e){resetToken='';authNotice=e.message}
  if(invite){
    try{
      if((await post('auth/invite',{invite})).valid)return registerPage()
    }catch(e){
      authNotice=e.message
      return authPage('暫時無法驗證邀請連結',`<p>已保留邀請連結；網路恢復後可在此重新驗證，不需再向屋主索取連結。</p>${btn('retryAuth','重新驗證邀請','refresh','primary wide')}${btn('toLogin','已有帳號，直接登入','','link wide')}`)
    }
    clearInviteContext();invite='';initialEvent='';authNotice||='邀請連結已失效，請向屋主索取新的連結。'
  }
  loginPage(!!authNotice)
}
function hostedAccount(){
  const me=db.me,a=db.account
  show('我的空間',`${whoLabel()}<p class="hint">${roleName()}${db.admin?'':' · 會員編號 '+C.ref(me.id)}${a.username?' · 帳號 '+h(a.username):''}</p>
  ${db.admin?'<a class="btn primary wide lineLink" href="/admin">'+ic('grid')+'開啟後台</a>'+btn('share','邀請會員','share','outline wide'):btn('myrequests','我的申請','list','outline wide')+btn('page:5','我的帳單','wallet','outline wide')}
  ${me.kind==='web'?btn('siteName','變更顯示名稱','edit','outline wide'):''}
  ${btn('sitePassword',a.password?'變更密碼':'設定帳號密碼','user','outline wide')}
  ${!db.admin&&me.kind!=='line'&&db.lineEnabled?btn('lineBind','連結 LINE','line','outline wide'):''}${me.kind==='line'&&a.password?btn('lineUnlink','解除 LINE 連結','','outline wide'):''}
  ${btn('siteLogoutOthers','登出其他裝置','','outline wide')}${btn('siteLogout','登出','','link danger wide')}`)
}
const goLine=async bind=>{if(!bind&&invite&&(!inviteDeadline||Date.now()>=inviteDeadline)){expireInviteContext();loginPage();return}const wanted=Number(hash.get('page'));location.assign((await post('auth/line',{bind,invite,event:initialEvent,page:[3,5].includes(wanted)?wanted:0})).url)}
// Months stored away by the server are fetched only when someone asks for them.
async function historyBox(month=db.closedMonths[0]){
  const {bills,records}=await post('club',{type:'history',month})
  const line=(title,note,amount,state)=>`<div class="ledgerrow"><div><b>${h(title)}</b><small>${h(note)}</small></div><strong>${cash(amount)}</strong><span class="tag">${h(state)}</span></div>`
  show('已封存的帳目',`${field('月份','<select id="historyMonth">'+opts(db.closedMonths,month)+'</select>')}
  ${db.admin?'':'<h3 class="historyhead">我的帳單</h3>'+(bills.map(b=>line(b.title,b.date+' · '+b.kind,b.amount,b.paid?'已收費':'未收費')).join('')||'<p>這個月沒有封存的帳單。</p>')}
  ${db.caps.paymentRead?'<h3 class="historyhead">全月付款紀錄</h3>'+(records.map(r=>line(r.name+' · '+r.title,r.date+' · '+r.kind,r.amount,r.state)).join('')||'<p>這個月沒有封存的紀錄。</p>'):''}`,'history')
}
document.addEventListener('change',ev=>{if(ev.target.id==='historyMonth')guard(()=>historyBox(ev.target.value))})
async function exportMonth(){
  const month=focus.slice(0,7),old=db.closedMonths.includes(month)?(await post('club',{type:'history',month})).records:[]
  const rows=[...db.paymentRecords.filter(r=>r.date.startsWith(month)),...old].sort((a,b)=>a.date.localeCompare(b.date))
  const cell=x=>'"'+String(x).replace(/^[=+@\-\t]/,a=>"'"+a).replaceAll('"','""')+'"'
  download('付款紀錄_'+month+'.csv','\ufeff'+[['日期','類別','項目','姓名','人數','金額','狀態'],...rows.map(r=>[r.date,r.kind,r.title,r.name,r.count,r.amount/100,r.state])].map(r=>r.map(cell).join(',')).join('\r\n'),'text/csv;charset=utf-8')
}
async function signOut(){
  try{await post('auth/logout')}catch{throw Error('尚無法確認已登出，請重新連線後再按登出。共用裝置請勿直接離開。')}
  clearHostedPage();notifyLogout()
  // Clear the local view before making any optional sign-in metadata request.
  db=live=raw=null
  clearInviteContext();invite=initialEvent=resetToken=siteNotice=authNotice=''
  for(const key of ['invite','event','page','reset','notice'])hash.delete(key)
  page=0;focus=day();month=focus.slice(0,7);filter='全部';q='';showSearch=more=false
  reviewPane='';wishPane='all';feeFilter=''
  toast.textContent='';toast.classList.remove('show')
  siteStatus={}
  loginPage()
  try{siteStatus=await post('auth/status');loginPage()}
  catch(e){authNotice='已登出。'+e.message;loginPage(true)}
}
async function hostedAction(key,id){
  switch(key){
  case 'history':await historyBox(id);return true
  case 'export':await exportMonth();return true
  case 'lineSignIn':await goLine(false);return true
  case 'lineBind':await goLine(true);return true
  case 'lineUnlink':
    if(confirm('解除後需以帳號密碼登入，LINE 私訊也不再對應到這個會員。確定解除嗎？')){await post('auth/unlinkLine');live=await post('club',{type:'load'});finishLogin();notice('已解除 LINE 連結。')}
    return true
  case 'retryAuth':await hostedStart();return true
  case 'toLogin':clearInviteContext();invite='';loginPage();return true
  case 'ownerSetup':ownerPage();return true
  case 'siteLogout':await signOut();return true
  case 'siteLogoutOthers':await post('auth/logoutOthers');close();notice('其他裝置已登出。');return true
  case 'siteName':show('變更顯示名稱',`<form id="siteName">${field('顯示名稱',input('name',db.me.name,'text','required autofocus maxlength="40"'))}<p class="hint">已送出的報名會保留當時的名稱。</p><button class="btn primary wide">儲存</button></form>`);return true
  case 'sitePassword':{
    const a=db.account
    show(a.password?'變更密碼':'設定帳號密碼',`<form id="sitePassword" class="stack-form">${accountField(a.username,!!a.username)}${a.password?field('目前的密碼',input('current','','password','required autofocus maxlength="128" autocomplete="current-password"')):''}${passwordFields()}<p class="hint">儲存後，其他裝置會登出。</p><button class="btn primary wide">儲存</button></form>`)
    return true
  }}
  return false
}
async function hostedSubmit(id,v){
  const busy=$('#'+id+' button.primary'),label=busy?.textContent
  const steps={
    async siteLogin(){await post('auth/login',{username:v.username,proof:await proofFor(v.username,v.password)});await enter()},
    async siteRegister(){
      if(!invite||!inviteDeadline||Date.now()>=inviteDeadline){expireInviteContext();loginPage();return}
      const password=await newPassword(v)
      if(Date.now()>=inviteDeadline){expireInviteContext();loginPage();return}
      try{await post('auth/register',{invite,name:v.name,username:v.username,...password})}
      catch(e){if(e.status===403){clearInviteContext();invite='';initialEvent='';authNotice=e.message;loginPage();return}throw e}
      clearInviteContext();invite='';await enter();notice('歡迎加入，'+db.me.name+'！')
    },
    async siteOwner(){await post('auth/owner',{key:v.key,username:v.username,...await newPassword(v)});await enter()},
    async siteReset(){await post('auth/reset',{token:resetToken,username:v.username,...await newPassword(v)});await enter();notice('已設定完成並登入。')},
    async siteName(){await update({type:'profile',name:v.name});close();notice('已更新名稱。')},
    async sitePassword(){
      const next=await newPassword(v)
      await post('auth/password',{username:v.username,...(v.current?{current:await proofFor(v.username,v.current)}:{}),...next})
      live=await post('club',{type:'load'});finishLogin();notice('密碼已更新。')
    }
  }
  if(!steps[id])return false
  if(busy){busy.disabled=true;busy.textContent='處理中…'}
  try{await steps[id]()}finally{if(busy?.isConnected){busy.disabled=false;busy.textContent=label}}
  return true
}
// An invitation or login link opened in a tab that already shows the site only changes the hash.
window.addEventListener('hashchange',()=>{if(location.hash)location.reload()})
