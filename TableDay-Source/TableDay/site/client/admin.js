// Back office. Ledger changes go through the same /api/club rules as the member site.
const C=tableDay(),{cash,dateText,status}=C
const $=s=>document.querySelector(s),root=$('#root'),layer=$('#layer'),toast=$('#toast')
const h=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))
const btn=(act,label,style='outline small',extra='')=>`<button type="button" class="btn ${style}" data-act="${act}" ${extra}>${label}</button>`
const empty=t=>`<p class="void">${t}</p>`
const sections=[['home','總覽','grid'],['members','會員','users'],['events','活動','calendar'],['money','帳款','wallet'],['audit','操作紀錄','list'],['system','系統','filter']]
let db,sys,tab='home',find={members:'',events:'',audit:''},eventFilter='upcoming',log=null,saved=null,guides=null,busy=false,timer,opener
const sum=(rows,key='amount')=>rows.reduce((n,r)=>n+r[key],0)
const claims=()=>db.claims.filter(c=>c.state==='pending')
const proposals=()=>db.proposals.filter(p=>p.state==='pending')
const kinds={line:'LINE',web:'網站'}
const account=id=>sys.accounts.find(a=>a.id===id)||{}
const devices=id=>sys.sessions.find(a=>a.id===id)||{n:0,seen:0}
function notice(text){toast.textContent=text;toast.classList.add('show');clearTimeout(timer);timer=setTimeout(()=>toast.classList.remove('show'),3500)}
function problem(e){
  if(e.status===401)return location.assign('/')
  const el=$('#layer #issue');if(el){el.textContent=e.message;el.hidden=false}else notice(e.message)
}
function show(title,body){
  if(!layer.innerHTML)opener=document.activeElement?.dataset?.act
  layer.innerHTML=`<div class="shade"><section role="dialog" aria-modal="true" aria-labelledby="modal-title" class="modal"><div class="modalhead"><h2 id="modal-title">${title}</h2><button type="button" class="ib" data-act="close" aria-label="關閉">${ic('close')}</button></div><div class="modalbody"><div class="issue" id="issue" role="alert" hidden></div>${body}</div></section></div>`
  nameCells(layer);document.body.classList.add('locked')
  ;(layer.querySelector('[autofocus]')||layer.querySelector('button')).focus()
}
// On phones each row becomes a small card, so every cell needs its column name.
function nameCells(box){
  for(const t of box.querySelectorAll('table')){
    const names=[...t.querySelectorAll('th')].map(x=>x.textContent)
    for(const row of t.tBodies[0].rows)[...row.cells].forEach((c,i)=>c.dataset.label=names[i]||'')
  }
}
function close(){layer.innerHTML='';document.body.classList.remove('locked');if(opener)$(`[data-act="${opener}"]`)?.focus();opener=''}

const tile=(label,value,note,act)=>`<button type="button" class="tile" data-act="${act}"><span>${label}</span><strong>${value}</strong><small>${note}</small></button>`
const auditRows=rows=>rows.map(r=>`<tr><td class="when">${stampTime(r.at)}</td><td>${h(r.name)}</td><td class="act"><b>${h(r.action)}</b></td><td class="grow">${h(r.target)}</td></tr>`).join('')
const table=(heads,rows,none)=>rows?`<div class="tablewrap"><table><thead><tr>${heads.map(t=>`<th scope="col">${t}</th>`).join('')}</tr></thead><tbody>${rows}</tbody></table></div>`:empty(none)
const heading=(title,cta='')=>`<div class="officehead"><h1>${title}</h1><div class="inline">${cta}</div></div>`
const search=(key,label)=>`<input type="search" class="find" data-find="${key}" value="${h(find[key])}" placeholder="${label}" aria-label="${label}">`

const pages={
  home(){
    const month=C.day().slice(0,7),r=db.reports[month],due=db.dues,next=C.sorted(db.events).filter(e=>!e.cancelled&&status(e)!=='已結束').slice(0,5)
    return heading('總覽',`<span class="quiet">${dateText(C.day())}</span>`)+`<div class="tiles">
    ${tile('待確認收款',claims().length+' 筆',claims().length?'合計 '+cash(sum(claims())):'目前沒有待處理','tab:money')}
    ${tile('開團需求',proposals().length+' 件',proposals().length?'等待承接或退回':'目前沒有待處理','requests')}
    ${tile('未繳款項',cash(sum(due,'total')),due.length+' 位會員','tab:money')}
    ${tile('本月結餘',cash(r.net),'實收 '+cash(r.paid)+' · 支出 '+cash(r.spent),'ledger')}</div>
    <div class="officegrid"><section class="panel"><div class="split"><h2>接下來的活動</h2>${btn('tab:events','全部活動','link')}</div>${table(['日期','活動','人數'],next.map(e=>`<tr><td class="when">${dateText(e.date)} ${e.start}</td><td class="grow"><b>${h(e.title)}</b></td><td>${C.seats(e)} / ${e.cap}</td></tr>`).join(''),'目前沒有排定的活動。')}</section>
    <section class="panel"><div class="split"><h2>最近操作</h2>${btn('tab:audit','全部紀錄','link')}</div>${table(['時間','操作者','動作','內容'],auditRows(sys.audit),'尚無操作紀錄。')}</section></div>`
  },
  members(){
    const q=find.members.toLowerCase(),rows=db.members.filter(m=>(m.name+' '+(account(m.id).username||'')+' '+C.ref(m.id)).toLowerCase().includes(q))
    return heading('會員',btn('invite','邀請連結','outline')+btn('addMember','新增會員','primary'))+`<div class="toolbar">${search('members','搜尋名稱、帳號或會員編號')}<span class="quiet">${rows.length} / ${db.members.length} 位</span></div><section class="panel flush">
    ${table(['會員','帳號','等級','待付款','上次登入','狀態',''],rows.map(m=>{
      const a=account(m.id),due=db.dues.find(d=>d.id===m.id),off=a.status==='suspended'
      return `<tr class="${off?'off':''}"><td><b>${h(m.name)}</b><small>${kinds[m.kind]||'網站'} · ${C.ref(m.id)}</small></td><td>${a.username?h(a.username):'<span class="quiet">未設定</span>'}</td>
      <td><select data-role="${m.id}" aria-label="${h(m.name)} 的等級">${['member','super'].map(r=>`<option value="${r}" ${m.role===r?'selected':''}>${C.roles[r]}</option>`).join('')}</select></td>
      <td class="num">${due?cash(due.total):'—'}</td><td class="when">${stampTime(a.lastLogin)||'—'}</td><td><span class="tag ${off?'full':a.password||m.kind==='line'?'open':''}">${off?'已停用':a.password||m.kind==='line'?'使用中':'待啟用'}</span></td><td>${btn('member:'+m.id,'管理')}</td></tr>`}).join(''),db.members.length?'找不到符合的會員。':'還沒有會員。分享邀請連結，或先新增會員再傳送啟用連結。')}</section>`
  },
  events(){
    const q=find.events.toLowerCase(),match={upcoming:e=>!e.cancelled&&status(e)!=='已結束',past:e=>!e.cancelled&&status(e)==='已結束',cancelled:e=>e.cancelled}[eventFilter]
    let rows=C.sorted(db.events).filter(match).filter(e=>(e.title+' '+e.code+' '+e.date).toLowerCase().includes(q))
    if(eventFilter!=='upcoming')rows=rows.reverse()
    // Stored-away events only keep their month summary.
    const stored=eventFilter==='past'?Object.values(db.reports).flatMap(r=>r.income).filter(x=>!db.events.some(e=>e.code===x.code)&&(x.title+' '+x.code+' '+x.date).toLowerCase().includes(q)).sort((a,b)=>b.date.localeCompare(a.date)):[]
    const author=e=>e.author==='owner'?'屋主':db.members.find(m=>m.id===e.author)?.name||'—'
    return heading('活動','<a class="btn primary" href="/">到網站新增活動</a>')+`<div class="toolbar"><div class="reviewtabs">${[['upcoming','未結束'],['past','已結束'],['cancelled','已取消']].map(([id,t])=>btn('eventFilter:'+id,t,eventFilter===id?'active':'')).join('')}</div>${search('events','搜尋名稱、編號或日期')}</div><section class="panel flush">
    ${table(['活動','時間','主辦','人數','實收 / 應收','狀態',''],rows.slice(0,200).map(e=>{
      const pay=e.people.filter(p=>!p.free),due=e.fee*pay.reduce((n,p)=>n+C.party(p),0),paid=e.fee*pay.reduce((n,p)=>n+(p.paid?C.party(p):0),0)
      return `<tr><td><b>${h(e.title)}</b><small>#${e.code}</small></td><td class="when">${dateText(e.date)}<small>${C.span(e,' – ')}</small></td><td>${h(author(e))}</td><td>${C.seats(e)} / ${e.cap}${e.waitCount?'<small>候補 '+e.waitCount+' 組</small>':''}</td><td class="num">${cash(paid)}<small>/ ${cash(due)}</small></td><td><span class="tag ${status(e)==='報名中'?'open':status(e)==='已額滿'?'full':''}">${status(e)}</span></td>
      <td>${e.cancelled?'':`<a class="btn outline small" href="/#event=${e.code}">開啟</a>`}</td></tr>`}).join('')+stored.slice(0,200).map(x=>`<tr><td><b>${h(x.title)}</b><small>#${x.code}</small></td><td class="when">${dateText(x.date)}<small>${x.date.slice(0,4)} 年</small></td><td>—</td><td>${x.count}</td><td class="num">${cash(x.amount)}<small>/ ${cash(x.due)}</small></td><td><span class="tag">已封存</span></td><td></td></tr>`).join(''),'沒有符合的活動。')}</section>${rows.length>200?'<p class="hint">僅顯示前 200 場，請用搜尋縮小範圍。</p>':''}`
  },
  money(){
    const open=claims(),loose=db.unlinkedDues
    return heading('帳款','<a class="btn outline" href="/#page=2">預算與支出</a>')+`<section class="panel"><div class="split"><h2>待確認收款</h2>${open.length?`<b class="sumline">已選 <span data-count>0</span> 筆 · <span data-sum>${cash(0)}</span></b>`:''}</div>
    ${open.length?`<form id="approve">${table(['<span class="sr">選取</span>','會員','項目','付款方式','金額',''],open.map(c=>`<tr><td><input type="checkbox" name="pick" value="${c.id}" data-amount="${c.amount}" aria-label="選取 ${h(c.name)} ${h(c.title)}"></td><td><b>${h(c.name)}</b><small>${h(c.sent)}</small></td><td class="grow">${h(c.title)}<small>${c.date} · ${h(c.kind)}${c.count>1?' · '+c.count+' 人':''}</small></td><td>${h(c.method)}${c.memo?'<small>'+h(c.memo)+'</small>':''}</td><td class="num">${cash(c.amount)}</td><td>${btn('reject:'+c.id,'退回')}</td></tr>`).join(''))}
    <div class="formfoot"><p class="hint">請先核對實際收到的款項再確認。</p><button class="btn primary" disabled>確認已收款</button></div></form>`:empty('目前沒有待確認的款項。')}</section>
    <section class="panel"><div class="split"><h2>未繳款項</h2>${db.dues.length>1?btn('remind:all','提醒全部 '+db.dues.length+' 人'):''}</div>
    ${table(['會員','筆數','待付合計','上次提醒',''],db.dues.map(d=>`<tr><td class="grow"><b>${h(d.name)}</b><small>${C.ref(d.id)}</small></td><td>${d.rows.length}</td><td class="num">${cash(d.total)}</td><td class="when">${h(d.reminded)||'—'}</td><td>${btn('bills:'+d.id,'明細')} ${btn('remind:'+d.id,'提醒')}</td></tr>`).join(''),'會員都已繳清或送出核銷。')}
    ${loose.length?`<details><summary>另有 ${loose.length} 筆未連結會員，合計 ${cash(sum(loose))}</summary>${table(['姓名','項目','金額'],loose.map(r=>`<tr><td>${h(r.name)}</td><td class="grow">${h(r.title)}<small>${r.date} · ${r.kind}</small></td><td class="num">${cash(r.amount)}</td></tr>`).join(''))}</details>`:''}</section>`
  },
  audit(){
    return heading('操作紀錄')+`<div class="toolbar">${search('audit','搜尋操作者、動作或內容')}<span class="quiet">保留 400 天</span></div><section class="panel flush">${log?table(['時間','操作者','動作','內容'],auditRows(log.rows),find.audit?'找不到符合的紀錄。':'尚無操作紀錄。')+(log.more?`<p class="center">${btn('moreAudit','載入更早的紀錄')}</p>`:''):empty('讀取中…')}</section>`
  },
  system(){
    const s=sys.system,state=(on,yes,no)=>`<span class="tag ${on?'open':''}">${on?yes:no}</span>`
    return heading('系統')+`<div class="officeflow"><section class="panel"><h2>資料庫</h2><dl><div><dt>已用空間</dt><dd>${s.size?(s.size/1048576).toFixed(2)+' / 500 MB':'無法取得'}</dd></div><div><dt>會員 / 活動 / 外送單</dt><dd>${db.members.length} / ${s.events} / ${s.orders}</dd></div><div><dt>累計變更</dt><dd>${s.revision} 次</dd></div><div><dt>建立時間</dt><dd>${stampTime(s.created)}</dd></div></dl></section>
    <section class="panel"><h2>備份與還原</h2><p>備份包含會員、活動、帳款與外送資料，不含密碼。網站每月自動備份一次，保留約 13 個月。下載的檔案請妥善保存。</p>${savedBackups()}<div class="inline">${btn('backup','下載目前資料','primary')}<label class="btn outline">從檔案還原<input class="sr" type="file" id="restore" accept=".json,application/json"></label></div><p class="hint">可匯入本站備份，或舊版伺服器的 club.json。會員需使用啟用連結設定帳號。</p></section>
    <section class="panel"><h2>帳目封存</h2><p>三個月前且已結清的活動與外送單會自動封存，讓網站維持速度。未繳款項不會封存，月報不受影響。目前已封存 ${s.archived} 筆。</p>${db.closedMonths.length?`<div class="inline"><select id="closedMonth" aria-label="已封存的月份">${db.closedMonths.map(m=>`<option>${m}</option>`).join('')}</select>${btn('reopen','重新開啟 7 天','outline')}</div><p class="hint">需要更正舊帳時，可暫時重新開啟該月份。</p>`:''}</section>
    <section class="panel"><h2>LINE</h2><dl><div><dt>會員登入</dt><dd>${state(s.lineLogin,'已設定','未設定')}</dd></div><div><dt>私訊助手</dt><dd>${state(s.lineChat,'已設定','未設定')}</dd></div><div><dt>屋主私訊審核</dt><dd>${state(s.lineOwner,'已指定','未指定')}</dd></div></dl><p class="hint">Callback URL</p><code>${h(s.callback)}</code><p class="hint">Webhook URL</p><code>${h(s.webhook)}</code></section>
    <section class="panel"><h2>邀請連結</h2><p>持有連結的人都能註冊。若連結外流，請更換，已加入的會員不受影響。</p><div class="inline">${btn('invite','查看連結','outline')}${btn('rotate','更換連結','outline')}</div></section>
    <section class="panel"><h2>收款指示</h2><p>入場費與外送代收分開設定。預設停用，不會出現在備份或一般會員資料。修改目的地或啟用時須重新輸入屋主密碼。</p>${payGuidePanel()}</section></div>`
  }
}
function payGuidePanel(){
  if(!guides)return '<p class="hint">正在讀取收款指示…</p>'
  return guides.map(g=>`<div class="payguide"><div class="split"><b>${h(g.label)}</b><span class="tag ${g.enabled?'open':''}">${g.enabled?'已啟用':'停用'}</span></div>
    <p class="hint">${g.method?h(g.method):'尚未選擇付款方式'} · 版本 ${g.version}${!g.confirmed&&g.instructions?' · 需重新確認目的地':''}</p>
    ${g.instructions?`<pre class="paytext">${h(g.instructions)}</pre>`:'<p class="hint">尚未填寫指示。</p>'}
    <div class="inline">${btn('editPay:'+g.purpose,'設定','outline small')}${g.enabled?btn('disablePay:'+g.purpose,'停用','outline small'):btn('enablePay:'+g.purpose,'啟用','primary small')}</div></div>`).join('')
}
function savedBackups(){
  if(!saved)return '<p class="hint">正在讀取自動備份…</p>'
  if(!saved.on)return '<p class="hint">尚未設定自動備份的儲存空間。</p>'
  return saved.list.length?table(['月份','備份時間','內容',''],saved.list.map(b=>`<tr><td><b>${h(b.month)}</b></td><td class="when">${stampTime(b.at)}</td><td>${b.members} 位會員 · ${b.events} 場活動</td><td>${btn('savedBackup:'+b.month,'下載')}</td></tr>`).join('')):'<p class="hint">尚無自動備份。第一份會在網站有資料後的隔天凌晨建立。</p>'
}
function render(){
  const n={members:0,money:claims().length}
  root.innerHTML=`<div class="officeshell"><aside class="officenav"><a class="brand" href="/" aria-label="回到網站">${logo}<span><b>揪一桌</b><small>後台</small></span></a><nav aria-label="後台選單">${sections.map(([id,label,icon])=>`<button type="button" data-act="tab:${id}" class="${tab===id?'on':''}" ${tab===id?'aria-current="page"':''}>${ic(icon)}${label}${n[id]?`<sup>${n[id]}</sup>`:''}</button>`).join('')}</nav><a class="backlink" href="/">${ic('left',16)}回到網站</a></aside><main>${pages[tab]()}</main></div>`
  nameCells(root)
}
async function load(){[db,sys]=await Promise.all([post('club',{type:'load'}),post('admin',{type:'load'})])}
async function refresh(){await load();render()}
async function openTab(id){
  tab=sections.some(([s])=>s===id)?id:'home'
  history.replaceState(null,'','/admin'+(tab==='home'?'':'#'+tab))
  if(tab==='audit')log=null
  render();scrollTo(0,0)
  if(tab==='audit')await loadAudit()
  if(tab==='system'){[saved,guides]=await Promise.all([post('admin',{type:'savedBackups'}),post('admin',{type:'payGuides'}).then(r=>r.guides)]);if(tab==='system')render()}
}
async function loadAudit(more=false){
  const q=find.audit,next=await post('admin',{type:'audit',q,...(more?{before:log.rows.at(-1).id}:{})})
  if(q!==find.audit||tab!=='audit')return
  log=more?{rows:[...log.rows,...next.rows],more:next.more}:next
  renderKeep()
}
// Redraw without losing the caret in a search box.
function renderKeep(){
  const el=document.activeElement,key=el?.dataset?.find,at=el?.selectionStart
  render()
  if(key){const next=$(`[data-find="${key}"]`);next.focus();next.setSelectionRange(at,at)}
}
function linkBox(title,intro,url){show(title,`<p>${intro}</p><textarea id="copyme" rows="3" readonly>${h(url)}</textarea>${btn('copy','複製連結','primary wide')}`)}
const activation=(name,url)=>linkBox('登入連結',`請把這個連結私下傳給 ${h(name)}。24 小時內有效，只能使用一次。`,url)
function memberBox(id){
  const m=db.members.find(x=>x.id===id),a=account(id),d=devices(id),due=db.dues.find(x=>x.id===id),off=a.status==='suspended'
  if(!m)throw Error('找不到會員，請重新整理。')
  show(h(m.name),`<dl><div><dt>會員編號</dt><dd>${C.ref(id)}</dd></div><div><dt>帳號</dt><dd>${h(a.username)||'未設定'}</dd></div><div><dt>LINE</dt><dd>${m.kind==='line'?'已連結':'未連結'}</dd></div><div><dt>登入中的裝置</dt><dd>${d.n} 台</dd></div><div><dt>待付款</dt><dd>${due?cash(due.total)+'（'+due.rows.length+' 筆）':'無'}</dd></div></dl>
  ${off?'':btn('resetLink:'+id,a.username?'產生重設密碼連結':'產生啟用連結','primary wide')}${m.kind==='line'?'':btn('rename:'+id,'修改名稱','outline wide')}${d.n?btn('signOut:'+id,'登出所有裝置','outline wide'):''}${btn((off?'restoreMember:':'suspend:')+id,off?'恢復使用':'停用會員',off?'outline wide':'link danger wide')}`)
}
const nameForm=(id,title,value,hint,label)=>show(title,`<form id="${id}"><label class="field"><span>顯示名稱</span><input name="name" value="${h(value)}" required maxlength="40" autofocus autocomplete="off"></label><p class="hint">${hint}</p><button class="btn primary wide">${label}</button></form>`)
function save(name,data){
  const a=document.createElement('a'),url=URL.createObjectURL(new Blob([JSON.stringify(data)],{type:'application/json'}))
  a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),2000)
}
let editing='',pendingBackup=null
const person=id=>db.members.find(m=>m.id===id)?.name||''
const actions={
  close,
  tab:id=>openTab(id),
  requests:()=>location.assign('/#page=4'),ledger:()=>location.assign('/#page=2'),
  eventFilter(id){eventFilter=id;render()},
  member:memberBox,
  moreAudit:()=>loadAudit(true),
  async copy(){try{await navigator.clipboard.writeText($('#copyme').value);notice('已複製。')}catch{$('#copyme').select();notice('請手動複製選取的文字。')}},
  invite(){linkBox('邀請連結','持有連結的人都能註冊，請只交給信任的朋友。',location.origin+'/#invite='+db.invite)},
  async rotate(){if(confirm('更換後，原邀請連結會立即失效。確定更換嗎？')){await post('club',{type:'invite'});await refresh();actions.invite()}},
  addMember(){nameForm('addMember','新增會員','','建立後會產生啟用連結，由對方自行設定帳號密碼。你也可以先把帳單連結給這位會員。','新增並產生連結')},
  rename(id){editing=id;nameForm('renameMember','修改名稱',person(id),'已送出的報名會保留當時的名稱。','儲存')},
  async resetLink(id){const {url}=await post('admin',{type:'resetLink',id});await refresh();activation(person(id),url)},
  async signOut(id){if(confirm('登出 '+person(id)+' 的所有裝置？')){await post('admin',{type:'signOut',id});await refresh();close();notice('已登出。')}},
  async suspend(id){if(confirm('停用 '+person(id)+'？對方會立即登出，也無法使用 LINE 私訊。報名與帳單會保留，之後可以恢復。')){await post('admin',{type:'suspend',id,on:true});await refresh();close();notice('已停用。')}},
  async restoreMember(id){await post('admin',{type:'suspend',id,on:false});await refresh();close();notice('已恢復使用。')},
  bills(id){const d=db.dues.find(x=>x.id===id);show(h(d.name)+' 的待付款項',table(['項目','金額'],d.rows.map(r=>`<tr><td class="grow">${h(r.title)}<small>${r.date} · ${r.kind}</small></td><td class="num">${cash(r.amount)}</td></tr>`).join(''))+`<p class="split"><b>合計</b><strong>${cash(d.total)}</strong></p>`)},
  async remind(id){
    const list=db.dues.filter(d=>id==='all'||d.id===id)
    if(list.length&&confirm('提醒 '+(list.length>1?list.length+' 位會員':list[0].name)+'，合計 '+cash(sum(list,'total'))+'？\n會員開啟網站時會看到，不會傳送 LINE 訊息。')){await post('club',{type:'remind',members:list.map(d=>d.id)});await refresh();notice('已提醒。')}
  },
  reject(id){editing=id;const c=db.claims.find(x=>x.id===id);show('退回申請',`<form id="reject"><p>${h(c.name)} · ${h(c.title)} · ${cash(c.amount)}</p><label class="field"><span>退回原因</span><textarea name="reason" rows="3" maxlength="150" required autofocus></textarea></label><button class="btn primary wide">退回</button></form>`)},
  async reopen(){const month=$('#closedMonth').value;if(confirm('重新開啟 '+month+' 的帳目 7 天？')){await post('admin',{type:'reopen',month});await refresh();notice('已重新開啟 '+month+'。')}},
  async savedBackup(month){save('揪一桌自動備份_'+month+'.json',await post('admin',{type:'savedBackup',month}));notice('備份已下載。')},
  async backup(){save('揪一桌備份_'+C.day()+'.json',await post('admin',{type:'backup'}));await load();notice('備份已下載。')},
  editPay(purpose){
    const g=guides.find(x=>x.purpose===purpose)
    editing=purpose
    show('設定'+h(g.label)+'收款指示',`<form id="savePayGuide" class="stack-form">
      <label class="field"><span>付款方式</span><select name="method" required><option value="">請選擇</option>${['現金','轉帳','LINE Pay','其他'].map(m=>`<option ${m===g.method?'selected':''}>${m}</option>`).join('')}</select></label>
      <label class="field"><span>純文字指示</span><textarea name="instructions" rows="5" maxlength="400" required>${h(g.instructions)}</textarea></label>
      <p class="hint">請勿填寫登入密碼、完整卡號或外部連結。目前不支援 QR。</p>
      <label class="field"><span>屋主密碼</span><input type="password" name="password" required maxlength="128" autocomplete="current-password"></label>
      <label class="check"><input type="checkbox" name="confirm" required><span>我已確認這是正確的收款目的地</span></label>
      <input type="hidden" name="enabled" value="${g.enabled?'1':'0'}">
      <button class="btn primary wide">儲存設定</button></form>`)
  },
  async enablePay(purpose){
    const g=guides.find(x=>x.purpose===purpose)
    if(!g.method||!g.instructions)throw Error('請先儲存付款方式與指示。')
    if(!g.confirmed)throw Error('請先重新確認收款目的地。')
    editing=purpose
    show('啟用'+h(g.label)+'收款指示',`<form id="togglePayGuide" class="stack-form"><p>啟用後，會員可在「我的帳單」看到這段指示。請再次確認目的地。</p>
      <pre class="paytext">${h(g.method)}\n${h(g.instructions)}</pre>
      <label class="field"><span>屋主密碼</span><input type="password" name="password" required maxlength="128" autocomplete="current-password" autofocus></label>
      <label class="check"><input type="checkbox" name="confirm" required><span>我確認啟用這組收款指示</span></label>
      <input type="hidden" name="enabled" value="1">
      <button class="btn primary wide">啟用</button></form>`)
  },
  async disablePay(purpose){
    const g=guides.find(x=>x.purpose===purpose)
    if(!confirm('停用「'+g.label+'」的收款指示？會員將改為詢問屋主。'))return
    await post('admin',{type:'savePayGuide',purpose,version:g.version,enabled:false,confirm:true})
    guides=(await post('admin',{type:'payGuides'})).guides
    await load();render();notice('已停用。')
  }
}
const forms={
  async addMember(v){const {url}=await post('admin',{type:'addMember',name:v.name});await refresh();activation(v.name,url)},
  async renameMember(v){await post('admin',{type:'renameMember',id:editing,name:v.name});await refresh();close();notice('已更新名稱。')},
  async reject(v){await post('club',{type:'review',kind:'claim',id:editing,decision:'rejected',reason:v.reason});await refresh();close();notice('已退回。')},
  async approve(v,form){
    const picks=[...form.querySelectorAll('[name=pick]:checked')]
    if(!confirm('確認已收到 '+picks.length+' 筆，合計 '+cash(picks.reduce((n,el)=>n+Number(el.dataset.amount),0))+'？'))return
    await post('club',{type:'approveClaims',ids:picks.map(el=>el.value)});await refresh();notice('已完成核銷。')
  },
  async restoreForm(v){
    if(v.confirm.trim()!=='還原')throw Error('請輸入「還原」兩個字。')
    save('揪一桌還原前備份_'+C.day()+'.json',await post('admin',{type:'backup'}))
    const r=await post('admin',{type:'restore',backup:pendingBackup})
    pendingBackup=null;guides=null;await refresh()
    if(tab==='system'){guides=(await post('admin',{type:'payGuides'})).guides;render()}
    close();notice('已還原 '+r.members+' 位會員、'+r.events+' 場活動、'+r.orders+' 筆外送單。收款指示已停用，請重新確認目的地。')
  },
  async savePayGuide(v){
    const g=guides.find(x=>x.purpose===editing)
    if(!v.confirm)throw Error('請確認這次變更。')
    await post('admin',{type:'savePayGuide',purpose:editing,version:g.version,method:v.method,instructions:v.instructions,enabled:v.enabled==='1',confirm:true,proof:await proofFor(db.account.username,v.password)})
    guides=(await post('admin',{type:'payGuides'})).guides
    await load();close();render();notice('已儲存收款指示。')
  },
  async togglePayGuide(v){
    const g=guides.find(x=>x.purpose===editing)
    if(!v.confirm)throw Error('請確認這次變更。')
    await post('admin',{type:'savePayGuide',purpose:editing,version:g.version,enabled:true,confirm:true,proof:await proofFor(db.account.username,v.password)})
    guides=(await post('admin',{type:'payGuides'})).guides
    await load();close();render();notice('已啟用。')
  }
}
async function guard(fn){if(busy)return;busy=true;document.body.classList.add('busy');try{await fn()}catch(e){problem(e)}finally{busy=false;document.body.classList.remove('busy')}}
document.addEventListener('click',ev=>{
  const el=ev.target.closest('[data-act]')
  if(el){const [key,id]=el.dataset.act.split(':');guard(()=>actions[key](id))}
  else if(ev.target.classList.contains('shade')&&!busy)close()
})
document.addEventListener('submit',ev=>{ev.preventDefault();guard(()=>forms[ev.target.id](Object.fromEntries(new FormData(ev.target)),ev.target))})
let typing
document.addEventListener('input',ev=>{
  const key=ev.target.dataset.find
  if(!key)return
  find[key]=ev.target.value
  if(key!=='audit')return renderKeep()
  clearTimeout(typing);typing=setTimeout(()=>loadAudit().catch(problem),300)
})
document.addEventListener('change',ev=>{
  const el=ev.target
  if(el.name==='pick'){
    const on=[...el.form.querySelectorAll('[name=pick]:checked')]
    $('[data-count]').textContent=on.length;$('[data-sum]').textContent=cash(on.reduce((n,x)=>n+Number(x.dataset.amount),0))
    el.form.querySelector('.formfoot button').disabled=!on.length
  }
  if(el.dataset.role)guard(async()=>{
    if(confirm('將 '+person(el.dataset.role)+' 改為「'+C.roles[el.value]+'」？'))await post('club',{type:'role',id:el.dataset.role,role:el.value}).then(()=>notice('已更新等級。'))
    await refresh()
  })
  if(el.id==='restore'&&el.files[0])guard(async()=>{
    const file=el.files[0];el.value=''
    if(file.size>14e6)throw Error('檔案太大，無法匯入。')
    try{pendingBackup=JSON.parse(await file.text())}catch{throw Error('這不是有效的備份檔。')}
    show('還原備份',`<form id="restoreForm"><p>將以 <b>${h(file.name)}</b> 取代目前全部的會員、活動與帳款。還原前會先自動下載一份目前的備份。還原後收款指示會停用，需重新確認目的地。</p><label class="field"><span>輸入「還原」以確認</span><input name="confirm" required autofocus autocomplete="off"></label><button class="btn primary wide">取代目前資料</button></form>`)
  })
})
document.addEventListener('keydown',ev=>{
  if(!layer.innerHTML)return
  if(ev.key==='Escape'&&!busy)close()
  if(ev.key==='Tab'){
    const all=[...layer.querySelectorAll('button:not(:disabled),input,select,textarea,a[href]')]
    if(ev.shiftKey&&document.activeElement===all[0]){ev.preventDefault();all.at(-1).focus()}
    else if(!ev.shiftKey&&document.activeElement===all.at(-1)){ev.preventDefault();all[0].focus()}
  }
})
guard(async()=>{
  try{await load()}catch(e){
    if([401,403].includes(e.status))return location.replace('/')
    root.innerHTML=`<main class="wrap onboarding"><section class="panel"><h2>後台暫時無法開啟</h2><p>${h(e.message)}</p><p><a href="/admin">重新載入</a></p></section></main>`;return
  }
  await openTab(location.hash.slice(1))
})
window.addEventListener('hashchange',()=>{const id=location.hash.slice(1)||'home';if(db&&id!==tab)guard(()=>openTab(id))})
