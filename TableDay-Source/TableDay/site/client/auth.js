// Sign-in, registration and account settings for the production site. Runs before client/app.js.
let siteStatus={},resetToken='',authNotice='',siteNotice=''
const accountField=(value='',locked=false)=>field('帳號',input('username',value,'text','required maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false" '+(locked?'readonly':'placeholder="3 至 24 個英文字母或數字"')))
const passwordFields=()=>field('密碼',input('password','','password','required minlength="10" maxlength="128" autocomplete="new-password"')+'<small>至少 10 個字元。</small>')+field('再輸入一次密碼',input('again','','password','required maxlength="128" autocomplete="new-password"'))
const lineButton=label=>siteStatus.line?'<p class="or"><span>或</span></p>'+btn('lineSignIn',label,'line','outline wide'):''
function authPage(title,body){
  db=null;close()
  root.innerHTML=`<div class="gate"><header class="gatebar"><div class="wrap brand">${logo}<span><b>揪一桌</b><small>${C.venue}</small></span></div></header>
  <main class="wrap gategrid"><section class="gatehero">${scene}<h1>下一桌，<br>等你入座</h1><p>報名桌遊活動、查看自己的帳單，<br>小屋的收支也都在這裡。</p></section>
  <section class="panel gatecard"><h2>${title}</h2><div class="issue" id="issue" role="alert" ${authNotice?'':'hidden'}>${h(authNotice)}</div>${body}</section></main></div>`
  authNotice=''
}
function loginPage(){
  authPage('登入',`<form id="siteLogin" class="stack-form">${field('帳號',input('username','','text','required autofocus maxlength="24" autocomplete="username" autocapitalize="none" spellcheck="false"'))}
  ${field('密碼',input('password','','password','required maxlength="128" autocomplete="current-password"'))}<button class="btn primary wide">登入</button></form>${lineButton('使用 LINE 登入')}
  <details><summary>還沒有帳號，或忘記密碼？</summary><p class="hint">新朋友請開啟屋主給你的邀請連結註冊。忘記密碼或尚未啟用帳號時，請屋主產生登入連結，原有報名與帳單都會保留。</p>${btn('ownerSetup','屋主忘記密碼','','link')}</details>`)
}
function registerPage(){
  authPage('加入信義桌遊小屋',`<form id="siteRegister" class="stack-form">${field('顯示名稱',input('name','','text','required autofocus maxlength="40" autocomplete="nickname" placeholder="朋友認得出你的名字"'))}${accountField()}${passwordFields()}
  <button class="btn primary wide">建立帳號並加入</button></form>${lineButton('使用 LINE 加入')}<p class="hint center">名稱會顯示給活動主辦人與屋主。</p>${btn('toLogin','已有帳號，直接登入','','link wide')}`)
}
function ownerPage(){
  authPage(siteStatus.owner?'重設屋主密碼':'設定屋主帳號',siteStatus.setup?`<p>${siteStatus.owner?'輸入管理金鑰後即可設定新的帳號密碼，其他裝置會登出。':'這是網站第一次啟用。請輸入部署時設定的 ADMIN_KEY，並建立屋主帳號。'}</p>
  <form id="siteOwner" class="stack-form">${field('管理金鑰',input('key','','password','required autofocus autocomplete="off"'))}${accountField()}${passwordFields()}<button class="btn primary wide">${siteStatus.owner?'重設並登入':'建立屋主帳號'}</button></form>`:
  '<p>伺服器尚未設定管理金鑰。請在主機加入至少 24 碼的機密變數 <code>ADMIN_KEY</code>，再重新整理這個頁面。</p>')
  if(siteStatus.owner)$('.gatecard').insertAdjacentHTML('beforeend',btn('toLogin','返回登入','left','link wide'))
}
async function resetPage(){
  const who=await post('auth/link',{token:resetToken})
  authPage(who.username?'重設密碼':'啟用你的帳號',`<p>${h(who.name)}，${who.username?'請設定新密碼。其他裝置會登出。':'設定帳號密碼後，原有的報名與帳單都會保留。'}</p>
  <form id="siteReset" class="stack-form">${accountField(who.username,!!who.username)}${passwordFields()}<button class="btn primary wide">${who.username?'儲存新密碼':'啟用帳號'}</button></form>`)
}
async function hostedRequest(a){
  try{return await post('club',a)}
  catch(e){
    if(e.status===401&&db){authNotice='登入已失效，請重新登入。';loginPage()}
    throw e
  }
}
async function enter(){
  hookHostedPay()
  live=await post('club',{type:'load'})
  // Cleared only once signed in: a visitor who is not still needs the invitation to register.
  invite='';resetToken=''
  const wanted=Number(hash.get('page'))
  history.replaceState(null,'','/')
  finishLogin()
  if(wanted&&navPages().includes(wanted))goto(wanted)
  if(siteNotice){notice(siteNotice);siteNotice=''}
}
async function hostedStart(){
  hookHostedPay()
  resetToken=hash.get('reset')||'';siteNotice=hash.get('notice')||''
  // Links carry one-time secrets, so keep them out of the address bar and history.
  if(location.hash)history.replaceState(null,'','/')
  if(!resetToken){
    try{return await enter()}
    catch(e){if(e.status!==401){authNotice=e.message}}
  }
  try{siteStatus=await post('auth/status')}catch(e){authNotice=e.message;return loginPage()}
  if(!authNotice){authNotice=siteNotice;siteNotice=''}
  if(!siteStatus.owner)return ownerPage()
  if(resetToken)try{return await resetPage()}catch(e){resetToken='';authNotice=e.message}
  if(invite){
    if((await post('auth/invite',{invite})).valid)return registerPage()
    invite='';authNotice||='邀請連結已失效，請向屋主索取新的連結。'
  }
  loginPage()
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
const goLine=async bind=>location.assign((await post('auth/line',{bind,invite,event:initialEvent})).url)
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
const payPicked=new Set()
const payableBill=b=>b&&!b.paid&&!b.waiting&&!b.needsReview&&b.amount>0
function hookHostedPay(){
  if(hookHostedPay.done||typeof render!=='function')return
  hookHostedPay.done=true
  const base=render
  render=function(){base();paintHostedPay()}
}
function paintHostedPay(){
  if(!HOSTED||!db||db.admin||page!==5)return
  const list=root.querySelector('.elist')
  if(!list)return
  const cards=[...list.querySelectorAll('.mybill')]
  cards.forEach((card,i)=>{
    const bill=db.bills[i]
    if(!payableBill(bill)||card.querySelector('[data-paypick]'))return
    const box=document.createElement('label')
    box.className='check paypick'
    box.innerHTML=`<input type="checkbox" data-paypick value="${h(bill.ref)}" ${payPicked.has(bill.ref)?'checked':''}><span>選取以查看付款指示</span>`
    card.prepend(box)
  })
  for(const ref of [...payPicked])if(!db.bills.some(b=>b.ref===ref&&payableBill(b)))payPicked.delete(ref)
  if(list.querySelector('[data-paybar]'))return
  const due=db.bills.filter(payableBill)
  if(!due.length)return
  const bar=document.createElement('section')
  bar.className='panel'
  bar.dataset.paybar='1'
  bar.innerHTML=`<div class="split"><div><h3>付款指示</h3><p class="hint">先勾選本人待付帳款。入場費與餐費會分開列示，不會合併成一筆付款。</p></div>${btn('payGuide','查看付款指示','wallet','primary')}</div>`
  list.prepend(bar)
}
async function showPayGuide(){
  const refs=[...payPicked]
  if(!refs.length)throw Error('請先勾選要付款的帳款。')
  const {groups}=await post('pay',{type:'preview',refs})
  const block=g=>`<section class="panel payguide"><div class="split"><h3>${h(g.label)}</h3><strong>${cash(g.total)}</strong></div>
    ${g.rows.map(r=>`<div class="lineitem"><span>${h(r.title)}<small>${h(r.date)} · ${h(r.kind)}${r.count>1?' · '+r.count+' 人':''} · #${C.ref(r.ref)}</small></span><span>${cash(r.amount)}</span></div>`).join('')}
    <p class="split"><b>本用途合計</b>${btn('copyPay:'+g.purpose,'複製金額','copy','outline small')}</p>
    ${g.guide.enabled?`<p>付款方式 · ${h(g.guide.method)}</p><pre class="paytext">${h(g.guide.instructions)}</pre>${btn('copyGuide:'+g.purpose,'複製付款指示','copy','outline small')}`:'<p class="hint">目前沒有可用的付款指示，請詢問屋主。</p>'}</section>`
  show('付款指示',`${groups.map(block).join('')}<p class="hint">查看或複製不會變更帳款。付款後請用原本的「我已付款，申請核銷」，由屋主確認實收。</p>
    <textarea id="paycopy" class="sr" readonly></textarea>`)
  layer.querySelectorAll('[data-copy-amount]').forEach(el=>el.remove())
  groups.forEach(g=>{
    const hold=document.createElement('textarea')
    hold.hidden=true;hold.dataset.copyAmount=g.purpose;hold.value=String(g.total/100)
    hold.dataset.copyGuide=g.guide.enabled?g.guide.method+'\n'+g.guide.instructions:''
    layer.querySelector('.modalbody').append(hold)
  })
}
async function hostedAction(key,id){
  switch(key){
  case 'payGuide':await showPayGuide();return true
  case 'copyPay':
  case 'copyGuide':{
    const hold=layer.querySelector(`[data-copy-amount="${id}"]`)
    const text=key==='copyPay'?hold?.value:hold?.dataset.copyGuide
    if(!text)throw Error('目前沒有可複製的內容。')
    try{await navigator.clipboard.writeText(text);notice('已複製。')}catch{$('#paycopy').value=text;$('#paycopy').classList.remove('sr');$('#paycopy').select();notice('請手動複製選取的文字。')}
    return true
  }
  case 'history':await historyBox(id);return true
  case 'export':await exportMonth();return true
  case 'lineSignIn':await goLine(false);return true
  case 'lineBind':await goLine(true);return true
  case 'lineUnlink':
    if(confirm('解除後需以帳號密碼登入，LINE 私訊也不再對應到這個會員。確定解除嗎？')){await post('auth/unlinkLine');live=await post('club',{type:'load'});finishLogin();notice('已解除 LINE 連結。')}
    return true
  case 'toLogin':invite='';loginPage();return true
  case 'ownerSetup':ownerPage();return true
  case 'siteLogout':await post('auth/logout');live=null;siteStatus=await post('auth/status');loginPage();return true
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
    async siteRegister(){await post('auth/register',{invite,name:v.name,username:v.username,...await newPassword(v)});await enter();notice('歡迎加入，'+db.me.name+'！')},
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
document.addEventListener('change',ev=>{
  const box=ev.target.closest?.('[data-paypick]')
  if(!box)return
  box.checked?payPicked.add(box.value):payPicked.delete(box.value)
})
// An invitation or login link opened in a tab that already shows the site only changes the hash.
window.addEventListener('hashchange',()=>{if(location.hash)location.reload()})
