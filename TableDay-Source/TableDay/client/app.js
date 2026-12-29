const C=tableDay(), {day,clock,plus,cash,sorted,dateText,status}=C
const $=s=>document.querySelector(s)
const root=$('#root'),layer=$('#layer'),toast=$('#toast')
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const storage={
  get(k){try{return JSON.parse(localStorage.getItem('tableday3:'+k))}catch{return null}},
  put(k,v){try{localStorage.setItem('tableday3:'+k,JSON.stringify(v))}catch{notice('此瀏覽器無法永久儲存，請允許本機儲存。')}}
}
const hash=new URLSearchParams(location.hash.slice(1))
const query=new URLSearchParams(location.search||'')
let invite=OFFLINE?'':hash.get('invite')||query.get('invite')||''
let initialEvent=hash.get('event')||query.get('event')||''
const token=storage.get('user')||C.uid()
let adminKey=''
try{adminKey=sessionStorage.getItem('tableday-admin')||''}catch{}
let asFriend=false,live=null,raw,db,mode=HOSTED||invite?'live':storage.get('mode')||'demo',page=0,focus=day(),month=focus.slice(0,7),filter='全部',q='',showSearch=false,more=false,who=0,chat=[],modal='',timer,previous,waiting=false,feeFilter='',uploading=false
const tabs=['活動總覽','場地時段','收費管理','外送分帳','審核中心','我的帳單','許願樹'], symbols=['grid','calendar','wallet','food','list','wallet','tree'],personas=C.personas
const activeUser=()=>asFriend?'sim-'+who:'local-owner'
let reviewPane='',wishPane='all',lineSdk=null,dmLast='',lineRequested=false
const roleName=()=>C.roles[db.me?.role]||'一般玩家'
const btn=(act,label,icon='',style='soft',extra='')=>`<button type="button" class="btn ${style}" data-act="${act}" ${extra}>${icon?ic(icon):''}${label}</button>`
const ib=(act,icon,title,style='')=>`<button type="button" data-act="${act}" class="ib ${style}" title="${h(title)}" aria-label="${h(title)}">${ic(icon)}</button>`
const field=(label,control,cl='')=>`<label class="field ${cl}"><span>${label}</span>${control}</label>`
const input=(name,value='',type='text',extra='')=>`<input type="${type}" name="${name}" value="${h(value)}" ${extra}>`
const opts=(arr,value)=>arr.map(v=>`<option ${v===value?'selected':''} value="${h(v)}">${h(v)}</option>`).join('')
const empty=(t,icon='calendar',cta='')=>`<div class="empty">${ic(icon,32)}<span>${t}</span>${cta}</div>`
function notice(text){toast.textContent=text;toast.classList.add('show');clearTimeout(timer);timer=setTimeout(()=>toast.classList.remove('show'),3500)}
let networkStale=false,refreshInFlight=false
function syncNetworkStatus(){
 if(!HOSTED)return
 const el=$('#network-status')
 if(!el)return
 const message=[waiting?'處理中，請稍候；請勿重複送出。':'',db&&networkStale?'目前無法更新，畫面可能不是最新資料。網路恢復後會重新讀取。':''].filter(Boolean).join(' ')
 if(el.textContent!==message)el.textContent=message
 el.hidden=!message
}
function setNetworkStale(value){networkStale=value;syncNetworkStatus()}
function problem(e){let el=$('#issue');if(el){el.textContent=e.message||e;el.hidden=false;el.scrollIntoView({block:'nearest'});el.focus?.({preventScroll:true})}else notice(e.message||e)}
async function request(a,pdf=false){
  if(HOSTED)return hostedRequest(a)
  const idToken=lineRequested&&lineSdk?.getIDToken()
  if(a.type==='bindLine'&&idToken!==previewToken)throw Error('LINE 帳號已變更，請重新登入。')
  if(lineRequested&&!idToken)throw Error('請登入 LINE 後再試。')
  const res=await fetch(pdf?'/api/pdf':'/api/club',{method:'POST',headers:{'Content-Type':pdf?'application/pdf':'application/json','X-Table-User':token,'X-Invite':invite,'X-Admin':invite||lineRequested?'':adminKey,...(idToken?{'X-Line-ID-Token':idToken}:{})},body:pdf?a:JSON.stringify(a)})
  const r=await res.json()
  if(!res.ok)throw Error(r.error||'請確認存取權限。')
  return r
}
function restore(){
  if(mode==='live'&&!OFFLINE){db=live;raw=null}
  else{
    raw=C.upgrade(storage.get(mode)||(mode==='demo'?C.demo():C.fresh()))
    if(mode==='demo')C.seedProfiles(raw)
    storage.put(mode,raw)
    db=C.view(raw,activeUser(),!asFriend)
  }
  chat=storage.get('dm-'+mode+'-'+activeUser())||[]
}
async function update(action){
  let out
  if(raw){
    const temp=C.upgrade(structuredClone(storage.get(mode)||raw))
    if(action.type==='privateText')out=C.bot(temp,action.text,activeUser(),'',db.admin)
    else out=C.apply(temp,action,activeUser(),!asFriend)
    storage.put(mode,temp);raw=temp;db=C.view(raw,activeUser(),!asFriend)
  }else{
    const data=await request(action)
    db=live=data;out=data.result;if(HOSTED)setNetworkStale(false)
  }
  render()
  return out
}
function show(title,body,key='',className=''){
  if(!modal)previous=document.activeElement
  modal=key||'dialog';document.body.classList.add('locked')
  const old=$('.modalbody')?.scrollTop||0,oldKey=layer.dataset.key
  layer.dataset.key=modal
  layer.innerHTML=`<div class="shade"><section role="dialog" aria-modal="true" aria-labelledby="modal-title" class="modal ${className}"><div class="modalhead"><h2 id="modal-title">${title}</h2>${ib('close','close','關閉')}</div><div class="modalbody"><div class="issue" id="issue" role="alert" aria-live="assertive" tabindex="-1" hidden></div>${body}</div></section></div>`
  const auto=layer.querySelector('[autofocus]')||layer.querySelector('button')
  auto?.focus({preventScroll:true})
  if(oldKey===modal)$('.modalbody').scrollTop=old
}
function close(){modal='';layer.innerHTML='';layer.dataset.key='';document.body.classList.remove('locked');if(previous?.isConnected)previous.focus({preventScroll:true})}
function dayHeader(d){const t=new Date(d);return `${t.getUTCFullYear()} 年 ${t.getUTCMonth()+1} 月 ${t.getUTCDate()} 日 <span class="wk">星期${'日一二三四五六'[t.getUTCDay()]}</span>`}
function navPages(){
  const pages=db.admin?[0,1,2,3,6]:[0,1,2,3,6,5]
  if(db.caps.requests||db.caps.money)pages.push(4)
  return pages
}
function trialSwitch(id='trial'){
  return `<label class="trialSwitch">${avatar('',asFriend?who:1)}<select aria-label="切換模擬 LINE 身分" id="${id}"><option value="-1">大師玩家</option>${personas.map((n,i)=>`<option value="${i}" ${asFriend&&i===who?'selected':''}>${h(n)} · ${C.roles[C.actor(raw,'sim-'+i)?.role]||'一般玩家'}</option>`).join('')}</select></label>`
}
// The offline 'live' key is historical; it is a browser-only ledger, not the hosted site.
const productionURL='https://tableday.xinyi-boardgame.workers.dev/'
const offlineMode=()=>mode==='demo'?'示範資料':'本機空白帳本'
const productionLink=style=>`<a class="btn ${style} offline-link" href="${productionURL}" target="_blank" rel="noopener noreferrer">前往正式站 ↗</a>`
function offlineNotice(){
 return `<section class="offline-notice" aria-label="本機試用資料"><div class="wrap"><div><b>本機試用資料 · 不會同步</b><small>${offlineMode()} · v${h(APP_VERSION)}</small><p>資料只存在此瀏覽器，開啟正式站不會自動搬移試用資料。</p></div>${productionLink('outline small')}</div></section>`
}
function header(){
  const count=C.queue(db).length
  return `<header><div class="bar wrap"><button data-act="page:0" class="brand">${logo}<span><b>揪一桌</b><small>${C.venue}</small></span></button><nav aria-label="主要選單" class="${navPages().length>6?'many':''}">${navPages().map(i=>`<button data-act="page:${i}" class="tab ${page===i?'on':''}" aria-current="${page===i?'page':'false'}">${ic(symbols[i],19)}${i===4&&!db.admin?'開團需求':tabs[i]}${i===4&&count?'<sup>'+count+'</sup>':''}</button>`).join('')}</nav><div class="user">${raw?btn('chat','<span>LINE 私訊</span>','line','linebtn','aria-label="LINE 模擬私訊"'):HOSTED&&db.admin?'<a class="btn outline small adminlink" href="/admin">後台</a>':''}<button data-act="account" class="account" aria-label="我的空間">${avatar('',asFriend?who:1)}<span>${h(db.me?.name||'我的空間')} · ${h(roleName())}</span>${ic('down',16)}</button></div></div></header>
  ${OFFLINE?offlineNotice():''}
  ${!raw&&db.lineTest?'<section class="trialbar"><div class="wrap split"><b>LINE 單人測試 · 獨立測試帳本</b><span>僅回覆指定帳號的私訊</span></div></section>':''}
  ${raw&&mode==='demo'?`<section class="trialbar"><div class="wrap split"><div class="inline"><b>示範模式</b><span>切換 LINE 身分，試跑報名、送審與核銷</span></div>${trialSwitch()}</div></section>`:''}`
}
// Start-date lists remain the basis of fee dates and meal attribution. The venue calendar
// instead includes an event's occupied portion on the following day.
const onDay=d=>sorted(db.events.filter(e=>!e.cancelled&&e.date===d))
const venueOnDay=d=>sorted(C.during(db.events.filter(e=>!e.cancelled),d))
const event=code=>db.events.find(e=>e.code===code)
const order=id=>db.orders.find(o=>o.id===id)
const displayEventStatus=e=>e.closed&&status(e)!=='已結束'&&status(e)!=='已取消'?'已截止':status(e)
function badge(e){const t=displayEventStatus(e);return `<span class="tag ${t==='報名中'?'open':t==='已額滿'?'full':''}">${t}</span>`}
function card(e){
  const mine=e.people.find(x=>x.mine)
  return `<article class="event"${e.cancelled?'':' data-act="detail:'+e.code+'"'}><div class="cover">${art(e.art)}</div><div class="event-body"><div class="event-title"><h3>${h(e.title)}</h3>${badge(e)}</div><div class="meta">${ic('calendar',17)}<span>${e.date===day()?'今天，':e.date===plus(day(),1)?'明天，':e.date<day()&&!e.cancelled&&status(e)!=='已結束'?'進行中，':''}${dateText(e.date)}<span class="gap"></span>${C.span(e,' – ')}</span></div><div class="meta">${ic('pin',17)}${h(e.place)}<span class="pipe"></span>${ic('coin',17)}${e.fee?cash(e.fee)+' / 人':'免費'}</div><div class="people"><div class="stack">${e.people.slice(0,4).map((p,i)=>avatar(p.name,i+(+e.code%3))).join('')}${C.seats(e)>Math.min(4,e.people.length)?`<span>+${C.seats(e)-Math.min(4,e.people.length)}</span>`:''}</div><span>${e.cancelled?'原報名 ':''}<b>${C.seats(e)}</b> / ${e.cap} 人</span></div></div>${e.cancelled?'<span class="manage tag">取消紀錄</span>':btn((!db.admin&&!mine&&status(e)==='報名中'?'participate:':'detail:')+e.code,e.manage?'管理活動':mine?'我的報名':e.waitPosition?'候補中':status(e)==='報名中'?'參加':'活動詳情','','outline manage')}</article>`
}
function calendar(){
  const d=month+'-01',first=new Date(d).getUTCDay(),t=new Date(d),num=new Date(Date.UTC(t.getUTCFullYear(),t.getUTCMonth()+1,0)).getUTCDate()
  const cells=Array.from({length:Math.ceil((num+first)/7)*7},(_,i)=>{
    const v=plus(d,i-first),es=venueOnDay(v)
    return `<button data-act="date:${v}" class="date ${v===focus?'focus':''} ${v===day()?'today':''} ${v.slice(0,7)!==month?'out':''}" aria-label="${v}，${es.length} 場活動"><span>${Number(v.slice(-2))}</span><i>${es.slice(0,3).map(e=>`<em class="${C.seats(e)>=e.cap?'gold':''}"></em>`).join('')}</i></button>`
  }).join('')
  return `<section class="panel calendar"><div class="split"><h3>${t.getUTCFullYear()} 年 ${t.getUTCMonth()+1} 月</h3><div class="inline tiny">${ib('month:-1','left','上個月')}${btn('today','今天','','todaybtn')}${ib('month:1','right','下個月')}</div></div><div class="grid7 week">${[...'日一二三四五六'].map(d=>'<span>'+d+'</span>').join('')}</div><div class="grid7">${cells}</div><div class="legend"><span><em></em>有活動</span><span><em class="gold"></em>已額滿</span></div></section>`
}
function homeList(){
  let es=sorted(db.events).filter(e=>filter==='我的活動'?(e.people.some(p=>p.mine)||e.waitPosition>0):!e.cancelled&&(filter==='已結束'?status(e)==='已結束':filter==='全部'?e.date>=day()||status(e)!=='已結束':displayEventStatus(e)===filter)).filter(e=>(e.title+' '+e.place+' '+e.code+' '+e.date).toLowerCase().includes(q.toLowerCase()))
  if(filter==='我的活動'){
    // Use the same Taipei-time, overnight-aware status as the rest of the site.
    // Future/ongoing reservations and waitlists come first, then the latest available own history.
    const upcoming=[],history=[]
    for(const e of es)(['已結束','已取消'].includes(status(e))?history:upcoming).push(e)
    es=[...upcoming,...history.reverse()]
  }
  return es.length?es.slice(0,more?9999:6).map(card).join('')+(es.length>6&&!more?btn('more','查看更多活動','','soft wide'):''):empty('目前沒有符合的活動','calendar',db.caps.publish?btn('new','新增活動','plus','primary'):'')
}
function home(){
  const today=venueOnDay(day())
  return `<section class="hero">${scene}<div class="hero-body"><div class="hero-date">${ic('calendar',18)}${dayHeader(day())}</div><h1>今天有 <strong>${today.length}</strong> 場活動</h1><div class="inline">${db.admin?btn('new','新增活動','plus','primary')+btn('import','匯入外送單','receipt','hero2'):db.caps.publish?btn('new','新增活動','plus','primary')+btn('pane:events','開團需求','list','hero2'):btn('new','申請開團','plus','primary')+btn('myrequests','我的申請','list','hero2')}</div></div></section>
  ${reminderBanner()}<div class="columns"><section class="main-col"><div class="section-title"><h2>近期活動</h2><div class="inline tiny"><div class="segments">${['全部','報名中',db.admin?'已額滿':'我的活動','已結束'].map(t=>btn('filter:'+t,t,'',filter===t?'active':'')).join('')}</div>${ib('search','search','搜尋活動','search')}</div></div>${showSearch?`<div class="searchrow">${input('query',q,'search','id="query" placeholder="搜尋名稱、編號或日期"')}${ib('search','close','關閉搜尋')}</div>`:''}<div class="elist" id="events">${homeList()}</div></section>
  <aside>${calendar()}${summary(onDay(day()))}</aside></div>`
}
function sums(es){
 const p=es.flatMap(e=>e.people.map(x=>({...x,fee:x.free?0:e.fee*C.party(x)})))
 return {count:p.reduce((n,x)=>n+C.party(x),0),due:p.reduce((a,x)=>a+x.fee,0),paid:p.reduce((a,x)=>a+(x.paid?x.fee:0),0),unpaid:p.filter(x=>x.fee&&!x.paid).reduce((n,x)=>n+C.party(x),0)}
}
function summary(es){
  const a=sums(es)
  if(!db.admin)return `<section class="panel"><div class="split"><h3>我的報名</h3>${btn('myrequests','我的申請','','link')}</div>${db.events.filter(e=>!e.cancelled&&(e.people.some(x=>x.mine)||e.waitPosition)).map(e=>btn('detail:'+e.code,h(e.title)+(e.waitPosition?' · 候補中':''),'calendar','soft wide')).join('')||'<p>還沒有報名的活動。</p>'}</section>`
  return `<section class="panel daily"><div class="split"><h3>今日入場費</h3>${btn('page:2','收費管理','','link')}</div><div class="moneybig">${cash(a.paid)} <small>/ ${cash(a.due)}</small></div><div class="meter"><i style="width:${a.due?100*a.paid/a.due:0}%"></i></div><div class="split quiet"><span>已收 ${cash(a.paid)}</span><span>待收 ${a.unpaid} 人</span></div></section>`
}
function head(title,desc,cta=''){return `<div class="pagehead split"><div><h1>${title}</h1><p>${desc}</p></div><div class="inline">${cta}</div></div>`}
function datePicker(){
 return `<div class="datepick inline">${ib('shift:-1','left','前一天')}${input('focus',focus,'date','aria-label="日期" id="focus"')}${ib('shift:1','right','後一天')}${btn('today','今天','','outline')}</div>`
}
function schedule(){
  const events=venueOnDay(focus)
  const places=[C.venue]
  return head('場地時段',C.venue+' · 顯示已發布的活動。',btn('new',db.caps.publish?'新增活動':'申請開團','plus','primary'))+`<div class="columns schedule"><section class="panel"><div class="split schedule-date"><h3>${dayHeader(focus)}</h3>${datePicker()}</div><div class="ruler">${['00','04','08','12','16','20','24'].map(t=>'<span>'+t+'</span>').join('')}</div>${places.map(p=>{
    const list=events.filter(e=>e.place===p)
    const minute=t=>Number(t.slice(0,2))*60+Number(t.slice(3))
    const from=e=>e.date<focus?0:minute(e.start),to=e=>C.overnight(e)&&e.date===focus?1440:minute(e.end)
    return `<section class="room"><div class="split"><h3>${h(p)}</h3><span class="quiet">${list.length?'已安排 '+list.length+' 場':'全天空閒'}</span></div><div class="track">${list.map(e=>`<button class="slot" data-act="detail:${e.code}" aria-label="${h(e.title)}" style="left:${from(e)/14.4}%;width:${(to(e)-from(e))/14.4}%"></button>`).join('')}</div>${list.map(e=>`<button class="slotevent" data-act="detail:${e.code}"><b>${C.span(e,' – ',focus)}</b> ${h(e.title)} ${badge(e)}</button>`).join('')}${btn('new',db.caps.publish?'在小屋開團':'申請使用小屋','plus','link')}</section>`
  }).join('')}</section><aside>${calendar()}<div class="tip">${ic('info')}<p>小屋採整間預約，時間以 10 分鐘為單位。綠色時段已預約，待審活動不占時段。</p></div></aside></div>`
}
function payRow(e,p,remove=false){
 const schedule=[p.arrival&&'到 '+p.arrival,p.departure&&'離 '+p.departure,p.memo].filter(Boolean).map(h).join(' · ')
 const fee=!db.admin?'<span class="tag">'+(p.waiting?'待核銷':p.free||!e.fee?'免收費':p.paid?'已收費':'未收費')+'</span>':p.waiting?btn('reviewMoney','待核銷','','pending small'):e.fee?`<select data-pay="${e.code}:${p.id}" aria-label="${h(p.name)} 的入場費" class="pay ${p.paid?'ok':p.free?'free':''}">${opts(['未收費','已收費','免收費'],p.paid?'已收費':p.free?'免收費':'未收費')}</select>`:''
 return `<div class="payrow">${avatar(p.name,e.people.indexOf(p))}<div class="pname"><b>${h(p.name)}${p.extra?" +"+p.extra:""}</b>${remove&&!p.paid&&!p.waiting?btn("party:"+e.code+":"+p.id,"參加 "+C.party(p)+" 人","","link editparty"):""}${schedule?'<small>'+schedule+'</small>':''}${remove&&p.manual?btn('seatLink:'+e.code+':'+p.id,'連結會員','','link'):''}</div><span>${p.free?'免收':cash(e.fee*C.party(p))}</span>${fee}${remove&&!p.waiting&&!p.paid?ib('remove:'+e.code+':'+p.id,'close','移除 '+p.name):''}</div>`
}
function metrics(items){return `<div class="metrics">${items.map(([t,n])=>`<div><span>${t}</span><strong>${n}</strong></div>`).join('')}</div>`}
const monthlyReport=venueReportTools(C.categories)
let reportCompareMonth=''
function report(selected=focus.slice(0,7)){
 return db.reports[selected]||C.monthReport(C.upgrade(C.fresh()),selected)
}
function reportSelection(r=report()){
 const choice=monthlyReport.selection(db.reports,r,reportCompareMonth)
 return {...choice,prior:choice.selected?report(choice.selected):null}
}
function reportComparisonPanel(r){
 const {months,selected,prior}=reportSelection(r)
 const value=n=>Number.isSafeInteger(n)?cash(n):'—',delta=n=>n===null?'—':n>0?'+'+cash(n):n<0?'−'+cash(-n):cash(0)
 return `<section class="panel reportCompare"><div class="split reportCompareHead"><div><h3>月份收支比較</h3><p class="hint">以選定月份對照較早月份；僅統計小屋入場費與支出，外送另計。</p></div><div class="inline">${months.length?`<label class="field"><span>比較月份</span><select id="reportCompare" aria-label="比較月份">${opts(months,selected)}</select></label>`:''}${btn('exportPublicReport','下載公開月報 CSV','','outline small')}</div></div>
 ${prior?`<table class="reportCompareTable" aria-label="公開月份收支比較"><thead><tr><th scope="col">項目</th><th scope="col">${h(r.month)}</th><th scope="col">${h(prior.month)}</th><th scope="col">差額</th></tr></thead><tbody>${monthlyReport.comparison(r,prior).map(x=>`<tr><th scope="row">${h(x.label)}</th><td>${value(x.current)}</td><td>${value(x.previous)}</td><td>${delta(x.difference)}</td></tr>`).join('')}</tbody></table>`:'<p class="hint">目前沒有可比較的更早月份，仍可下載選定月份。</p>'}
 <p class="hint">差額＝選定月份減比較月份。CSV 包含選定及比較月份的整體收支和三類預算分配，不含個人付款紀錄或支出細項。</p></section>`
}
function exportPublicReport(){
 const r=report(),{prior}=reportSelection(r)
 download('小屋公開月報_'+r.month+(prior?'_對比_'+prior.month:'')+'.csv',monthlyReport.csv(r,prior),'text/csv;charset=utf-8')
}
function payments(){
 const es=onDay(focus),r=report(),[a,b]=r.ratios
  const records=(db.paymentRecords||[]).filter(x=>x.date.startsWith(focus.slice(0,7)))
  const readLedger=db.caps.paymentRead?'<section class="panel"><h3>全月付款紀錄</h3><p class="hint">入場費與外送費分列'+(!db.admin?'，超級玩家僅能查閱。':'。')+'</p>'+(HOSTED&&db.closedMonths.includes(r.month)?btn('history:'+r.month,'查看這個月已封存的紀錄','list','link'):'')+records.map(r=>'<div class="ledgerrow"><div><b>'+h(r.name)+' · '+h(r.title)+'</b><small>'+h(r.date)+' · '+h(r.kind)+(r.count>1?' · '+r.count+' 人':'')+'</small></div><strong>'+cash(r.amount)+'</strong><span class="tag">'+h(r.state)+'</span></div>').join('')+'</section>':''
 const summary=`<div class="columns budget"><section class="panel"><div class="split"><h3>${r.month} 入場費預算</h3>${db.admin?btn('ratios','調整比例','filter','link'):''}</div>
 <div class="budgetBody"><div class="donut" style="--a:${a}%;--b:${a+b}%"><div><small>本月預算</small><b>${cash(r.budget)}</b></div></div>
 <div class="budgetList"><div class="budgetLine labels"><span>支出用途</span><span>預算</span><span>實際支出</span></div>${r.cats.map((c,i)=>`<div class="budgetLine"><b><i class="dot cat${i}"></i>${c.label} ${c.ratio}%</b><span>${cash(c.plan)}</span><strong class="${c.spent>c.plan?'danger':''}">${cash(c.spent)}</strong></div>`).join('')}</div></div><p class="hint">本月預算按 ${r.previousMonth} 實收入場費分配，本月收支不影響預算。外送分帳另計。</p></section>
 <section class="panel balance"><div class="split priorNet"><span>上月盈餘</span><b class="${r.previousNet<0?'danger':''}">${cash(r.previousNet)}</b></div>
 <p class="priorMath">${r.previousMonth} 實收 ${cash(r.budget)} − 支出 ${cash(r.previousSpent)}</p>
 <h3>本月結餘</h3><div class="moneybig ${r.paid<r.spent?'danger':''}">${cash(r.net)}</div><div class="split"><span>本月實收入場費</span><b>${cash(r.paid)}</b></div><div class="split"><span>本月實際支出</span><b>${cash(r.spent)}</b></div>${db.admin?btn('expense','新增支出','plus','primary wide'):'<p class="hint">公開收支明細，僅屋主可編輯。</p>'}</section></div>`
 const rows=`<div class="ledgergrid"><section class="panel"><div class="split"><h3>支出明細</h3><small>${r.expenses.length} 筆</small></div>${r.expenses.map(x=>`<div class="ledgerrow"><i class="dot cat${x.cat}"></i><div><b>${h(x.label)}</b><small>${x.date} · ${C.categories[x.cat]}</small></div><strong>${cash(x.amount)}</strong>${db.admin?ib('expense:'+x.id,'edit','編輯支出'):''}</div>`).join('')||empty('本月尚無支出','receipt')}</section>
 <section class="panel"><div class="split"><h3>各場入場費</h3><small>實收 / 應收</small></div>${r.income.map(x=>`<div class="ledgerrow"><div><b>${h(x.title)}</b><small>${x.date} · ${x.count} 人 · 每人 ${cash(x.fee)}</small></div><strong>${cash(x.amount)} <small>/ ${cash(x.due)}</small></strong></div>`).join('')||empty('本月尚無活動')}</section></div>`
 return head('收費管理','信義桌遊小屋 · 每月收支公開給會員查看。',datePicker())+duesPanel()+summary+reportComparisonPanel(r)+rows+readLedger+
 (db.admin?`<div class="split section-title paytitle"><h2>${dateText(focus)} 收費名單</h2><div class="inline">${btn('unpaid',feeFilter?'顯示全部':'只看未收費','filter',feeFilter?'primary small':'outline small')}${btn('export','匯出本月','','outline small')}</div></div>
 <div class="paymentgrid">${es.map(e=>`<section class="panel"><div class="split"><h3>${h(e.title)}</h3>${btn('detail:'+e.code,'新增成員','plus','link')}</div><p>${C.span(e,' – ')} · ${C.seats(e)} 人 · 實收 ${cash(sums([e]).paid)}</p>${e.people.filter(p=>!feeFilter||(!p.free&&!p.paid&&e.fee)).map(p=>payRow(e,p)).join('')||empty(feeFilter?'沒有待收款項':'尚無報名','user')}</section>`).join('')||empty('當天沒有活動。','calendar',btn('new','新增活動','plus','primary'))}</div>`:'')
}
function expense(id){
 const e=report().expenses.find(e=>e.id===id)||{date:focus,cat:2,label:'',amount:0}
 show(id?'編輯支出':'新增支出',`<form id="expenseForm" class="formgrid">${input('id',id||'','hidden')}
 ${field('支出日期',input('date',e.date,'date','required'))}${field('用途','<select name="category">'+opts(C.categories,C.categories[e.cat])+'</select>')}
 ${field('費用細項',input('label',e.label,'text','required autofocus maxlength="80" placeholder="例如：衛生紙（六入）"'),'fullrow')}
 ${field('實付金額（元）',input('amount',e.amount?e.amount/100:'','number','required min="0.01" step="0.01" placeholder="200"'),'fullrow')}
 <p class="hint fullrow">此項明細會公開給所有會員，請勿填寫私人資料。</p><button class="btn primary fullrow">儲存支出</button>${id?btn('deleteExpense:'+id,'刪除這筆支出','trash','link danger fullrow'):''}</form>`)
}
function ratioForm(){
 const r=report()
 show(r.month+' 預算比例',`<form id="ratioForm" class="formgrid">${r.cats.map((c,i)=>field(c.label+'（%）',input('pct',c.ratio,'number','required min="0" max="100" step="1"'),'fullrow')).join('')}<p class="hint fullrow">以 ${r.previousMonth} 實收入場費 ${cash(r.budget)} 分配，合計需為 100%。設定只套用這個月，不改變已記錄的支出。</p><button class="btn primary fullrow">套用比例</button></form>`)
}
const forDate=()=>db.orders.filter(o=>o.date===focus)
// Only a uniquely linked member identifies the same diner across receipts.
function dinerIdentity(o,r){
  const links=(o.links||[]).filter(l=>l.name===r.name)
  const member=links.length===1&&db.contacts.find(m=>m.id===links[0].member)
  if(member)return {key:JSON.stringify(['member',member.id]),name:member.name+' · '+C.ref(member.id)}
  const reason=links.length?'待核對':'未連結'
  return {key:JSON.stringify(['diner',o.id,r.name]),name:r.name+' · '+reason+' · '+o.shop+' ('+C.ref(o.id)+')'}
}
function combined(){
  const map=new Map()
  for(const o of forDate())for(const r of C.shares(o)){
    const {key,name}=dinerIdentity(o,r)
    const record=map.get(key)||{name,base:0,fee:0,total:0,paid:0,n:0}
    record.base+=r.base;record.fee+=r.fee;record.total+=r.amount;record.paid+=r.paid?r.amount:0;record.n++
    map.set(key,record)
  }
  return [...map.values()]
}
function dailyBill(){
  const rows=combined()
  return focus+' 外送分帳（不含入場費）\n'+forDate().map(o=>o.shop).join('、')+'\n'+rows.map(r=>r.name+'　'+cash(r.total)+'（餐點 '+cash(r.base)+'，分攤 '+cash(r.fee)+'）').join('\n')+'\n合計 '+cash(rows.reduce((a,r)=>a+r.total,0))
}
// Match the alias lookup's normalization only to warn, never to combine diners.
function dinerLabelGroups(items){
 const byKey=new Map()
 for(const item of items){
  const name=String(item.name||'').trim(),key=C.R.normalizeText(name).replace(/\s/g,'').toLowerCase()
  if(!key)continue
  if(!byKey.has(key))byKey.set(key,new Set())
  byKey.get(key).add(name)
 }
 return [...byKey.values()].filter(group=>group.size>1).map(group=>[...group])
}
function dinerLabelWarning(groups){
 const names=groups.map(group=>group.map(name=>'「'+name.replace(/\s/g,'␠')+'」').join('、')).join('；')
 return '點餐人名稱格式相近：'+names+'（␠ 代表空白）。系統目前視為不同人，會分開計算共同費用與折抵。若實際為同一人，請統一點餐人名稱；若確定是不同人，才保留分開計算。'
}
function dinerLabelHint(o){
 const groups=dinerLabelGroups(o.items)
 if(!groups.length)return ''
 return '<p class="hint danger" role="status">'+h(dinerLabelWarning(groups))+' '+(o.locked?'已有收款或待核銷，不會自動改動既有分帳。':'可在訂單中點「變更點餐人」手動統一名稱。')+'</p>'
}
function confirmDinerLabels(o,names,correction=''){
 const groups=dinerLabelGroups(o.items).filter(group=>!names||group.some(name=>names.includes(name)))
 return !groups.length||confirm(dinerLabelWarning(groups)+'\n確定這些點餐人是不同人並繼續？取消則不會送出。'+(correction?'\n'+correction:''))
}
function orderPanel(o){
 const shares=C.shares(o)
 const claimFor=r=>o.waiting?.includes(o.links?.find(l=>l.name===r.name)?.id||o.id)
 return `<section class="panel order"><div class="split"><div><h3>${h(o.shop)}</h3><p>${o.clock||'當日'} · ${o.source==='manual'?'手動新增':o.source==='line'?'LINE 匯入':'Uber Eats'} · ${shares.length} 人 · ${h(o.creatorName||"屋主")} 建立</p></div><strong>${cash(o.total)}</strong></div>
 ${dinerLabelHint(o)}
 ${unlinkedDiners(o).length?btn("matchDiners:"+o.id,"對應未連結會員","users","outline small"):""}
 <div class="feeline"><span>餐點小計 ${cash(o.subtotal)}</span>${o.fees.map(f=>`<span>${h(f.label)} ${cash(f.amount)}</span>`).join('')}</div>
 <div class="split divider"><b>分攤方式</b><select aria-label="分攤方式" data-method="${o.id}" ${o.locked?'disabled':''}>${opts(['按人均分','按餐費比例'],o.method==='ratio'?'按餐費比例':'按人均分')}</select></div>
 ${shares.map((r,i)=>`<div class="diner"><div class="split"><div class="inline">${avatar(r.name,i)}<b>${h(r.name)}</b></div><div class="inline"><strong>${cash(r.amount)}</strong>${claimFor(r)?(db.admin?btn('reviewMoney','待核銷','','pending small'):'<span class="tag">待核銷</span>'):r.amount===0?'<span class="tag">'+(r.paid?'已收款':'免收款')+'</span>':!db.admin?'<span class="tag">'+(r.paid?'已收款':'待付款')+'</span>':btn('foodPaid:'+o.id+':'+i,r.paid?'已收款':'未收款',r.paid?'check':'',r.paid?'settled small':'pending small')}</div></div>
 ${!r.paid&&!claimFor(r)?btn("foodLink:"+o.id+":"+i,linkTitle(o,r),"users","link connect"):""}${r.items.map(item=>`<div class="lineitem"><span>${h(item.label)} × ${item.qty} ${o.locked?'':ib('rename:'+o.id+':'+o.items.indexOf(item),'edit','變更點餐人')}</span><span>${cash(item.amount)}</span></div>`).join('')}<div class="lineitem"><span>共同費用與折抵</span><span>${cash(r.fee)}</span></div></div>`).join('')}
 <div class="split bottom">${btn('copybill:'+o.id,'複製這筆分帳','copy','link')}${ib('deleteOrder:'+o.id,'trash','刪除訂單')}</div></section>`
}
function delivery(){
 const list=forDate(),rows=combined(),amt=rows.reduce((a,r)=>a+r.total,0),paid=rows.reduce((a,r)=>a+r.paid,0)
 const recent=[...new Set(db.orders.map(o=>o.date))].sort().reverse().slice(0,12)
 return head('外送分帳',db.admin?'依電子明細的日期整理，外送與場地收入分開。':'可建立自己的外送單，並將餐點連結給朋友。別人分給你的餐費可在「我的帳單」查看。',btn('manual','手動新增','plus','outline')+btn('import','匯入外送單','upload','primary'))+
 (db.dinerAliases?.length?btn('aliases','已記住的姓名配對（'+db.dinerAliases.length+'）','users','outline small'):'')+
 `<div class="split datebar">${datePicker()}<div class="inline">${recent.length?`<select id="recent" aria-label="有訂單的日期"><option value="">查看其他訂單日</option>${opts(recent,'')}</select>`:''}</div></div>`+
 metrics([['外送單',list.length+' 筆'],['當日代收',cash(amt)],['已收款',cash(paid)],['待收款',cash(amt-paid)]])+
 `<div class="columns"><div class="elist">${list.map(orderPanel).join('')||empty('這天還沒有外送單。','food',btn('import','傳送 Uber Eats PDF','upload','primary'))}</div>
 <aside><section class="panel"><div class="split"><h3>每人合計</h3><span class="quiet">${rows.length} 組</span></div><p>僅計外送，不含入場費。依已連結會員合計，未連結或待核對的餐費各自列出。</p>${rows.map(r=>`<div class="split totalrow"><div><b>${h(r.name)}</b><small>${r.n} 筆 · ${r.total===0?'免收款':r.total===r.paid?'已結清':'待收 '+cash(r.total-r.paid)}</small></div><strong>${cash(r.total)}</strong></div>`).join('')}
 ${list.length?btn('copyday','複製當日分帳','copy','primary wide')+(raw&&db.admin?btn('dayChat','在屋主私訊預覽','line','outline wide'):''):mode==='demo'&&db.admin?btn('sample','試用範例收據','receipt','outline wide'):btn('manual','手動補登','plus','outline wide')}</section>
 <div class="tip">${ic('info')}<p>餐點各付，外送費、服務費與折扣合併分攤。餘數按小數餘額由大到小分配，同額依明細順序。點「連結會員」後，該會員可查帳。若暱稱重複，請先修改點餐人。已收款時會鎖定分攤設定。</p></div></aside></div>`
}

// Membership, payment requests and decisions. The server also authorizes every action.
function switchPerson(value,chatMode=false){
 if(!raw||mode!=='demo')return
 const i=Number(value)
 asFriend=i>=0;who=asFriend?i:0
 dmLast='';reviewPane='';restore();goto(0)
 if(chatMode)openChat()
 else notice('目前身分 · '+db.me.name+'（'+roleName()+'）')
}
function unlinkedDiners(o){
 return C.shares(o).filter(r=>!r.paid&&!o.links?.some(l=>l.name===r.name))
}
const rememberDiners='<label class="check fullrow"><input type="checkbox" name="remember" checked>記住這次選擇的姓名配對，下次自動帶入</label>'
function aliases(){
 const rows=db.dinerAliases.map(a=>`<div class="split totalrow"><div><b>${h(a.name)}</b><small>→ ${h(a.display)} · ${C.ref(a.member)}</small></div>${btn('forgetDiner:'+a.id,'移除','','outline small')}</div>`).join('')
 show('已記住的姓名配對','<p>這些配對只供你的帳號使用。移除後不影響已建立的帳單。相同姓名的配對若有衝突，請核對會員編號或移除舊配對。</p>'+rows,'aliases')
}
function matchDiners(o){
 const rows=unlinkedDiners(o)
 const similar=new Set(dinerLabelGroups(o.items).flat())
 const contacts=db.contacts.slice().sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'))
 const fields=rows.map(r=>{
   const matches=C.suggestedMembers(r.name,contacts)
   const saved=C.dinerAlias(db.dinerAliases,r.name),conflict=C.dinerAliasAmbiguous(db.dinerAliases,r.name)
   const choice=conflict||similar.has(r.name)?'':saved?.member||(matches.length===1?matches[0].id:'')
   const prompt=similar.has(r.name)?'名稱格式相近，請先核對點餐人':conflict?'已記住的配對有衝突，請核對編號':saved?'暫不連結':matches.length>1?'同名多人，請核對編號':matches.length?'暫不連結':'未找到同名會員，可手動選擇'
   const options=contacts.map(m=>`<option value="${h(m.id)}" ${m.id===choice?'selected':''}>${h(m.name)} · ${C.ref(m.id)}</option>`).join('')
   return field(h(r.name)+' · '+cash(r.amount)+(saved?' · 已記住':''),`<select name="member" data-name="${h(r.name)}" data-amount="${r.amount}"><option value="">${prompt}</option>${options}</select>`)
 }).join('')
 show('對應會員',`<p>${h(o.shop)} · ${o.date} · 合計 ${cash(o.total)}</p>`+dinerLabelHint(o)+
 (contacts.length?`<form id="matchDiners" data-order="${o.id}"><p>優先帶入已記住的配對，其次預選唯一同名的會員。請核對姓名與編號，確認後餐費會列入對方的「我的帳單」。留空的餐費可稍後連結。</p>${fields}${similar.size?rememberDiners.replace(' checked','')+'<p class="hint">名稱格式相近時，若不同人則不要記住同一名稱配對。</p>':rememberDiners}<button class="btn primary wide">確認會員對應</button></form>`:empty('訂單已儲存，等朋友加入會員後即可連結。','users'))+
 btn('close','稍後處理','','outline wide'),'matchDiners')
}
function linkTitle(o,r){
 const link=o.links?.find(l=>l.name===r.name)
 const member=db.contacts.find(m=>m.id===link?.member)
 return member?'已連結 '+h(member.name)+' · 變更':'連結會員'
}
function linkForm(type,id,k){
 const o=type==='foodLink'?order(id):null
 const r=o?C.shares(o)[+k]:null, p=type==='seatLink'?event(id).people.find(x=>x.id===k):null
 const name=r?.name||p?.name||''
 const selected=o?.links?.find(l=>l.name===name)?.member
 const candidates=o?C.suggestedMembers(name,db.contacts):db.contacts.filter(m=>m.name===name)
 const saved=o&&C.dinerAlias(db.dinerAliases,name),conflict=o&&C.dinerAliasAmbiguous(db.dinerAliases,name)
 const similar=o&&dinerLabelGroups(o.items).some(group=>group.includes(name))
 const value=selected||(conflict||similar?'':saved?.member||(candidates.length===1?candidates[0].id:''))
 const contacts=db.contacts.slice().sort((a,b)=>a.name.localeCompare(b.name,'zh-Hant'))
 show(type==='memberAdd'?'從會員名單加入':'連結會員',contacts.length?`<form id="linkForm" data-kind="${type}" data-id="${id}" data-k="${k||''}"><p>${o?'「'+h(name)+'」的 '+cash(r.amount)+' 餐費會顯示在所選會員的私人帳單。':p?'連結後，會員可查看及修改這筆報名。':'選擇會員代為報名。'}同名時請核對會員編號。</p>${o?dinerLabelHint(o):''}
 <span class="field linkfield">${field('會員',`<select name="member" ${selected?'':'required'}><option value="">${selected?'解除連結':conflict?'已記住的配對有衝突，請核對編號':'選擇會員'}</option>${contacts.map(m=>`<option value="${m.id}" ${m.id===value?'selected':''}>${h(m.name)} · ${C.ref(m.id)}</option>`).join('')}</select>`)}</span>${o?(similar?rememberDiners.replace(' checked','')+'<p class="hint">名稱格式相近時，若不同人則不要記住同一名稱配對。</p>':rememberDiners):''}<button class="btn primary wide">確認</button></form>`:empty('尚無會員，請先邀請朋友加入。','users'))
}
const sumOf=rows=>rows.reduce((n,r)=>n+r.amount,0)
const billLine=r=>`${r.date} · ${r.kind}${r.count>1?' · 共 '+r.count+' 人':''}`
function duesPanel(){
 if(!db.caps.money)return ''
 const list=db.dues,loose=db.unlinkedDues
 return `<section class="panel dues"><div class="split"><h3>未繳費提醒</h3>${list.length>1?btn('remind:all','提醒全部 '+list.length+' 人','','outline small'):''}</div>
 <p class="hint">由你手動提醒，不會自動發送。會員開啟網站時會看到待付明細，不會傳送 LINE 訊息。</p>
 ${list.map(d=>`<div class="ledgerrow"><details><summary><b>${h(d.name)}</b> <small>${C.ref(d.id)} · ${d.rows.length} 筆待付${d.waiting?' · 另有 '+d.waiting+' 筆待核銷 '+cash(d.waitingTotal):''}${d.reminded?' · 上次提醒 '+h(d.reminded):''}</small></summary>${d.rows.map(r=>`<div class="lineitem"><span>${h(r.title)}<small>${billLine(r)}</small></span><span>${cash(r.amount)}</span></div>`).join('')}</details><strong>${cash(d.total)}</strong>${btn('remind:'+d.id,d.reminded?'再次提醒':'提醒','','soft small','aria-label="提醒 '+h(d.name)+'"')}</div>`).join('')||empty('會員都已繳清或送出核銷。','check')}
 ${loose.length?`<details class="loose"><summary>另有 ${loose.length} 筆未連結會員，合計 ${cash(sumOf(loose))}，無法提醒</summary>${loose.map(r=>`<div class="lineitem"><span>${h(r.name)} · ${h(r.title)}<small>${billLine(r)}</small></span><span>${cash(r.amount)}</span></div>`).join('')}</details>`:''}</section>`
}
function reminderBanner(){
 // The automatic website reminder always follows the member's current balance,
 // not only the bills included in the owner's last manual reminder.
 const rows=db.bills.filter(b=>!b.paid&&!b.waiting&&b.amount>0),r=db.reminder
 if(!rows.length)return ''
 return `<section class="panel remind" role="status"><div class="split"><h3>你有 ${rows.length} 筆款項待付</h3><b>${cash(sumOf(rows))}</b></div>
 ${rows.map(x=>`<div class="lineitem"><span>${h(x.title)}<small>${billLine(x)}</small></span><span>${cash(x.amount)}</span></div>`).join('')}
 <div class="split"><small>${r?'最近屋主提醒：'+h(r.sent):'入場費與已連結外送費'}</small>${btn('claimMany','我已付款，申請核銷','check','primary small')}</div></section>`
}
// Entry fees and food pass-through are separate when the owner checks actual receipts.
const reviewKinds=[['all','全部'],['entry','入場費'],['food','外送費'],['other','未分類']]
const purposeOf=kind=>kind==='入場費'?'entry':kind==='外送費'?'food':'other'
const scopeOf=(rows,scope)=>scope==='all'?rows:rows.filter(r=>purposeOf(r.kind)===scope)
const purposeTotals=rows=>Object.fromEntries(reviewKinds.slice(1).map(([key])=>{
 const list=rows.filter(r=>(r.purpose||purposeOf(r.kind))===key)
 return [key,{count:list.length,total:sumOf(list)}]
}))
const purposeText=row=>row.count+' 筆 · '+cash(row.total)
let reviewMoneyScope='all'
const pickRow=(value,amount,title,detail,on,kind)=>`<label class="check pick"><input type="checkbox" name="pick" data-pick value="${h(value)}" data-amount="${amount}" data-purpose="${purposeOf(kind)}" ${on?'checked':''}><span><b>${title}</b><small>${detail}</small></span><strong>${cash(amount)}</strong></label>`
function pickTotal(rows){
 const totals=purposeTotals(rows)
 return `<div class="note pickSummary"><p class="split"><span>已選 <b data-picked>${rows.length}</b> 筆</span><strong class="moneybig" data-pickedtotal>${cash(sumOf(rows))}</strong></p><div class="pickPurposeTotals">
 ${reviewKinds.slice(1).map(([key,label])=>`<span data-pick-wrap="${key}" ${key==='other'&&!totals[key].count?'hidden':''}>${label} <b data-pick-purpose="${key}">${purposeText(totals[key])}</b></span>`).join('')}</div><p class="danger" data-pick-warning hidden>同一筆款項重複選取，請先取消重複項目。</p></div>`
}
const picked=form=>[...form.querySelectorAll('[data-pick]')].filter(el=>el.checked)
const distinctPicks=rows=>new Set(rows.map(el=>el.value)).size===rows.length
function checkedPicks(form){
 const rows=picked(form)
 if(!rows.length)throw Error('請先勾選要核對的款項。')
 if(!distinctPicks(rows))throw Error('同一筆款項不能重複選擇。')
 return rows
}
function syncPicks(form){
 const on=picked(form),rows=on.map(el=>({amount:Number(el.dataset.amount),purpose:el.dataset.purpose})),totals=purposeTotals(rows),unique=distinctPicks(on)
 form.querySelector('[data-picked]').textContent=on.length
 form.querySelector('[data-pickedtotal]').textContent=cash(sumOf(rows))
 for(const [key] of reviewKinds.slice(1)){
  form.querySelector('[data-pick-purpose="'+key+'"]').textContent=purposeText(totals[key])
  if(key==='other')form.querySelector('[data-pick-wrap="'+key+'"]').hidden=!totals[key].count
 }
 form.querySelector('[data-pick-warning]').hidden=unique
 form.querySelector('button.primary').disabled=!on.length||!unique
}
const payFields=()=>`${field('已使用的付款方式','<select name="method" required><option value="">請選擇</option>'+opts(C.payMethods,db.usualMethod)+'</select>'+(db.usualMethod?'<small>已帶入你常用的付款方式，若這次不同請更改。</small>':''),'fullrow')}
 ${field('付款備註（選填）','<textarea rows="3" name="memo" maxlength="150" placeholder="例如：轉帳末五碼、交給誰或付款時間。請勿填寫完整卡號。"></textarea>','fullrow')}`
function claimManyForm(source){
 const rows=source==='reminder'?db.reminder?.rows||[]:db.bills.filter(b=>!b.paid&&!b.waiting)
 if(!rows.length)throw Error('目前沒有待付款項。')
 show('一次核銷多筆',`<form id="claimManyForm" class="formgrid"><p class="hint fullrow">只勾選你已付款的項目。</p><div class="fullrow">${rows.map(r=>pickRow(r.ref,r.amount,h(r.title),billLine(r),true,r.kind)).join('')}${pickTotal(rows)}</div>
 ${payFields()}
 <p class="hint fullrow">大師玩家確認後才會標記為已收款。</p><button class="btn primary fullrow">送出核銷申請</button></form>`)
}
// Every owner approval starts unchecked, including claims originally submitted in one batch.
function approveManyForm(batch=''){
 if(!db.caps.money)throw Error('只有大師玩家可以確認收款。')
 const pending=db.claims.filter(c=>c.state==='pending'&&(!batch||c.batch===batch))
 const rows=batch?pending:scopeOf(pending,reviewMoneyScope)
 if(!rows.length)throw Error('這些申請已處理。')
 const scopeLabel=batch?'同批尚待核銷':(reviewKinds.find(([key])=>key===reviewMoneyScope)?.[1]||'全部')
 show('批次確認收款',`<form id="approveManyForm"><p class="hint">${scopeLabel} ${rows.length} 筆。請先查驗實際收到的款項，再逐筆勾選；同批申請不代表每筆均已收款。</p>${rows.map(r=>pickRow(r.id,r.amount,h(r.name)+' · '+h(r.title),billLine(r)+' · '+h(r.method)+(r.memo?' · '+h(r.memo):''),false,r.kind)).join('')}${pickTotal([])}
 <button class="btn primary wide" disabled>已確認收款，完成核銷</button></form>`)
}
// Rows from the top of the tree down. More votes always hang higher, ties keep the older wish first.
const boughs=[[1,118],[2,200],[3,286],[4,372],[5,474]]
function hang(wishes){
 const shown=wishes.slice(0,15),rows=boughs.map(()=>[])
 const room=r=>boughs.slice(r).reduce((n,[size],i)=>n+size-rows[r+i].length,0)
 let row=0
 shown.forEach((w,i)=>{
  // Few votes start low, but a crowded tree pushes them up so that everything shown still fits.
  let r=Math.max(row,4-Math.min(4,w.votes))
  while(r>row&&room(r)<shown.length-i)r--
  if(rows[r].length===boughs[r][0])r++
  rows[row=r].push(w)
 })
 return rows.flatMap((list,r)=>list.map((w,k)=>{
  const side=(k-(list.length-1)/2)*(r%2?-1:1)
  // Rows sit far enough apart to sway sideways when they are not full.
  const sway=r&&list.length<boughs[r][0]?(r%2?-44:44):0
  return {w,x:300+sway+side*88,y:boughs[r][1]+(k-(list.length-1)/2)*5}
 }))
}
const wishById=id=>db.wishes.find(w=>w.id===id)
const spot=(x,y)=>`left:${(x/6).toFixed(2)}%;top:${(y/6.6).toFixed(2)}%`
function voteButton(w){
 return w.mine?`<span class="tag">${w.votes} 人附議</span>`:btn('voteWish:'+w.id,(w.voted?'已附議 ':'附議 ')+w.votes,w.voted?'check':'plus',(w.voted?'primary':'outline')+' small',`aria-pressed="${w.voted}"`)
}
function wishRow(w){
 const gift=w.state==='granted'
 return `<article class="wishrow"><span class="wishicon">${ornament(w.cat,gift)}</span><div><h3>${h(w.title)}</h3>${w.note?'<p>'+h(w.note)+'</p>':''}
 <small>${C.categories[w.cat]}${gift?' · '+w.expense.date+' 已實現 · '+h(w.expense.label)+' '+cash(w.expense.amount)+' · '+w.votes+' 人附議':(w.amount?' · 預估 '+cash(w.amount):'')}${w.name?' · '+(w.mine?'我的籤':h(w.name)):''}${w.edited&&!gift?' · '+w.edited+' 修改':''}</small></div>
 ${gift?'<span class="tag open">已實現</span>':`<div class="wishacts">${voteButton(w)}${w.mine?btn('wish:'+w.id,'修改','edit','link'):''}${w.mine||db.caps.money?btn('removeWish:'+w.id,'移除','','link danger'):''}${db.caps.money?btn('grantWish:'+w.id,'核准支出','check','primary small'):''}</div>`}</article>`
}
function wishPage(){
 const open=db.wishes.filter(w=>w.state==='open'),gifts=db.wishes.filter(w=>w.state==='granted').sort((a,b)=>b.granted.localeCompare(a.granted)),mine=open.filter(w=>w.mine)
 const hung=hang(open),list=wishPane==='gifts'?gifts:wishPane==='all'?open:open.filter(w=>w.cat===+wishPane)
 const add=mine.length<C.wishLimit?btn('wish','寫許願籤','plus','primary'):''
 return head('許願樹','許下小屋的添購願望，附議越多掛得越高。',add)+
 `<div class="columns wishes"><section class="panel treepanel"><div class="tree">${firTree}
 ${hung.map(({w,x,y})=>`<button type="button" class="ornament ${w.mine?'mine':''}" data-act="wishDetail:${w.id}" style="${spot(x,y)}" title="${h(w.title)}" aria-label="${C.categories[w.cat]}願望，${h(w.title)}，${w.votes} 人附議">${ornament(w.cat)}<b>${w.votes}</b></button>`).join('')}
 ${gifts.slice(0,6).map((w,i)=>`<button type="button" class="gift" data-act="wishDetail:${w.id}" style="${spot([210,390,120,480,40,560][i],572+(i%3)*12)}" title="${h(w.title)}" aria-label="已實現的願望，${h(w.title)}">${ornament(w.cat,true)}</button>`).join('')}
 ${open.length?'':'<p class="treeempty">樹上還沒有飾品，寫下第一張許願籤吧。</p>'}</div>
 <div class="treelegend">${C.categories.map((c,i)=>`<span>${ornament(i)}${c}</span>`).join('')}<span>${ornament(0,true)}已實現</span></div>${open.length>hung.length?`<p class="hint">樹上顯示前 ${hung.length} 個，另有 ${open.length-hung.length} 個在下方清單。</p>`:''}</section>
 <aside><section class="panel"><div class="split"><h3>我的許願籤</h3><b>${mine.length} / ${C.wishLimit}</b></div>${mine.map(w=>btn('wish:'+w.id,h(w.title)+' · '+w.votes+' 人附議','edit','soft wide')).join('')||'<p>還沒有許願。</p>'}${add?'':'<p class="hint">已達上限。可修改或移除原有的籤，願望實現後也會空出名額。</p>'}</section>
 <div class="tip">${ic('info')}<p>大師玩家核准支出後，飾品會變成樹下的禮物，並記入當月支出明細。</p></div></aside></div>
 <div class="section-title"><h2>願望清單</h2></div><div class="reviewtabs">${[['all','全部',open.length],...C.categories.map((c,i)=>[String(i),c,open.filter(w=>w.cat===i).length]),['gifts','已實現',gifts.length]].map(([id,label,n])=>btn('wishPane:'+id,label+' <small>'+n+'</small>','',wishPane===id?'active':'')).join('')}</div>
 <section class="panel wishlist">${list.map(wishRow).join('')||empty(wishPane==='gifts'?'還沒有實現的願望。':'這裡還沒有願望。','tree')}</section>`
}
function wishDetail(id){
 const w=wishById(id)
 if(!w)throw Error('這張許願籤已移除。')
 show(w.state==='granted'?'已實現的願望':'許願籤',wishRow(w),'wish:'+id)
}
function wishForm(id=''){
 const w=id?wishById(id):{cat:1,title:'',note:'',amount:0}
 if(!w||id&&(!w.mine||w.state!=='open'))throw Error('只能修改自己尚未實現的許願籤。')
 show(id?'修改許願籤':'寫許願籤',`<form id="wishForm">${input('id',id,'hidden')}<fieldset class="wishcats"><legend>這個願望用在哪裡？</legend>${C.categories.map((c,i)=>`<label><input type="radio" name="cat" value="${i}" ${w.cat===i?'checked':''} required>${ornament(i)}<span>${c}</span></label>`).join('')}</fieldset>
 <div class="formgrid">${field('願望',input('title',w.title,'text','required autofocus maxlength="40" placeholder="例如：添購雙人桌遊"'),'fullrow')}
 ${field('說明（選填）','<textarea name="note" rows="3" maxlength="150" placeholder="想要的原因、款式或連結">'+h(w.note)+'</textarea>','fullrow')}
 ${field('預估金額（元，選填）',input('amount',w.amount?w.amount/100:'','number','min="0" step="1" placeholder="不確定可留空"'),'fullrow')}
 <p class="hint fullrow">內容會公開給所有會員，姓名只有你和大師玩家看得到。</p><button class="btn primary fullrow">${id?'儲存修改':'掛上許願樹'}</button></div></form>`)
}
function grantForm(id){
 const w=wishById(id),month=day().slice(0,7),c=db.reports[month].cats[w?.cat]
 if(!w||w.state!=='open')throw Error('這張許願籤已實現或移除。')
 show('核准支出',`<form id="grantForm" class="formgrid">${input('id',id,'hidden')}<div class="fullrow note"><b>${h(w.title)}</b><p>${c.label} · ${w.votes} 人附議${w.amount?' · 預估 '+cash(w.amount):''}</p><p>${month} 預算 ${cash(c.plan)}，已支出 ${cash(c.spent)}，${c.plan<c.spent?'<b class="danger">已超支 '+cash(c.spent-c.plan)+'</b>':'剩餘 '+cash(c.plan-c.spent)}</p></div>
 ${field('支出日期',input('date',day(),'date','required'))}${field('實付金額（元）',input('amount',w.amount?w.amount/100:'','number','required min="0.01" step="0.01"'))}
 ${field('費用細項',input('label',w.title,'text','required maxlength="80"'),'fullrow')}
 <p class="hint fullrow">核准後會新增一筆公開支出，飾品變成樹下的禮物。刪除該筆支出即可復原。</p><button class="btn primary fullrow">核准並記入支出</button></form>`)
}
function claimForm(id){
 const r=db.bills.find(r=>r.ref===id&&!r.paid&&!r.waiting)
 if(!r)throw Error('這筆款項無法申請核銷。')
 show('申請付款核銷',`<form id="claimForm" class="formgrid">${input('ref',id,'hidden')}${input('amount',r.amount,'hidden')}
 <div class="fullrow note"><b>${h(r.title)} · ${r.kind}${r.count>1?" · 共 "+r.count+" 人":""}</b><p>${r.date}</p><strong class="moneybig">${cash(r.amount)}</strong></div>
 ${payFields()}
 <p class="hint fullrow">確認你已付款再送出。大師玩家確認後才會標記為已收款。</p><button class="btn primary fullrow">送出核銷申請</button></form>`)
}
function myPage(){
 const sum=rs=>cash(rs.reduce((s,x)=>s+x.amount,0))
 const bills=db.bills, valid=bills.filter(b=>!b.needsReview),review=bills.filter(b=>b.needsReview),due=valid.filter(b=>!b.paid&&!b.waiting)
 return head('我的帳單','入場費與已連結給你的餐費，僅顯示個人帳目。',(due.length>1?btn('claimMany','一次核銷多筆','check','primary'):'')+btn('myrequests','我的申請','list','outline'))+reminderBanner()+
 metrics([['待付款',sum(due)],['待核銷',sum(valid.filter(b=>b.waiting))],['已確認',sum(valid.filter(b=>b.paid))],['帳單總額',sum(valid)],...(review.length?[['待人工核對',review.length+' 筆']]:[])])+
 `<div class="columns"><div class="elist">${bills.map(b=>{
   const recent=db.claims.find(x=>x.ref===b.ref)
   return `<section class="panel mybill"><div class="split"><div class="inline">${ic(b.code?'calendar':'food',22)}<h3>${h(b.title)}</h3></div><b>${cash(b.amount)}</b></div>
   <p>${b.date} · ${b.kind}${b.count>1?'（含同行共 '+b.count+' 人）':''} · #${C.ref(b.ref)}</p>${recent?.state==='rejected'&&!b.paid?'<p class="danger">退回原因 · '+h(recent.reason)+'</p>':''}
   <div class="split"><span class="tag ${b.paid?'open':'full'}">${b.needsReview?(b.paid?'已確認收款（待人工核對）':'待人工核對'):b.paid?'已確認收款':b.waiting?'待核銷':'待付款'}</span>${b.needsReview?'<small>請聯絡屋主確認舊版分帳。</small>':b.waiting&&recent?btn('withdraw:claim:'+recent.id,'撤回申請','','link'):b.paid||b.waiting?'':btn('claim:'+b.ref,'我已付款，申請核銷','check','primary small')}</div></section>`
 }).join('')||empty('目前沒有帳單。報名或連結外送餐點後會出現在這裡。','wallet')}${HOSTED&&db.closedMonths.length?btn('history:'+db.closedMonths[0],'查看更早的帳單','list','outline wide'):''}</div>
 <aside><div class="panel">${whoLabel()}<p>會員編號 · ${db.me?C.ref(db.me.id):''}</p><p class="hint">已付費但沒看到帳單時，請提供這組編號給屋主或外送發起人，確認會員連結。</p></div>${summary(onDay(day()))}</aside></div>`
}
function requestCard(row,mine=false){
 const proposal=!!row.event,e=row.event,kind=proposal?'proposal':'claim'
 const pending=row.state==='pending',self=db.me?.id===row.author
 const cancelled=proposal&&row.state==='approved'&&row.code&&event(row.code)?.cancelled
 const label=cancelled?'活動已取消':row.state==='approved'&&!proposal?'已核銷':pending&&!proposal?'待核銷':proposal&&pending?'待承接':proposal&&row.state==='approved'?'已開團':C.stateName[row.state]
 const mates=pending&&row.batch?db.claims.filter(c=>c.state==='pending'&&c.batch===row.batch):[]
 const overlap=pending&&proposal?C.conflict({events:db.events},e):null
 return `<article class="panel requestcard"><div class="split"><div class="inline">${ic(proposal?'calendar':'wallet')}<h3>${h(e?.title||row.title)}</h3></div><span class="tag ${pending?'full':row.state==='approved'&&!cancelled?'open':''}">${label}</span></div>
 ${cancelled?'<p class="note">原開團申請已承接，但活動後來已取消。</p>':''}
 <div class="byline">${avatar(row.name,0)}<b>${h(row.name)}</b> <small>${row.sent} 送出</small></div>
 ${proposal?`<p>${C.venue} · ${e.date} · ${C.span(e,' – ')}</p><p>上限 ${e.cap} 人 · ${cash(e.fee)} / 人</p>${e.note?'<p class="note">'+h(e.note)+'</p>':''}`:`<p>${row.date} · ${row.kind}${row.count>1?" · "+row.count+" 人":""} · ${h(row.method)} · <b>${cash(row.amount)}</b></p>${row.memo?'<p class="note">'+h(row.memo)+'</p>':''}`}
 ${mates.length>1?`<div class="split"><small>同批尚待核銷 ${mates.length} 筆 · 合計 ${cash(sumOf(mates))}</small>${db.caps.money&&!mine?btn('approveMany:'+row.batch,'核對同批','','link'):''}</div>`:''}
 ${overlap?'<p class="danger">時段與 #'+overlap.code+' 重疊，需重新選擇時間。</p>':''}
 ${pending?`<div class="reviewactions inline">${self?btn('withdraw:'+kind+':'+row.id,'撤回申請','','outline small'):proposal&&db.caps.requests?(db.admin?btn('reject:'+kind+':'+row.id,'退回','','outline small'):'')+btn('acceptRequest:'+row.id,'承接開團','check','primary small',overlap?'disabled':''):db.caps.money?btn('reject:'+kind+':'+row.id,'退回','','outline small')+btn('approve:'+kind+':'+row.id,'確認收款','check','primary small'):''}</div>`:
 `<div class="decision"><small>${h(row.reviewer)} · ${row.decided}</small>${row.reason?'<p>'+(row.state==='rejected'?'退回原因':'處理說明')+' · '+h(row.reason)+'</p>':''}
 ${mine&&proposal&&row.state==='rejected'?btn('resubmit:'+row.id,'修改後重新送審','edit','link'):''}${proposal&&row.code&&event(row.code)&&!event(row.code).cancelled?btn('detail:'+row.code,'查看活動 #'+row.code,'calendar','link'):''}</div>`}
 </article>`
}
function myRequests(){
 const rows=[...db.claims,...db.proposals].filter(x=>x.author===db.me?.id).sort((a,b)=>b.sent.localeCompare(a.sent))
 show('我的申請',`<div class="elist">${rows.map(x=>requestCard(x,true)).join('')||empty('尚未提出開團或核銷申請。','list',btn('new','申請開團','plus','primary'))}</div>`,'myrequests')
}
function reviewPage(){
 const open=C.queue(db),e=open.filter(x=>x.event),f=open.filter(x=>!x.event)
 const options=[...(db.caps.requests?[['events','開團需求',e.length]]:[]),...(db.caps.money?[['money','付款核銷',f.length]]:[]),...(db.admin?[['members','會員等級',db.members.length]]:[]),['log','處理紀錄',0]]
 if(!options.some(([id])=>id===reviewPane))reviewPane=e.length?'events':f.length?'money':options[0][0]
 const past=[...(db.caps.requests?db.proposals:[]),...(db.caps.money?db.claims:[])].filter(x=>x.state!=='pending').sort((a,b)=>b.decided.localeCompare(a.decided))
 const totals=purposeTotals(f),scopes=reviewKinds.filter(([key])=>key!=='other'||totals.other.count)
 if(!scopes.some(([key])=>key===reviewMoneyScope))reviewMoneyScope='all'
 const shown=scopeOf(f,reviewMoneyScope),body=reviewPane==='events'?e:reviewPane==='money'?shown:past
 const moneyToolbar=`<section class="panel manualReviewSummary"><div class="split"><h3>待核銷款項</h3><b>${f.length} 筆 · ${cash(sumOf(f))}</b></div>
 <p class="hint">付款狀態以你實際查驗的收款為準；入場費與外送代收分開核對。</p><div class="reviewMoneyTotals">${scopes.slice(1).map(([key,label])=>`<div><small>${label}</small><b>${purposeText(totals[key])}</b></div>`).join('')}</div>
 <div class="reviewMoneyFilters" role="group" aria-label="付款類別">${scopes.map(([key,label])=>btn('moneyFilter:'+key,label+(key==='all'?' '+f.length:' '+totals[key].count),'',reviewMoneyScope===key?'primary small':'outline small','aria-pressed="'+(reviewMoneyScope===key)+'"')).join('')}</div>
 <div class="split"><span>目前顯示 ${shown.length} 筆 · ${cash(sumOf(shown))}</span>${shown.length>1?btn('approveMany','核對目前類別款項','check','outline small'):''}</div></section>`
 return head(db.admin?'審核中心':'開團需求',roleName()+' · '+(open.length?'有 '+open.length+' 筆申請等你確認。':'目前沒有待處理的申請。'),db.admin?btn('share','邀請朋友','share','outline'):btn('myrequests','我的申請','list','outline'))+
 `<div class="reviewtabs">${options.map(([id,title,n])=>btn('pane:'+id,title+(n?' <small>'+n+'</small>':''),'',reviewPane===id?'active':'')).join('')}</div>`+
 (reviewPane==='members'?members():`${reviewPane==='money'?moneyToolbar:''}<div class="paymentgrid">${body.map(r=>requestCard(r)).join('')||empty(reviewPane==='log'?'尚無審核紀錄。':reviewPane==='money'&&f.length?'這個類別目前沒有待核銷款項。':'目前沒有需要處理的申請。','check')}</div>`)
}
function members(){
 return `<div class="columns"><section class="panel"><h3>會員名單</h3><p class="hint">指派權限前請核對會員編號。變更後立即生效。</p>
 ${db.members.map((m,i)=>`<div class="memberRow">${avatar(m.name,i)}<div><b>${h(m.name)}</b><small>${m.kind==='line'?'LINE':m.kind==='sim'?'模擬 LINE':'網站'} · ${C.ref(m.id)}</small></div>
 <select aria-label="${h(m.name)} 的會員等級" data-role="${m.id}">${Object.entries(C.roles).filter(([key])=>key!=='owner').map(([key,label])=>`<option value="${key}" ${m.role===key?'selected':''}>${label}</option>`).join('')}</select></div>`).join('')||empty('邀請朋友後，會員會出現在這裡。','users')}</section>
 <aside><section class="panel"><h3>權限說明</h3>${[['一般玩家','報名、候補、提出開團需求、送出核銷、建立外送單。'],['超級玩家','直接開團、承接需求、管理自己的活動與候補、查閱全部付款紀錄；不得核銷或管理他人活動。'],['大師玩家','唯一屋主，管理所有活動、會員等級、付款核銷及收支設定。']].map(([a,b])=>'<p class="perm"><b>'+a+'</b>'+b+'</p>').join('')}</section>
 ${db.history.length?'<section class="panel"><h3>權限異動</h3>'+db.history.slice(0,8).map(r=>'<p class="hint">'+h(r.name)+' · '+h(C.roles[r.from]||r.from)+' 改為 '+h(C.roles[r.to]||r.to)+'<br>'+h(r.sent)+'</p>').join('')+'</section>':''}</aside></div>`
}
function confirmReview(kind,id,decision){
 if(kind==='claim'&&!db.caps.money)throw Error('只有大師玩家可以審核收款。')
 const row=(kind==='proposal'?db.proposals:db.claims).find(x=>x.id===id)
 if(!row||row.state!=='pending')throw Error('找不到待處理的申請。')
 const label=decision==='rejected'?'退回申請':row.event?'核准並開放報名':'已確認收款，完成核銷'
 const summary=row.event?row.event.title+' · '+row.event.date+' '+C.span(row.event,' – '):row.title+' · '+billLine(row)+' · '+row.method+' · '+cash(row.amount)
 show(label,`<form id="decisionForm">${input('kind',kind,'hidden')}${input('id',id,'hidden')}${input('decision',decision,'hidden')}<p class="note">${h(row.name)}${!row.event&&row.author?' · 會員 '+h(C.ref(row.author)):''} · ${h(summary)}</p>
 ${!row.event&&row.memo?'<p class="note">付款備註：'+h(row.memo)+'</p>':''}
 ${decision==='rejected'?field('退回原因','<textarea name="reason" maxlength="150" required autofocus rows="3" placeholder="請說明需要補充或修正的內容。"></textarea>'):row.event?'<p>核准後，這個時段將保留給該活動。</p>':'<p>請先核對實際收到的款項。確認後會更新收款紀錄。</p>'}
 <button class="btn primary wide">${label}</button></form>`)
}

function render(){
 if(!db)return
 if(!db.admin&&!db.me){
   root.innerHTML='<main class="wrap onboarding"><section class="panel">'+logo+'<h2>加入信義桌遊小屋</h2><p>此空間尚未開通 LINE 登入，設定暱稱後即可參加。之後沿用本機會員身分。</p><form id="profileForm">'+field('會員暱稱',input('name',storage.get('name')||'','text','required maxlength="40" autofocus'))+'<button class="btn primary wide">加入小屋</button></form></section></main>'
   return
 }
 if(!navPages().includes(page))page=0
 root.innerHTML=header()+`<main class="wrap">${[home,schedule,payments,delivery,reviewPage,myPage,wishPage][page]()}</main><footer>揪一桌<span>·</span>${OFFLINE?'本機試用資料，不會同步':mode==='demo'?'示範模式，資料保存在此瀏覽器':HOSTED?C.venue:'連線模式'}<span>·</span>台北時間</footer>`
}
function goto(p,d=day()){
 page=p;focus=d;month=d.slice(0,7);filter='全部';showSearch=false;more=false;q='';close();render();scrollTo(0,0);if(HOSTED)rememberHostedPage(page)
}
// Closing times run to 24:00, which is stored as 00:00 of the next day.
function timeField(key,label,value='',optional=false,closing=false){
 const times=Array.from({length:144},(_,i)=>String(Math.floor(i/6)).padStart(2,'0')+':'+String((i%6)*10).padStart(2,'0'))
 if(closing)times.push(times.shift())
 return field(label,`<select name="${key}" ${optional?'':'required'}>${optional?'<option value="">依活動時間</option>':''}${value&&!times.includes(value)?'<option selected disabled>請重選</option>':''}${times.map(t=>`<option value="${t}" ${t===value?'selected':''}>${closing&&t==='00:00'?'24:00':t}</option>`).join('')}</select>`)
}
function spanNote({date,start,end}){
 if(!C.validDate(date)||!start||!end)return ''
 if(start===end&&end!=='00:00')return '開始與結束時間不能相同。'
 const at=t=>Number(t.slice(0,2))*60+Number(t.slice(3)),late=end<=start,length=at(end)-at(start)+(late?1440:0)
 return (end==='00:00'?'當天 24:00 結束，':late?'跨日活動，'+dateText(plus(date,1))+' '+end+' 結束，':'')+'共 '+[Math.floor(length/60)&&Math.floor(length/60)+' 小時',length%60&&length%60+' 分鐘'].filter(Boolean).join(' ')+'。'
}
function edit(code='',proposed=null){
 const e=event(code)||proposed||{code:'',date:focus,start:'19:00',end:'22:00',title:'',fee:C.defaultFee,art:0,cap:6}
  if(code&&!e.manage)throw Error('只能編輯自己的活動。')
 show(code?'編輯活動':db.caps.publish?'新增活動':'申請開團',`<form id="eventform" class="formgrid">${input('code',code,'hidden')}
 ${!db.caps.publish?`<div class="tip fullrow">${ic('info')}<p>以 ${h(db.me?.name||'會員')} 的身分提出需求，等待高階玩家承接。</p></div>`:''}
 ${field('活動名稱',input('title',e.title,'text','required maxlength="40" autofocus placeholder="週末推理桌遊團"'),'fullrow')}
 <fieldset class="fullrow"><legend>活動封面</legend><div class="covers">${['寶石','鐘樓','派對','城堡'].map((label,i)=>`<label><input type="radio" name="art" value="${i}" ${i===e.art?'checked':''} aria-label="${label}">${art(i)}</label>`).join('')}</div></fieldset>
 ${field('活動日期',input('date',e.date,'date','required'))}${field('場地','<span class="nameplate">'+ic('pin',17)+C.venue+'</span>')}
 ${timeField('start','開始時間',e.start)}${timeField('end','結束時間',e.end,false,true)}
 <p class="hint fullrow" id="spanNote" role="status">${spanNote(e)}</p>
 ${field('人數上限',input('cap',e.cap,'number','min="1" max="100" required'))}${field('每人入場費（元）',input('fee',(db.admin||code?e.fee:C.defaultFee)/100,'number','min="0" step="1" required'+(db.admin?'':' readonly')))}
 ${field('活動說明',input('note',e.note,'text','maxlength="220" placeholder="教學、集合時間等（選填）"'),'fullrow')}
 ${db.caps.publish?`<label class="check fullrow"><input name="closed" type="checkbox" ${e.closed?'checked':''}>暫停開放報名</label>`:''}
 <button class="btn primary wide fullrow">${code?'儲存變更':db.caps.publish?'直接發布活動':'送出開團需求'}</button></form>`,'edit')
}
function whoLabel(){
 const me=db.me
 return `<div class="nameplate fullrow">${me?.kind==='line'||me?.kind==='sim'?ic('line',24):ic('user')}<b>${h(me?.name)}</b> <small>${me?.kind==='line'?'LINE 已連結':me?.kind==='sim'?'模擬 LINE 名稱':'會員名稱'}</small></div>`
}
function arriveFields(p={}){
 return timeField('arrival','預計到達',p.arrival,true)+timeField('departure','預計離開',p.departure,true,true)+field('備註（選填，僅本人與活動管理者可見）',`<textarea name="memo" rows="2" maxlength="180" placeholder="例如：會晚到，請先開始。">${h(p.memo||'')}</textarea>`,'fullrow')
}
const attendanceBaseline=p=>({id:p.id,extra:p.extra||0,arrival:p.arrival||'',departure:p.departure||'',memo:p.memo||''})
const attendanceConflict='報名資料已在其他裝置更新，請重新開啟活動確認最新資料。'
function attendanceDraft(v){
 return {count:v.count===undefined?null:Number(v.count),arrival:v.arrival||'',departure:v.departure||'',memo:v.memo||''}
}
function attendanceRecoveryNote(recovery){
 if(!recovery)return ''
 const d=recovery.draft,number=Number.isInteger(d.count)&&d.count>=1?d.count+' 人（含本人）':'未修改人數'
 return `<div class="note" role="status"><b>${h(recovery.message)}</b><p>以下是剛才未送出的草稿，尚未寫入。請核對最新報名與費用後再決定是否送出。</p><p>人數：${h(number)} · 到達：${h(d.arrival||'依活動時間')} · 離開：${h(d.departure||'依活動時間')}<br>備註：${h(d.memo||'（無）')}</p></div>`
}
function detail(code,recovery=null){
 const e=event(code)
 if(!e||e.cancelled){
   if(recovery)return show('活動已更新','<p>找不到活動或已取消，目前不能報名。</p>'+attendanceRecoveryNote(recovery),'detail:'+code)
   return notice('找不到活動或已取消。')
 }
 const mine=e.people.find(p=>p.mine),available=!e.closed&&['報名中','已額滿'].includes(status(e)),pendingWait=e.waitlist?.find(p=>p.mine),manage=e.manage
 // Only an uncommitted new registration may retain its editable inputs on refresh.
 // For an existing booking always display the latest values with the old draft separately.
 const d=recovery?.draft,prefill=recovery?.prefill&&!mine&&!pendingWait&&available&&Number.isInteger(d?.count)&&d.count>=1&&d.count<=e.cap?{extra:d.count-1,arrival:d.arrival,departure:d.departure,memo:d.memo}:null
 const form=!db.admin&&!pendingWait&&(mine||available)?`<form id="guest" data-code="${code}" data-mode="${mine?'attend':'join'}"${mine?' data-attendance-baseline="'+h(JSON.stringify(attendanceBaseline(mine)))+'"':''} class="formgrid">${whoLabel()}
 ${mine?`<div class="split fullrow"><b>${mine.free||!e.fee?'免收費':mine.paid?'已核銷':mine.waiting?'待核銷':'待付 '+cash(e.fee*C.party(mine))}</b>${!mine.free&&!mine.paid&&e.fee&&!mine.waiting?btn('claim:'+mine.id,'我已付款，申請核銷','wallet','link'):btn('page:5','查看帳單','','link')}</div>`:''}
 ${mine?.waiting&&status(e)!=='已結束'?'<p class="hint fullrow">目前已申請核銷，暫時不能取消報名或更改人數。若尚未付款或申請有誤，請先到「我的帳單」撤回核銷申請，再回到活動調整；若已付款請先聯絡屋主。</p>':''}
 ${mine?.paid&&status(e)!=='已結束'?'<p class="hint fullrow">收款已確認，如需取消報名或更改人數，請洽屋主處理。</p>':''}
 ${status(e)==='已結束'?'<p class="fullrow">本次活動已結束。</p>':partyFields(e,mine||prefill||undefined,!!(mine?.paid||mine?.waiting))+arriveFields(mine||prefill||undefined)+(mine?'<button class="btn primary fullrow">更新報名資料</button>':joinButtons(e,prefill?C.party(prefill):1))}</form>
 ${mine&&!mine.paid&&!mine.waiting&&status(e)!=='已結束'?btn('leave:'+code,'取消報名','','link danger wide'):''}`:pendingWait?'':e.closed&&status(e)!=='已結束'?'<p>報名已截止，目前不開放報名或新增候補。</p>':status(e)==='已結束'?'<p>本次活動已結束。</p>':'<p>目前無法報名。</p>'
 const waitInfo=pendingWait?`<div class="note">已加入候補 · 第 ${e.waitPosition} 順位 · 共 ${C.party(pendingWait)} 人${e.closed&&status(e)!=='已結束'?' · 報名已截止，仍可取消候補':''} ${btn('leaveWaitlist:'+code,'取消候補','','link danger')}</div>`:''
 const waitManager=manage?`<div class="split divider"><h3>候補名單</h3><b>${e.waitCount||0} 組</b></div>${(e.waitlist||[]).map((p,i,list)=>{
   const reason=status(e)==='已結束'?'活動已結束':e.closed?'報名已截止':C.seats(e)+C.party(p)>e.cap?'名額不足，須整組核准':''
   const schedule=[p.arrival&&'到 '+p.arrival,p.departure&&'離 '+p.departure,p.memo].filter(Boolean).map(h).join(' · ')
   return `<div class="payrow"><div class="pname"><b>${i+1}. ${h(p.name)}</b><small>共 ${C.party(p)} 人${reason?' · '+reason:''}</small>${schedule?'<small>'+schedule+'</small>':''}</div>${btn('waitUp:'+code+':'+p.id,'↑','','outline small',i===0?'disabled':'')}${btn('waitDown:'+code+':'+p.id,'↓','','outline small',i===list.length-1?'disabled':'')}${btn('waitApprove:'+code+':'+p.id,'核准','','primary small',reason?'disabled':'')}${ib('waitRemove:'+code+':'+p.id,'close','移除候補')}</div>`
 }).join('')||'<p class="hint">目前無候補。</p>'}`:''
 show('活動詳情 <span class="quiet">#'+e.code+'</span>',`<div class="dlhead">${art(e.art)}<div><h2>${h(e.title)}</h2><p>${dateText(e.date)} ${C.span(e,' – ')}</p><p>${C.venue} · ${cash(e.fee)} / 人</p>${badge(e)}</div></div>
 ${e.note?`<p class="note">${h(e.note)}</p>`:''}
 ${manage?`<div class="inline tools">${btn('edit:'+code,'編輯','edit','outline small')}${db.admin?btn('share:'+code,OFFLINE?'複製本機活動':'分享活動','share','outline small'):''}${raw&&mode==='demo'?btn('askjoin:'+code,'模擬參加','line','outline small'):''}</div>`:''}
 <div class="split divider"><h3>${manage?'報名名單':mine?'已報名':'參加活動'}</h3><b>${C.seats(e)} / ${e.cap} 人</b></div>
 ${manage?`<form id="addperson" class="addperson" data-code="${code}">${input('name','','text','maxlength="24" required placeholder="輸入朋友的暱稱"')}<button class="btn primary">${ic('plus')}新增</button></form>${db.contacts.length?btn('memberAdd:'+code,'從會員名單加入','users','link'):''}${e.people.map(p=>payRow(e,p,true)).join('')||empty('還沒有人報名','users')}
 <div class="split bottom"><span>已收 ${cash(sums([e]).paid)} / ${cash(sums([e]).due)}</span>${btn('cancelEvent:'+code,'取消活動','','link danger')}</div>`:''}${attendanceRecoveryNote(recovery)}${!db.admin?form+waitInfo:''}${waitManager}`,'detail:'+code)
}
function account(){
 const me=db.me
 if(HOSTED)return hostedAccount()
 show('我的空間',`${whoLabel()}<p class="hint">${roleName()}${!db.admin&&me?' · 會員編號 '+C.ref(me.id):''}</p>
 <div class="tip">${ic('info')}<p>${OFFLINE?'目前為'+offlineMode()+'；資料只存在此瀏覽器，不會同步至其他裝置。開啟正式站不會自動搬移試用資料。'+(mode==='demo'?'本機空白帳本可自行新增資料，切換時會保留各自的內容。':'本機空白帳本會保留你先前輸入的資料，切換不會清空。'):mode==='demo'?'示範模式會保留這台裝置的試跑內容，與正式資料分開。':'資料由網站同步儲存。'}</p></div>
 ${OFFLINE?productionLink('primary wide'):''}
 ${!db.admin?btn('myrequests','我的申請','list','outline wide')+btn('page:5','我的帳單','wallet','outline wide'):''}
 ${!raw&&me?.kind==='line'?btn('lineLogout','登出會員','','outline wide'):''}
 ${raw&&mode==='demo'?btn('asFriend',asFriend?'返回屋主畫面':'以朋友身分體驗','user','primary wide'):''}
 ${db.admin?btn('page:4','審核中心','list','outline wide')+btn('pane:members','會員等級','users','outline wide')+btn('switch',mode==='demo'?(OFFLINE?'切換至本機空白帳本':live?.lineTest?'切換至測試帳本':'切換至正式空間'):'回到示範模式','refresh','outline wide')+
 (mode==='demo'?btn('reset','重設示範資料','refresh','outline wide'):!OFFLINE?btn('share','邀請會員','share','outline wide')+btn('rotate','重新產生邀請連結','refresh','outline wide'):'')+
 btn('backup','匯出資料備份','copy','outline wide')+(raw?'<label class="btn outline wide">'+ic('upload')+'還原本機備份<input class="sr" type="file" id="restore" accept=".json"></label>':'')+btn('setup','LINE 串接資料','line','outline wide'):''}`)
}
function setup(){
 if(HOSTED)return location.assign('/admin#system')
 const local=!!live?.localLineSetup
 const link=(url,label,style='outline')=>`<a class="btn ${style} wide lineLink" href="${h(url)}" target="_blank" rel="noopener noreferrer">${label} ↗</a>`
 const tip=local?'目前是獨立測試帳本。請到本機設定頁確認驗證結果與私訊回覆次數。':OFFLINE?'此單機檔不會連到 LINE。請在本機設定頁填密鑰，單機資料不會上傳。':live?.connected?'伺服器已填入 LINE 設定，請另行驗證 Webhook 及對話。':'目前使用伺服器版。請在伺服器設定頻道金鑰，或另外啟動本機單人測試。'
 const cta=OFFLINE||local?link(local?'/setup':'http://127.0.0.1:8788/setup','開啟本機設定頁','primary'):''
 const url=!OFFLINE&&!local&&location.protocol==='https:'?location.origin:''
 show('LINE 串接資料',`<div class="tip">${ic('line',25)}<p>${tip}</p></div>
 <h3>會員登入 · ${live?.lineEnabled?'已設定 LINE Login':'尚未設定'}</h3>
 <p class="hint">${OFFLINE?'此為單機版。請在 HTTPS 伺服器版啟用會員登入。':local?'本機單人測試只處理私訊。網站授權請使用 HTTPS 伺服器版。':live?.lineEnabled?'新會員請使用活動邀請連結。已綁定的會員可從首頁登入。':'在官方帳號所屬的 Provider 建立 LINE Login 頻道和 LIFF，勾選 openid 和 profile。將 LIFF_ID 與 LINE_LOGIN_CHANNEL_ID 設定在伺服器後重新啟動。'}</p>
 ${url?'<p>LIFF Endpoint URL</p><code>'+h(url)+'/</code>':''}
 <h3>官方帳號私訊</h3>
 ${local?'':`<ol class="help">
 <li>在 LINE Developers 開啟 Messaging API 頻道。從 Basic settings 取得 <b>Channel secret</b> 和個人的 <b>Your user ID</b>，從 Messaging API 取得 <b>Channel access token</b>。</li>
 <li>${OFFLINE?'解壓原始碼包後，雙擊 <b>Start-LINE.cmd</b>。等本機設定頁開啟再輸入三項資料。':'要做單人測試，可在電腦執行 <b>Start-LINE.cmd</b>，或使用伺服器的單人模式。'}純私訊測試不需 LIFF。</li>
 <li>設定工具可建立臨時網址或使用你的 HTTPS 網域。先驗證接收端，再核對後台，避免覆蓋既有服務。</li></ol>`}
 ${cta}
 ${link('https://developers.line.biz/console/','LINE Developers Console')}
 ${local?'':`<form id="lineUrl" class="lineUrl">${field('已有公開網域？預先產生 Webhook URL',input('base',url,'url','required maxlength="500" placeholder="https://bot.yourdomain.tw" autocomplete="off"'))}<button class="btn outline wide">產生串接資料</button><p class="hint">只在此頁組合網址，不會修改 LINE 後台。</p></form>`}
 ${raw?btn('chat','開啟模擬私訊','line','outline wide'):''}`,'lineSetup')
}
function lineDetails(base){
 const url=C.lineEndpoint(base)
 const lines=['揪一桌 · 信義桌遊小屋','LINE Messaging API 單人測試','Webhook URL',url,'','接收 POST · x-line-signature','本機設定工具僅轉送 127.0.0.1:8789，勿公開 8788。','伺服器模式使用 PUBLIC_URL='+new URL(url).origin,'','單人測試欄位（僅在主機填寫）','LINE_CHANNEL_SECRET','LINE_CHANNEL_ACCESS_TOKEN','LINE_TEST_USER_ID','主機模式另需 ADMIN_KEY，本機精靈自動產生。','','核對既有服務後才啟用。私訊「活動」→「參加 活動編號 +2」→「帳單」。']
 show('Webhook URL',`<p class="hint">已組合網址。請先確認主機已連線並通過驗證。</p><textarea rows="3" id="sharetext" readonly>${h(url)}</textarea>${btn('copytext','複製 Webhook URL','copy','primary wide')}${btn('saveLine','下載串接資料（不含金鑰）','list','outline wide')}${btn('setup','返回串接設定','left','outline wide')}`,'lineDetails')
 $('#sharetext').dataset.sheet=lines.join('\r\n')
}
function share(code){
 const e=event(code),online=mode==='live'&&!OFFLINE
 if(online&&db.lineTest){
    const message=(e?C.info(e)+'\n':'')+'請由指定測試帳號私訊「'+(e?'參加 '+code:'活動')+'」。'+(db.lineEnabled?'\n'+location.origin+'/#invite='+db.invite+(e?'&event='+code:''):'')
    show('單人測試',`<p>只開放給指定測試者，其他朋友暫時無法使用。</p><textarea rows="7" readonly id="sharetext">${h(message)}</textarea>${btn('copytext','複製測試內容','copy','primary wide')}`);return
 }
 const value=(e?C.info(e)+'\n'+(e.note||'')+'\n':'')+(online?location.origin+'/#invite='+db.invite+(e?'&event='+code:'')+(!HOSTED||db.lineChat?'\n\n加入官方帳號後，私訊傳送以下指令\n加入 '+db.invite:''):e?(OFFLINE?'請在模擬私訊輸入':'請私訊助手')+'「參加 '+code+'」，如有同行者可用「參加 '+code+' +2」。':'')
 show(OFFLINE?'複製本機活動':'邀請朋友',`<p>${OFFLINE?'目前僅可複製試用活動內容；這不是正式報名邀請，資料不會同步。':online?'持有邀請連結即可加入。請只交給信任的朋友。':'目前可複製活動內容，並在模擬私訊試跑。'}</p><textarea rows="7" readonly id="sharetext">${h(OFFLINE?'本機試用資料，非正式報名邀請。\n'+value:value)}</textarea>${btn('copytext','複製內容','copy','primary wide')}${e&&raw&&mode==='demo'?btn('askjoin:'+code,'用朋友身分體驗','line','outline wide'):''}`)
}
function joinButtons(e,count=1){
 const left=e.cap-C.seats(e)
 return `<button class="btn primary fullrow" data-seats="${left}" ${left>=count?'':'disabled'}>${!left?'已額滿':count>left?'僅剩 '+left+' 席，可加入候補':'確認參加'}</button><button name="wait" class="btn outline fullrow">加入候補</button>`
}
function partyFields(e,p={},locked=false){
 const n=C.party(p),fee=p.free?0:e.fee
 const max=p.id?(e.closed?n:Math.max(n,e.cap-C.seats(e)+n)):e.cap
 return `<div class="partyBox fullrow">
 <label for="partySize">參加人數<small>含本人</small></label>
 <div class="stepper">
 <button type="button" data-step="-1" aria-label="減少一人" ${locked||n<=1?'disabled':''}>−</button>
 <input id="partySize" name="count" data-party="${fee}" type="number" inputmode="numeric" min="1" max="${max}" step="1" value="${n}" required ${locked?'disabled':''}>
 <button type="button" data-step="1" aria-label="增加一人" ${locked||n>=max?'disabled':''}>+</button>
 </div><strong data-total aria-live="polite">${cash(n*fee)}</strong></div>`
}
function syncParty(el,step=0){
 const box=el.closest('.partyBox'),max=Number(el.max)
 if(step&&!el.disabled){const n=Number(el.value);el.value=el.value===''||!Number.isFinite(n)?1:Math.min(max,Math.max(1,Math.round(n)+step))}
 const n=Number(el.value),valid=Number.isInteger(n)&&n>=1&&n<=max
 box.querySelector('[data-step="-1"]').disabled=el.disabled||n<=1
 box.querySelector('[data-step="1"]').disabled=el.disabled||n>=max
 box.querySelector('[data-total]').textContent=valid?cash(n*Number(el.dataset.party)):'—'
 const join=el.form?.querySelector('[data-seats]')
 if(join){
   const left=Number(join.dataset.seats)
   join.disabled=!valid||n>left
   join.textContent=!left?'已額滿':n>left?'僅剩 '+left+' 席，可加入候補':'確認參加'
 }
}
document.addEventListener('input',ev=>{if(ev.target.matches('[data-party]'))syncParty(ev.target)})
document.addEventListener('click',ev=>{
 const button=ev.target.closest('[data-step]')
 if(button)syncParty(button.closest('.stepper').querySelector('input'),Number(button.dataset.step))
})
function changeParty(code,id){
 const e=event(code),p=e.people.find(p=>p.id===id)
 show('調整參加人數',`<form id="partyForm" data-code="${code}" data-person="${id}"><p>${h(p.name)} · ${h(e.title)}</p>${partyFields(e,p)}<button class="btn primary wide">更新人數與費用</button></form>`)
}

const sampleText=`${day().replace('-',' 年 ').replace('-',' 月 ')} 日
下午 6:21
小宇，感謝您的訂單
以下是您在巷口牛肉麵訂購的電子明細。
總計 $1,024.00
$45.00
已使用 Uber One 優惠和其他獎勵
小宇 (您)
1 牛魔王雙料冠軍麵 (牛肉+牛肚) $370.00
要蔥, 細麵
阿哲
1 招牌原汁牛肉麵 $310.00
要蔥, 粗麵
米米
1 招牌原汁牛肉麵 $310.00
要蔥, 粗麵
餐點小計金額 $990.00
外送費 $10.00
服務費 $69.00
外送費優惠 -$10.00
會員獎勵 -$35.00`
function pushChat(body,speaker='',action=''){
 chat.push({body,speaker,action,at:clock(),dm:true})
 chat=chat.slice(-60);storage.put('dm-'+mode+'-'+activeUser(),chat)
}
function openChat(code='',draft=''){
 if(!raw)return setup()
 if(code&&mode==='demo'&&!asFriend)switchPerson(0)
 const e=event(code)
 if(!chat.length)pushChat('嗨，'+db.me.name+'！這是你的私人聊天室。輸入「活動」「帳單」或「收支」就能查詢。用迴紋針傳 Uber Eats 收據，我會整理每人的餐費。')
 if(e)pushChat(C.info(e)+(status(e)==='報名中'?'\n可點「參加」選擇人數。':''),'','detail:'+code)
 let quick=C.quick(raw,activeUser(),db.admin,dmLast)
 if(e&&!db.admin&&status(e)==='報名中'&&!e.people.some(p=>p.mine))quick=[['參加 #'+code,'選擇人數 '+code],...quick.filter(q=>q[1]!=='選擇人數 '+code)]
 const tools=mode==='demo'&&db.admin?btn('sample','範例收據','receipt','small outline'):''
 show(ic('line',27)+' LINE 模擬私訊',`<div class="chattop">${mode==='demo'?trialSwitch('persona'):whoLabel()}<span>一對一 · 不對外傳送</span></div>
 <div class="messages" id="messages">${chat.map(m=>`<div class="message ${m.speaker?'self':''}">${m.speaker?'':'<span class="botpic">'+logo+'</span>'}<div><small>${h(m.speaker||'揪一桌助手')} · ${h(m.at)}</small><div class="bubble">${h(m.body)}${m.action?btn(h(m.action),m.action.startsWith('foodday')?'查看分帳':m.action==='myrequests'?'我的申請':m.action==='page:5'?'查看帳單':'查看活動','','link wide'):''}</div></div></div>`).join('')}</div>
 <div class="quick">${tools}${quick.map(([label,cmd])=>btn('cmd:'+h(cmd),h(label),'','small outline')).join('')}</div>
 <form id="chatbox"><label class="ib attach" title="傳送 Uber Eats PDF" aria-label="傳送 Uber Eats PDF">${ic('clip',23)}<input id="chatfile" type="file" class="sr" accept="application/pdf,.pdf"></label>${input('message',draft,'text','id="message" autocomplete="off" placeholder="私訊助手或附加 PDF" maxlength="300"')}<button class="ib submit" title="傳送訊息" aria-label="傳送訊息">${ic('send')}</button></form>`,'chat','chatmodal')
 $('#messages').scrollTop=$('#messages').scrollHeight
}
async function say(text){
 if(!text.trim())return
 pushChat(text,db.me.name)
 dmLast=text.trim()
 try{
   if(/^分帳(?:\s|$)/.test(text)){
     const d=text.trim().split(/\s+/)[1]||day()
     pushChat(db.orders.filter(o=>o.date===d).map(C.bill).join('\n\n')||'這天尚無外送單。')
   }else{
     const out=await update({type:'privateText',text})
     const joined=text.normalize('NFKC').match(/^(?:我想|我要|請幫我|幫我|想要)?(?:參加|報名|同行)\s*#?(\d+)/)
     const act=joined?'detail:'+joined[1]:!db.admin&&/帳單|付款|核銷/.test(text)?'page:5':!db.admin&&text.startsWith('開團')?'myrequests':''
     pushChat(out,'',act)
   }
 }catch(e){pushChat(e.message)}
 openChat();$('#message')?.focus()
}
function openImport(){
 show('匯入外送單',`<p>上傳 Uber Eats 的繁體中文 PDF 電子明細，系統會依點餐人整理，核對實付總額後加入當天分帳，並讓你一次對應所有點餐人的會員帳號。</p>
 <label class="drop" id="drop">${ic('upload',30)}<strong>選取 PDF 或拖曳至這裡</strong><span>含文字的電子明細 · 5 MB 以內</span><input id="pdffile" type="file" class="sr" accept="application/pdf,.pdf"></label>
 ${mode==='demo'&&db.admin?btn('sample','使用範例收據試算','receipt','outline wide'):''}
 <details><summary>改用明細文字</summary><form id="paste"><textarea name="text" required rows="7" placeholder="貼上從日期、總計到餐點及所有費用的明細文字"></textarea><button class="btn primary wide">整理分帳</button></form></details>
 ${btn('manual','改用手動新增外送單','plus','outline wide')}
 <p class="hint">${OFFLINE||HOSTED?'PDF 在瀏覽器內處理，不會上傳原檔。':'由此網站的伺服器讀取 PDF。'}只記錄店家、日期、點餐人、品項與金額，不儲存原檔、地址或付款卡號。</p>`,'import')
}
async function ingest(file,text=''){
 if(uploading)return
 const inChat=modal==='chat'
 uploading=true
 if(inChat){pushChat('📎 Uber Eats 電子明細.pdf',db.me.name)}
 try{
   if(file){
    if(file.size>5242880)throw Error('檔案超過 5 MB。')
    notice('正在整理電子明細…')
    if(HOSTED)await loadPdfTools()
    if(OFFLINE||HOSTED) text=await C.R.extract(new Uint8Array(await file.arrayBuffer()))
    else{
      const data=await request(file,true)
      const o=data.order
      if(!confirmDinerLabels(o,undefined,'若為同一人，取消後可改用明細文字或手動新增修正名稱。'))return
      const id=await update({type:'manual',order:o,fromPDF:true})
      return finish(id)
    }
   }
   // The full text also holds the address and card, so the production site sends only the parsed order.
   const parsed=C.R.parse(text)
   if(!confirmDinerLabels(parsed,undefined,'若為同一人，取消後可改用明細文字或手動新增修正名稱。'))return
   const id=await update(HOSTED?{type:'manual',order:parsed,fromPDF:true}:{type:'receipt',text})
   finish(id)
 }catch(e){
   const why=/[\u3400-\u9fff]/.test(e.message)?e.message:'無法讀取這份 PDF。請確認檔案可開啟、含有文字且未加密。'
   if(inChat){pushChat(why);openChat()}else problem(why)
 }finally{uploading=false}
 function finish(id){
   const o=order(id)
   if(inChat){pushChat('已核對總額，整理完成。可在外送分帳核對會員。\n'+C.bill(o),'','foodday:'+o.date);openChat()}
   else goto(3,o.date)
   matchDiners(o)
   notice('已加入 '+o.date+' 的外送分帳。')
 }
}
function manual(){
 const choices=[...new Set([db.me?.name,...onDay(focus).flatMap(e=>e.people.map(p=>p.name))].filter(Boolean))]
 show('手動新增外送單',`<form id="manual" class="formgrid">${field('店家',input('shop','','text','required maxlength="70" placeholder="店家名稱" autofocus'),'fullrow')}${field('訂單日期',input('date',focus,'date','required'))}${field('時間',input('clock',clock(),'time','required'))}
 <div class="fullrow"><b>點餐明細</b><datalist id="diners">${opts(choices,'')}</datalist><div id="manualitems">${itemRow()}</div>${btn('additem','新增品項','plus','link')}</div>
 ${field('外送費與服務費（元）',input('fees',0,'number','min="0" step="0.01" required'))}${field('折抵總額（元）',input('discount',0,'number','min="0" step="0.01" required'))}
 <button class="btn primary fullrow">儲存並分帳</button></form>`,'manual')
}
function itemRow(){return `<div class="itemrow">${input('diner','','text','required placeholder="點餐人" list="diners" maxlength="36"')}${input('label','','text','required placeholder="餐點" maxlength="120"')}${input('amount','','number','required placeholder="金額" min="0" step="0.01"')}${ib('rmitem','close','移除品項')}</div>`}
async function copy(s){
 try{await navigator.clipboard.writeText(s);notice('已複製，可私訊分享。')}
 catch{show('複製文字',`<p>請選取下方文字複製。</p><textarea id="tocopy" rows="10" readonly>${h(s)}</textarea>`);$('#tocopy').select()}
}
function download(name,body,type){
 const link=document.createElement('a'),url=URL.createObjectURL(new Blob([body],{type}))
 link.href=url;link.download=name;document.body.appendChild(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
function downloadCSV(){
 const rows=[['日期','活動','姓名','參加人數','應收','實收','狀態']]
 sorted(db.events).filter(e=>e.date.startsWith(focus.slice(0,7))&&!e.cancelled).forEach(e=>e.people.forEach(p=>rows.push([e.date,e.title,p.name,C.party(p),p.free?0:e.fee*C.party(p)/100,p.paid?e.fee*C.party(p)/100:0,p.free||!e.fee?'免收費':p.paid?'已收費':'未收費'])))
 download('入場費_'+focus.slice(0,7)+'.csv','\ufeff'+rows.map(r=>r.map(x=>'"'+String(x).replace(/^[=+@\-\t]/,a=>"'"+a).replaceAll('"','""')+'"').join(',')).join('\r\n'),'text/csv;charset=utf-8')
}
async function action(act,el){
 const [key,id,k]=act.split(':')
 if(HOSTED&&await hostedAction(key,id))return
 switch(key){
 case 'lineLogout':
   if(lineSdk?.isLoggedIn()&&!lineSdk.isInClient())lineSdk.logout()
   sessionStorage.removeItem('tableday-admin')
   location.replace('/');break
 case 'lineRetry':history.replaceState(null,'',memberURL());location.reload();break
 case 'bindLine':
   live=await request({type:'bindLine',member:live.pendingLink.id})
   previewToken=null;finishLogin();notice('已綁定 LINE，原有會員資料已保留。');break
 case 'close':close();break
 case 'page':goto(+id);break
 case 'adminLogin':adminLogin();break
 case 'account':account();break
 case 'setup':setup();break
 case 'saveLine':download('TableDay-LINE.txt','\ufeff'+$('#sharetext').dataset.sheet,'text/plain;charset=utf-8');break
 case 'asFriend':switchPerson(asFriend?-1:0);break
 case 'switch':asFriend=false;reviewPane='';dmLast='';mode=mode==='demo'?'live':'demo';storage.put('mode',mode);restore();goto(0);notice(mode==='demo'?'已切換為示範模式':OFFLINE?'已切換至本機空白帳本（不會同步）':live?.lineTest?'已切換至測試帳本':'已切換至正式空間');break
 case 'reset':if(confirm(OFFLINE?'重設示範資料的活動、收費和對話？本機空白帳本及正式站不受影響。':'重設示範空間的活動、收費和對話？正式空間不受影響。')){
  storage.put('demo',C.demo());for(const id of ['local-owner','sim-0','sim-1','sim-2','sim-3'])storage.put('dm-demo-'+id,[])
  reviewPane='';dmLast='';restore();goto(0)
 }break
 case 'backup':download('揪一桌_'+day()+'.json',JSON.stringify(raw||{events:db.events,orders:db.orders,next:db.next,claims:db.claims,proposals:db.proposals,reports:db.reports,members:db.members,wishes:db.wishes},null,2),'application/json');break
 case 'claim':claimForm(id);break
 case 'claimMany':claimManyForm(id);break
 case 'wish':wishForm(id);break
 case 'wishDetail':wishDetail(id);break
 case 'wishPane':wishPane=id;render();break
 case 'grantWish':grantForm(id);break
 case 'voteWish':{const w=wishById(id);await update({type:'voteWish',id,on:!w?.voted});if(modal==='wish:'+id)wishDetail(id);break}
 case 'removeWish':if(confirm('確定移除「'+(wishById(id)?.title||'')+'」？附議紀錄會一併刪除。')){await update({type:'removeWish',id});close();notice('已移除許願籤。')}break
 case 'approveMany':approveManyForm(id);break
 case 'remind':{
  const list=db.dues.filter(d=>id==='all'||d.id===id)
  if(!list.length)throw Error('目前沒有待付款項。')
  if(confirm('提醒 '+(list.length>1?list.length+' 位會員':list[0].name)+'，待付合計 '+cash(list.reduce((n,d)=>n+d.total,0))+'？\n會員開啟網站時會看到，不會傳送 LINE 訊息。'))notice('已提醒 '+await update({type:'remind',members:list.map(d=>d.id)})+' 位會員。')
  break
 }
 case 'myrequests':myRequests();break
 case 'pane':reviewPane=id;goto(4);break
 case 'reviewMoney':reviewPane='money';reviewMoneyScope='all';goto(4);break
 case 'moneyFilter':if(!db.caps.money)throw Error('只有大師玩家可以審核收款。');if(reviewKinds.some(([key])=>key===id)){reviewMoneyScope=id;render()}break
 case 'acceptRequest':if(confirm('確定承接此需求並直接發布活動？')){const code=await update({type:'acceptRequest',id});detail(code);notice('已承接並發布活動。')}break
 case 'waitApprove':await update({type:'waitApprove',code:id,person:k});detail(id);notice('已核准候補。');break
 case 'waitRemove':if(confirm('確定移除候補？')){await update({type:'waitRemove',code:id,person:k});detail(id)}break
 case 'waitUp':case 'waitDown':await update({type:'waitMove',code:id,person:k,direction:key==='waitUp'?-1:1});detail(id);break
 case 'leaveWaitlist':await update({type:'leaveWaitlist',code:id});detail(id);notice('已取消候補。');break
 case 'approve':confirmReview(id,k,'approved');break
 case 'reject':confirmReview(id,k,'rejected');break
 case 'resubmit':edit('',db.proposals.find(r=>r.id===id)?.event);break
 case 'withdraw':if(confirm('確定撤回這一筆申請？')){await update({type:'review',kind:id,id:k,decision:'withdrawn'});if(modal==='myrequests')myRequests();notice('已撤回申請。')}break
 case 'expense':expense(id);break
 case 'ratios':ratioForm();break
 case 'deleteExpense':if(confirm('刪除後本月結餘將重新計算，確定嗎？')){await update({type:'deleteExpense',id});close();notice('支出已刪除。')}break
 case 'party':changeParty(id,k);break
 case 'aliases':aliases();break
 case 'forgetDiner':
  await update({type:'forgetDiner',id})
  if(db.dinerAliases.length)aliases();else close()
  notice('已移除配對，原有帳單不變。');break
 case 'matchDiners':matchDiners(order(id));break
 case 'foodLink':case 'memberAdd':case 'seatLink':linkForm(key,id,k);break
 case 'more':more=true;render();break
 case 'search':showSearch=!showSearch;q='';render();$('#query')?.focus();break
 case 'filter':filter=id;more=false;render();break
 case 'date':goto(1,id);break
 case 'today':goto(page===0?1:page);break
 case 'shift':goto(page,plus(focus,+id));break
 case 'month':{const t=new Date(month+'-01');t.setUTCMonth(t.getUTCMonth()+Number(id));month=t.toISOString().slice(0,7);render();break}
 case 'new':edit();break
 case 'participate':detail(id);break
 case 'edit':edit(id);break
 case 'detail':detail(id);break
 case 'share':share(id);break
 case 'rotate':if(confirm('要讓原邀請連結失效嗎？')){await update({type:'invite'});share()}break
 case 'copytext':await copy($('#sharetext').value);break
 case 'remove':if(confirm('要從這場活動移除此人嗎？')){await update({type:'remove',code:id,person:k});detail(id)}break
 case 'leave':if(confirm('要取消這次報名嗎？')){await update({type:'leave',code:id});close();notice('已取消報名。')}break
 case 'cancelEvent':if(confirm('取消後會從活動及場地清單移除，確定嗎？')){await update({type:'cancelEvent',code:id});close();notice('活動已取消。')}break
 case 'unpaid':feeFilter=!feeFilter;render();break
 case 'exportPublicReport':exportPublicReport();break
 case 'export':downloadCSV();break
 case 'chat':openChat();break
 
 case 'askjoin':openChat(id);break
 case 'cmd':await say(act.slice(4));break
 case 'foodday':goto(3,id);break
 case 'import':openImport();break
 case 'sample':if(mode!=='demo'||!db.admin)throw Error('請切換到示範模式。');await ingest(null,sampleText);break
 case 'manual':manual();break
 case 'additem':$('#manualitems').insertAdjacentHTML('beforeend',itemRow());break
 case 'rmitem':if($('#manualitems').childElementCount>1)el.closest('.itemrow').remove();break
 case 'copyday':await copy(dailyBill());break
 case 'copybill':await copy(C.bill(order(id)));break
 case 'dayChat':pushChat(dailyBill(),'屋主');openChat();break
 case 'deleteOrder':if(confirm('確定刪除這張外送單並重新計算當日分帳嗎？'))await update({type:'deleteOrder',orderId:id});break
 case 'foodPaid':{
  if(!db.admin)throw Error('只有大師玩家可確認外送收款。')
  const o=order(id),r=o&&C.shares(o)[+k]
  if(!r)throw Error('找不到這筆餐費，請重新整理。')
  if(r.amount===0){notice('此筆餐費為零元，免收款。');break}
  const verb=r.paid?'改回未收款':'標記已收款'
  const diner=dinerIdentity(o,r).name
  if(confirm(verb+'？\n'+diner+'\n'+o.date+' · '+o.shop+' · 外送費 '+cash(r.amount)+'\n只變更這張訂單的「'+r.name+'」收款狀態，不影響入場費。'))await update({type:'foodPaid',orderId:id,name:r.name,on:!r.paid})
  break
 }
 case 'rename':{
 const item=order(id).items[+k]
 show('指定點餐人',`<form id="rename" data-order="${id}" data-index="${k}"><p>${h(item.label)} · ${cash(item.amount)}</p>${field('姓名或暱稱',input('name',item.name,'text','required maxlength="36" autofocus list="members"'))}<datalist id="members">${opts([...new Set(onDay(focus).flatMap(e=>e.people.map(p=>p.name)).filter(Boolean))],'')}</datalist><button class="btn primary wide">儲存並重算</button></form>`);break
 }
 }
}
async function submit(form,submitter){
 const data=new FormData(form),v=Object.fromEntries(data),code=form.dataset.code
 if(HOSTED&&await hostedSubmit(form.getAttribute('id'),v))return
 // form.id would return the hidden field named "id" where a form has one.
 switch(form.getAttribute('id')){
 case 'matchDiners':{
  const assignments=[...form.querySelectorAll('select')].filter(el=>el.value).map(el=>({name:el.dataset.name,amount:+el.dataset.amount,member:el.value}))
  if(assignments.length&&!confirmDinerLabels(order(form.dataset.order),assignments.map(a=>a.name)))return
  if(assignments.length)await update({type:'linkDiners',orderId:form.dataset.order,assignments,remember:!!v.remember})
  close();notice(assignments.length?'已連結 '+assignments.length+' 筆餐費。':'已保留訂單，尚未連結會員。');break
 }
 case 'lineUrl':lineDetails(v.base);break
 case 'eventform':{
  const id=await update({type:db.caps.publish?'save':'propose',event:{...v,cap:+v.cap,fee:Math.round(v.fee*100),art:+v.art,closed:!!v.closed}})
  if(!db.caps.publish){myRequests();notice('開團需求已送出，等待承接。');break}
  filter='全部';focus=v.date;month=focus.slice(0,7);render();detail(id);notice(v.code?'活動已更新。':'活動已建立。');break
 }
 case 'addperson':await update({type:'add',code,name:v.name});detail(code);$('#addperson input')?.focus();break
 case 'guest':{
   const type=submitter?.name==='wait'?'waitlist':form.dataset.mode
   const draft=attendanceDraft(v)
   let baseline
   if(type==='attend'){
     try{baseline=JSON.parse(form.dataset.attendanceBaseline||'null')}catch{}
     if(!baseline?.id)throw Error('請重新開啟活動確認最新報名資料。')
   }
   try{
     await update({type,code,arrival:draft.arrival,departure:draft.departure,memo:draft.memo,extra:draft.count===null?undefined:draft.count-1,...(baseline?{attendanceBaseline:baseline}:{})})
   }catch(e){
     // Only known rejected mutations may trigger a read. Never retry an uncertain write.
     const message=String(e.message||''),capacity=/^(這場活動(已額滿|已截止|已結束)，目前無法報名。|只剩 \d+ 個名額，請減少同行人數。|名額不足，請減少同行人數。|活動已截止或結束。)$/.test(message)
     const changed=message===attendanceConflict
     const paymentLocked=type==='attend'&&message==='已收款或待核銷，無法調整同行人數。'&&(e.status===400||!HOSTED&&e.status===undefined)
     if((e.status===undefined||e.status===400)&&(changed||capacity||paymentLocked)){
       const current=db
       try{
         if(raw)restore()
         else{const latest=await request({type:'load'});if(db!==current)return;db=live=latest;if(HOSTED)setNetworkStale(false)}
       }catch(readError){if(db!==current)return;throw Error('未能讀取最新報名狀態。原草稿仍保留，請確認網路後重新開啟活動，再核對是否送出。')}
       render()
       detail(code,{draft,prefill:capacity&&type==='join',message:changed?'其他裝置的報名資料已更新。以下已載入最新資料，請重新核對。':paymentLocked?'付款核銷狀態已更新。已載入最新報名人數與費用，請重新核對。':'活動名額或報名狀態已更新，請確認最新狀態。'})
       break
     }
     throw e
   }
   detail(code);notice(type==='waitlist'?'已加入候補。':type==='join'?'已完成報名。':'已更新報名資料。');break
 }
 case 'claimForm':await update({type:'claim',ref:v.ref,amount:+v.amount,method:v.method,memo:v.memo});goto(5);notice('已送出，等候核銷。');break
 case 'wishForm':await update({type:'saveWish',id:v.id,cat:+v.cat,title:v.title,note:v.note,amount:Math.round(+v.amount*100)});close();notice(v.id?'許願籤已更新。':'已掛上許願樹。');break
 case 'grantForm':await update({type:'grantWish',id:v.id,date:v.date,label:v.label,amount:Math.round(+v.amount*100)});close();notice('願望實現！已記入支出。');break
 case 'claimManyForm':{
  const n=await update({type:'claimMany',items:checkedPicks(form).map(el=>({ref:el.value,amount:+el.dataset.amount})),method:v.method,memo:v.memo})
  goto(5);notice('已送出 '+n+' 筆，等候核銷。');break
 }
 case 'approveManyForm':{const n=await update({type:'approveClaims',ids:checkedPicks(form).map(el=>el.value)});close();notice('已核銷 '+n+' 筆，收款紀錄已更新。');break}
 case 'decisionForm':await update({type:'review',...v});close();notice(v.decision==='rejected'?'已退回。':v.kind==='claim'?'已核銷，收款紀錄已更新。':'已核准，活動已開放報名。');break
 case 'partyForm':await update({type:'party',code,person:form.dataset.person,extra:Number(v.count)-1});detail(code);break
 case 'expenseForm':await update({type:'expense',id:v.id,date:v.date,cat:C.categories.indexOf(v.category),label:v.label,amount:Math.round(+v.amount*100)});goto(2,v.date);notice('已更新支出與本月結餘。');break
 case 'ratioForm':await update({type:'ratios',month:focus.slice(0,7),ratios:data.getAll('pct').map(Number)});close();notice('已更新本月預算。');break
 case 'linkForm':{
   const {kind,id,k}=form.dataset
   if(kind==='foodLink'){const o=order(id),name=C.shares(o)[+k].name;if(v.member&&!confirmDinerLabels(o,[name]))return;await update({type:'linkFood',orderId:id,name,member:v.member,remember:!!v.remember});close();notice(v.member?'帳單已連結會員。':'已解除連結。')}
   else{await update({type:kind==='memberAdd'?'add':'linkSeat',code:id,person:k,member:v.member});detail(id)}
   break
 }
 case 'profileForm':await update({type:'profile',name:v.name});close();if(initialEvent&&event(initialEvent))detail(initialEvent);break
 case 'chatbox':await say(v.message);break
 case 'paste':await ingest(null,v.text);break
 case 'rename':await update({type:'rename',orderId:form.dataset.order,i:+form.dataset.index,name:v.name});close();break
 case 'manual':{
  const items=data.getAll('diner').map((name,i)=>({name,label:data.getAll('label')[i],qty:1,amount:Math.round(100*data.getAll('amount')[i])}))
  const payload={type:'manual',order:{shop:v.shop,date:v.date,clock:v.clock,items,fees:[{label:'共同費用',amount:Math.round(100*v.fees)},{label:'折抵',amount:-Math.round(100*v.discount)}].filter(f=>f.amount)}}
  if(!confirmDinerLabels(payload.order))return
  let id
  try{id=await update(payload)}
  catch(e){
    if(e.message!==C.manualOrderConflict)throw e
    const amount=items.reduce((n,x)=>n+x.amount,0)+payload.order.fees.reduce((n,x)=>n+x.amount,0)
    if(!confirm(e.message+'\n'+v.date+' '+v.clock+' · '+v.shop+' · '+cash(amount)+'\n點餐人：'+[...new Set(items.map(x=>x.name))].join('、')+'\n確認是不同的訂單才繼續；取消則不會新增。'))return
    id=await update({...payload,separateManual:true})
  }
  goto(3,v.date);matchDiners(order(id));break
 }
 case 'login':adminKey=v.key;sessionStorage.setItem('tableday-admin',v.key);await start();break
 }
}
async function guard(fn){
 if(waiting)return
 waiting=true;syncNetworkStatus()
 try{await fn()}catch(e){problem(e)}finally{waiting=false;syncNetworkStatus()}
}
document.addEventListener('click',ev=>{
 const el=ev.target.closest('[data-act]')
 if(el){ev.preventDefault();guard(()=>action(el.dataset.act,el))}
 else if(ev.target.classList.contains('shade')&&!waiting)close()
})
document.addEventListener('submit',ev=>{ev.preventDefault();guard(()=>submit(ev.target,ev.submitter))})
document.addEventListener('input',ev=>{if(ev.target.id==='query'){q=ev.target.value;$('#events').innerHTML=homeList()}})
document.addEventListener('change',ev=>{const f=ev.target.form;if(f?.id==='eventform')$('#spanNote').textContent=spanNote({date:f.elements.date.value,start:f.elements.start.value,end:f.elements.end.value})})
document.addEventListener('change',ev=>{if(ev.target.matches('[data-pick]'))syncPicks(ev.target.form)})
document.addEventListener('change',ev=>guard(async()=>{
 const el=ev.target,v=el.value
 if(el.id==='reportCompare'){reportCompareMonth=v;render();$('#reportCompare')?.focus();return}
 if(el.id==='focus'||el.id==='recent'){if(C.validDate(v))goto(page,v)}
 if(el.id==='trial'||el.id==='persona'){switchPerson(v,el.id==='persona');return}
 if(el.dataset.role){
   const m=db.members.find(m=>m.id===el.dataset.role)
   if(!confirm('將 '+m.name+' 的等級改為「'+C.roles[v]+'」？')){render();return}
   try{await update({type:'role',id:m.id,role:v});notice('已更新會員等級。')}finally{render()}
   return
 }
 if(el.dataset.pay){
   const [code,person]=el.dataset.pay.split(':')
   try{await update({type:'pay',code,person,state:v==='已收費'?'paid':v==='免收費'?'free':'due'})}
   finally{if(modal==='detail:'+code)detail(code);else render()}
 }
 if(el.dataset.method)await update({type:'method',orderId:el.dataset.method,method:v==='按餐費比例'?'ratio':'equal'})
 if(['pdffile','chatfile'].includes(el.id)&&el.files[0]){const f=el.files[0];el.value='';await ingest(f)}
 if(el.id==='restore'&&el.files[0]&&raw){
   const saved=JSON.parse(await el.files[0].text())
   if(!Array.isArray(saved.events)||!Array.isArray(saved.orders)||!Number.isInteger(saved.next)||!saved.events.every(e=>/^\d+$/.test(e.code)&&Array.isArray(e.people)&&e.people.every(p=>/^[a-f0-9]{32}$/.test(p.id))&&C.validDate(e.date)&&[e.start,e.end].every(x=>/^\d\d:\d\d$/.test(x))&&Number.isInteger(e.cap))||!saved.orders.every(o=>/^[a-f0-9]{32}$/.test(o.id)&&C.validDate(o.date)&&Array.isArray(o.items)&&Array.isArray(o.paid)&&/^[\d:]*$/.test(o.clock)))throw Error('備份格式不符。')
   if(confirm('確定用備份取代目前空間的活動和帳目嗎？')){storage.put(mode,saved);restore();goto(0)}
 }
}))
document.addEventListener('dragover',ev=>{if(modal==='import'||modal==='chat')ev.preventDefault()})
document.addEventListener('drop',ev=>{if(modal==='import'||modal==='chat'){ev.preventDefault();if(ev.dataTransfer.files[0])guard(()=>ingest(ev.dataTransfer.files[0]))}})
document.addEventListener('keydown',ev=>{
 if(ev.key==='Escape'&&modal&&!waiting&&modal!=='login')close()
 if(modal&&ev.key==='Tab'){
 const a=[...layer.querySelectorAll('button:not(:disabled),input:not([type=hidden]),select,textarea,summary,a[href]')].filter(x=>x.offsetWidth)
 if(!a.length)return
 if(ev.shiftKey&&document.activeElement===a[0]){ev.preventDefault();a.at(-1).focus()}
 else if(!ev.shiftKey&&document.activeElement===a.at(-1)){ev.preventDefault();a[0].focus()}
 }
})
let previewToken=null,loginConfig=null
const memberURL=()=>invite?'/#invite='+encodeURIComponent(invite)+(initialEvent?'&event='+encodeURIComponent(initialEvent):''):'/?member=1'
function loginPanel(title,body){
 root.innerHTML='<main class="wrap onboarding"><section class="panel">'+logo+'<h2>'+title+'</h2>'+body+'</section></main>'
}
async function initLine(){
 if(OFFLINE)return true
 const key='tableday-line-next'
 const callback=query.has('error')||query.has('code')&&query.has('state')
 if(callback){
   lineRequested=true
   let saved
   try{saved=JSON.parse(sessionStorage.getItem(key));sessionStorage.removeItem(key)}catch{}
   if(!saved||!(saved.expires>Date.now()))throw Error('登入連結已逾時，請從原邀請連結重新登入。')
   invite=saved.invite;initialEvent=saved.event||''
   if(query.has('error'))throw Error('已取消 LINE 授權，尚未登入。')
 }
 const member=query.get('member')==='1'
 if(member)lineRequested=true
 if(!invite&&!lineRequested)return true
 loginConfig=await fetch('/api/line/config').then(res=>res.json())
 if(loginConfig.incomplete)throw Error('LINE 登入設定不完整，請聯絡屋主。')
 if(!loginConfig.liffId){
   if(lineRequested)throw Error('尚未開通 LINE 登入。')
   return true
 }
 mode='live'
 lineRequested=true
 root.innerHTML=empty('正在連結 LINE 會員資料…','line')
 if(!window.liff)await new Promise((resolve,reject)=>{
   const script=document.createElement('script')
   script.src='https://static.line-scdn.net/liff/edge/2/sdk.js'
   script.onload=resolve;script.onerror=()=>reject(Error('無法載入 LINE 登入服務。'))
   document.head.appendChild(script)
 })
 lineSdk=window.liff
 await lineSdk.init({liffId:loginConfig.liffId})
 if(!lineSdk.isLoggedIn()){
   if(callback||lineSdk.isInClient())throw Error('LINE 未完成登入，請重新授權。')
   sessionStorage.setItem(key,JSON.stringify({invite,event:initialEvent,expires:Date.now()+600000}))
   lineSdk.login({redirectUri:location.origin+'/'})
   return false
 }
 if(!lineSdk.getIDToken())throw Error('LINE 未提供身分授權，請確認 openid 與 profile。')
 history.replaceState(null,'',memberURL())
 sessionStorage.removeItem(key)
 return true
}
async function start(){
 storage.put('user',token)
 if(!OFFLINE){
  try{
   if(!await initLine())return
   previewToken=lineSdk?.getIDToken()
   live=await request({type:'load'})
   if(live.pendingLink){
     const p=live.pendingLink
     loginPanel('確認綁定 LINE','<p>這台裝置的會員 <b>'+h(p.name)+'（'+C.ref(p.id)+'）</b> 將綁定至 LINE 帳號 <b>'+h(p.lineName)+'</b>。</p><p>綁定後保留報名、帳單及會員權限，並使用 LINE 顯示名稱。若是共用裝置，請先確認兩個帳號都屬於你。</p>'+btn('bindLine','確認綁定','line','primary wide')+btn('lineLogout','取消並登出','','outline wide'))
     return
   }
   previewToken=null
   if(live.lineTest)mode='live'
  }
  catch(e){
   if(invite||lineRequested){
     history.replaceState(null,'',memberURL())
     loginPanel('尚未登入','<p>'+h(e.message||'請重新登入。')+'</p>'+btn('lineRetry','重新登入','refresh','primary wide')+btn('lineLogout','返回首頁','','outline wide'))
     return
   }
   if(!adminKey)loginConfig=await fetch('/api/line/config').then(res=>res.json()).catch(()=>null)
   if(loginConfig?.liffId&&!adminKey){
     loginPanel('信義桌遊小屋','<p>使用 LINE 登入，查看你的報名與帳單。首次加入請使用屋主提供的邀請連結。</p><p class="hint">授權後會使用 LINE 帳號識別碼和顯示名稱，與官方帳號共用會員資料。</p>'+btn('lineRetry','使用 LINE 登入','line','primary wide')+btn('adminLogin','主辦人登入','','outline wide'))
     return
   }
   adminLogin()
   if(adminKey)problem(e);return
  }
 }
 finishLogin()
}
function adminLogin(){
   show('主辦人登入',`<form id="login">${field('輸入伺服器設定的管理金鑰',input('key','','password','required autofocus'))}<button class="btn primary wide">登入</button></form>`,'login')
}
function finishLogin(){
 close();restore();render()
 if(db.me&&initialEvent&&event(initialEvent))detail(initialEvent)
}
window.addEventListener('storage',ev=>{if(raw&&!modal&&ev.key==='tableday3:'+mode){restore();render()}})
setInterval(async()=>{
 if(raw||!db||waiting||modal||showSearch||refreshInFlight||document.visibilityState!=='visible')return
 const current=db;refreshInFlight=true
 try{
   const next=await request({type:'load',stamp:current.stamp})
   if(db!==current)return
   setNetworkStale(false)
   if(!next.unchanged&&!waiting&&!modal&&JSON.stringify(next)!==JSON.stringify(db)){db=live=next;render()}
 }catch{if(db===current)setNetworkStale(true)}
 finally{refreshInFlight=false}
},15000)
;(HOSTED?hostedStart():start()).catch(problem)
