function tableDay(){
  const R=receiptTools()
  const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('')
  const fail=t=>{throw Error(t)}
  const day=(t=Date.now())=>new Date(t+28800000).toISOString().slice(0,10)
  const plus=(d,n)=>new Date(Date.parse(d+'T12:00:00Z')+n*86400000).toISOString().slice(0,10)
  const clock=(t=Date.now())=>new Date(t+28800000).toISOString().slice(11,16)
  const validDate=d=>/^(20\d\d)-\d\d-\d\d$/.test(d)&&Number.isFinite(Date.parse(d))&&plus(d,0)===d
  const dateText=d=>d.slice(5).replace('-','/')+'（'+'日一二三四五六'[new Date(d).getUTCDay()]+'）'
  const cash=n=>'$'+(n/100).toLocaleString('en-US',{minimumFractionDigits:n%100?2:0,maximumFractionDigits:2})
  const clean=(s,max=30,optional=false)=>{
    if(typeof s!=='string'||s.trim().length>max||(!s.trim()&&!optional)||/[\u0000-\u001f]/.test(s))fail('請檢查文字內容，限 '+max+' 字。')
    return s.trim()
  }
  const num=(n,min=0,max=100000000)=>{if(!Number.isSafeInteger(n)||n<min||n>max)fail('數量或金額超出可用範圍。');return n}
  const norm=s=>s.normalize('NFKC').replace(/\s/g,'').toLowerCase()
  const party=p=>1+(p.extra||0)
  const seats=e=>e.headcount??e.people.reduce((n,p)=>n+party(p),0)
  // An end time not after the start means the event finishes the next day. Pickers show midnight as 24:00;
  // it is stored as 00:00, so 00:00 to 00:00 is one whole day.
  const overnight=e=>e.end<=e.start
  const midnight=t=>t==='24:00'?'00:00':t
  const begins=e=>e.date+' '+e.start
  const ends=e=>(overnight(e)?plus(e.date,1):e.date)+' '+e.end
  // Events using the venue on a day, including one that began the evening before.
  const during=(list,d)=>list.filter(e=>e.date===d||e.date<d&&ends(e)>d+' 00:00')
  const span=(e,sep='–',d=e.date)=>(e.date<d?'前日 ':'')+e.start+sep+(overnight(e)&&e.date===d?'隔日 ':'')+e.end
  const status=e=>e.cancelled?'已取消':ends(e)<=day()+' '+clock()?'已結束':seats(e)>=e.cap?'已額滿':e.closed?'已截止':'報名中'
  const sorted=list=>[...list].sort((a,b)=>(a.date+a.start).localeCompare(b.date+b.start))
  const names=['小宇','阿哲','米米','小安','可可','祐廷','小花','阿傑','大頭','阿布','欣怡','小杰']
  const venue='信義桌遊小屋',roles={member:'一般玩家',super:'超級玩家',owner:'大師玩家'},defaultFee=10000
  function lineEndpoint(value){
    const s=typeof value==='string'?value.trim():'',suffix='/api/line/webhook'
    let url
    try{url=new URL(s)}catch{}
    if(!url||!/^https:\/\/[^/?#]+(\/|\/api\/line\/webhook)?$/i.test(s)||url.username||url.password||url.port||
      !['/',suffix].includes(url.pathname)||/[\\?#\s@]/.test(s)||!url.hostname.includes('.')||
      !/[a-z]/.test(url.hostname.split('.').pop())||/(?:^|\.)(localhost|local|internal|invalid|test|example)$/i.test(url.hostname)||
      !url.hostname.split('.').every(v=>/^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/.test(v))||url.origin.length+suffix.length>500)
      fail('請填入你管理的公開 HTTPS 網域，勿加上連接埠、帳密或其他路徑。')
    return url.origin+suffix
  }
  const personas=['小晴','阿凱','安安','樂樂']
  const fresh=()=>({events:[],orders:[],next:101,invite:uid(),seen:[],history:[],members:[],proposals:[],claims:[]})
  function upgrade(s){
    for(const field of ['members','claims','proposals','history','seen','expenses'])s[field]??=[]
    s.dinerAliases??=[]
    s.reminders??=[]
    s.wishes??=[]
    s.ratios??={}
    s.closed??={}
    s.reopened??={}
    // Existing narrowly scoped staff are not silently granted wider publishing rights.
    for(const m of s.members){
      if(m.role==='manager')m.role='super'
      else if(!['member','super'].includes(m.role))m.role='member'
    }
    for(const e of s.events){
      e.author??='owner'
      e.waitlist??=[]
      if(e.place!==venue){e.legacyPlace=e.place;e.place=venue}
      for(const p of e.people)if(!p.user)p.user='manual-'+p.id
    }
    upgradeLegacyDiners(s)
    return s
  }
  // Old exports sometimes used one order id for several diners. Stable ids are needed
  // even on a read-only load: the next request must see the same reference. Do not
  // change paid links, or guess which diner an ambiguous pending claim belongs to.
  const legacyLinks=o=>(o.links||[]).filter(l=>!l.id)
  const duplicateDiner=(o,l)=>(o.links||[]).filter(x=>x.name===l.name).length>1
  function legacyClaimLink(o,c,amounts){
    if(c.order&&c.order!==o.id||c.kind&&c.kind!=='外送費')return null
    // Include all links, not just those without an id. An old title may point to
    // an already numbered diner; it must never silently settle another diner.
    const candidates=(o.links||[]).filter(l=>l.member===c.author&&(!c.title||c.title===o.shop+' · '+l.name))
    const l=candidates.length===1?candidates[0]:null
    return l&&!l.id&&!o.paid.includes(l.name)&&amounts.get(l.name)===c.amount?l:null
  }
  function dinerNeedsReview(s,o,l,amounts){
    if(duplicateDiner(o,l))return true
    if(o.paid.includes(l.name))return false
    if(s.claims.some(c=>c.state==='pending'&&c.ref===o.id&&!legacyClaimLink(o,c,amounts)))return true
    return !l.id&&legacyLinks(o).length>1
  }
  function legacyId(text){
    return [0x811c9dc5,0x9e3779b9,0x85ebca6b,0xc2b2ae35].map(seed=>{
      let h=seed
      for(let i=0;i<text.length;i++)h=Math.imul(h^text.charCodeAt(i),0x01000193)
      return (h>>>0).toString(16).padStart(8,'0')
    }).join('')
  }
  function upgradeLegacyDiners(s){
    const orders=s.orders.filter(o=>legacyLinks(o).length>1)
    if(!orders.length)return
    const used=new Set([...s.events.flatMap(e=>e.people.map(p=>p.id)),...s.orders.flatMap(o=>[o.id,...(o.links||[]).map(l=>l.id).filter(Boolean)])])
    for(const o of orders){
      const all=legacyLinks(o),open=all.filter(l=>!o.paid.includes(l.name))
      if(!open.length||new Set(o.links.map(l=>l.name)).size!==o.links.length)continue
      const previous=s.claims.filter(c=>c.ref===o.id&&c.state!=='approved')
      const amounts=new Map(shares(o).map(r=>[r.name,r.amount]))
      const matches=previous.map(c=>({c,l:legacyClaimLink(o,c,amounts)}))
      if(matches.some(({c,l})=>c.state==='pending'&&!l))continue
      for(const l of open){
        const seed=JSON.stringify([o.id,l.name,l.member,o.links.indexOf(l)])
        let n=0,id
        do{id=legacyId(seed+'|'+n++)}while(used.has(id))
        used.add(id);l.id=id
      }
      for(const {c,l} of matches)if(l)c.ref=l.id
      for(const r of s.reminders)if(Array.isArray(r.refs)&&r.refs.includes(o.id)){
        const refs=open.filter(l=>l.member===r.member).map(l=>l.id)
        if(refs.length)r.refs=[...new Set(r.refs.flatMap(ref=>ref===o.id?refs:[ref]))]
      }
    }
  }
  function demo(){
    const s=fresh()
    const add=(offset,start,end,title,art,count,cap,place,fee=100)=>{
      const code=String(s.next++)
      s.events.push({code,title,date:plus(day(),offset),start,end,cap,fee:fee*100,place,art,note:'歡迎新手，有規則教學。請提前 10 分鐘到場。',people:Array.from({length:count},(_,i)=>({id:uid(),name:names[i],user:'test-'+i,paid:i<Math.ceil(count*.6),free:false}))})
    }
    add(0,'13:30','17:30','璀璨寶石・策略午茶',0,4,6,venue)
    add(0,'19:00','23:00','血染鐘樓・推理之夜',1,8,12,venue)
    add(1,'14:00','18:00','歡樂派對新手團',2,6,6,venue)
    add(2,'19:30','23:30','勃根地城堡',3,3,4,venue)
    add(4,'14:00','18:00','寶石商人交流局',0,2,5,venue)
    add(6,'13:00','17:30','週末桌遊同樂會',2,4,8,venue)
    add(-1,'17:00','22:30','週日美食桌遊團',3,5,8,venue)
    add(-3,'14:00','17:00','陣營推理同樂會',1,7,10,venue)
    const o={date:day(),clock:'13:18',shop:'街角便當店',fees:[{label:'外送費',amount:3000}],items:[{name:'小宇',label:'醬燒雞腿飯',qty:1,amount:13000},{name:'米米',label:'香煎鯖魚飯',qty:1,amount:12000},{name:'阿哲',label:'滷排骨飯',qty:1,amount:11000}],subtotal:36000,total:39000}
    addOrder(s,o,'manual');s.orders[0].paid=['小宇']
    upgrade(s)
    s.expenses.push({id:uid(),date:day(),cat:2,label:'衛生紙（六入）',amount:20000},{id:uid(),date:day(),cat:0,label:'小屋電費',amount:35000},{id:uid(),date:day(),cat:1,label:'卡套與收納盒',amount:12000})
    seedProfiles(s)
    const people=s.events[0].people
    Object.assign(people[3],{user:'sim-3',name:'樂樂',arrival:'13:40',departure:'17:00',memo:'會提早離開，謝謝！'})
    s.orders[0].items[2].name='阿凱'
    s.orders[0].links=[{name:'阿凱',member:s.members[1].id,id:uid()}]
    apply(s,{type:'propose',event:{title:'週末合作解謎團',date:plus(day(),3),start:'14:00',end:'18:00',art:2,cap:6,fee:10000,note:'歡迎第一次玩的朋友。'}},'sim-1',false)
    apply(s,{type:'claim',ref:people[3].id,method:'轉帳',memo:'入場費已轉帳'},'sim-3',false)
    const wish=(who,cat,title,note,amount,votes)=>{
      const id=apply(s,{type:'saveWish',cat,title,note,amount},'sim-'+who,false)
      for(const v of votes)v==='owner'?apply(s,{type:'voteWish',id,on:true}):apply(s,{type:'voteWish',id,on:true},'sim-'+v,false)
      return id
    }
    wish(0,1,'璀璨寶石對決','兩個人來的時候也有得玩',69000,[1,2,3,'owner'])
    wish(1,0,'大桌的吊燈換亮一點','晚上看卡片文字有點吃力',120000,[0,2,3])
    wish(2,2,'補充桌遊點心','不沾手的餅乾優先',30000,[0,1])
    wish(3,1,'骰盤兩個','骰子常常滾到桌下',40000,[0])
    wish(0,2,'公用濕紙巾','',0,[])
    wish(1,1,'卡套補貨','常用尺寸都快用完了',25000,[])
    const got=wish(2,0,'窗邊加裝小風扇','',0,[0,1,3])
    apply(s,{type:'grantWish',id:got,date:day(),label:'窗邊小風扇',amount:59000})
    return s
  }
  function shares(o){return R.split(o,o.method).map(r=>({...r,paid:o.paid.includes(r.name)}))}
  function bill(o){
    return [o.shop+' ｜ '+o.date,...shares(o).map(r=>r.name+'　'+cash(r.amount)+'（餐點 '+cash(r.base)+'，分攤 '+(r.fee<0?'−':'+')+cash(Math.abs(r.fee))+'）'),'合計 '+cash(o.total)+'・'+(o.method==='ratio'?'依餐費比例':'按人均分')+'，不含入場費'].join('\n')
  }
  // Settled records from older months can be stored away (production site only). See archivable().
  function openMonth(s,date){
    if(s.archivedBefore&&date<s.archivedBefore&&!s.reopened?.[date.slice(0,7)])fail(date.slice(0,7)+' 的帳目已封存，請屋主先在後台重新開啟這個月份。')
  }
  const manualOrderConflict='時間、店家及餐點與另一筆手動訂單相同，但點餐人不同，請確認是否為獨立訂單。'
  function addOrder(s,raw,source='pdf',separateManual=false){
    if(!validDate(raw.date)||!Array.isArray(raw.items)||!raw.items.length||raw.items.length>100||!Array.isArray(raw.fees)||raw.fees.length>40)fail('請確認日期與品項。')
    openMonth(s,raw.date)
    const o={id:uid(),source,shop:clean(raw.shop,90),date:raw.date,clock:clean(raw.clock||'',5,true),method:raw.method==='ratio'?'ratio':'equal',paid:[],items:raw.items.map(i=>({name:clean(i.name,36),label:clean(i.label,160),qty:num(i.qty,1,999),amount:num(i.amount)})),fees:raw.fees.map(f=>({label:clean(f.label,38),amount:num(f.amount,-100000000)}))}
    if(o.clock&&!/^([01]\d|2[0-3]):[0-5]\d$/.test(o.clock))fail('請檢查訂單時間。')
    o.subtotal=o.items.reduce((a,x)=>a+x.amount,0)
    o.total=num(o.subtotal+o.fees.reduce((a,x)=>a+x.amount,0))
    if(raw.total!==undefined&&(o.total!==raw.total||o.subtotal!==raw.subtotal))fail('金額與電子單據不符。')
    const key=t=>norm(t.date+'|'+t.clock+'|'+t.shop+'|'+t.total+'|'+t.items.map(x=>x.label+x.qty+'x'+x.amount).join('|'))
    const collisions=s.orders.filter(x=>key(x)===key(o))
    if(collisions.length){
      // Only genuinely different diner names on manually entered orders qualify.
      // An identical manual order or any receipt import is never overrideable.
      const diners=t=>JSON.stringify(t.items.map(x=>dinerKey(x.name)).sort())
      if(source!=='manual'||collisions.some(x=>x.source!=='manual'||diners(x)===diners(o)))fail('這筆訂單已整理過，沒有重複入帳。')
      if(separateManual!==true)fail(manualOrderConflict)
    }
    s.orders.unshift(o)
    return o
  }
  const timeOK=t=>typeof t==='string'&&/^(?:[01]\d|2[0-3]):[0-5]0$/.test(t)
  const validRole=r=>['member','super'].includes(r)
  const actor=(s,user)=>s.members.find(m=>m.user===user)
  const byId=(s,id)=>s.members.find(m=>m.id===id)
  const rights=role=>({events:role==='owner',money:role==='owner',publish:role==='owner'||role==='super',requests:role==='owner'||role==='super',paymentRead:role==='owner'||role==='super'})
  const canManage=(me,e)=>!!me&&(me.role==='owner'||(me.role==='super'&&e.author===me.id))
  const tag=m=>({id:m.id,name:m.name,role:m.role,kind:m.kind})
  const now=()=>day()+' '+clock()
  const owner={id:'owner',name:'屋主',role:'owner',kind:'owner'}
  function register(s,user,name,kind='web'){
    upgrade(s)
    let m=actor(s,user)
    name=clean(name,64)
    if(!m){m={id:uid(),name,user,kind,role:'member'};s.members.push(m)}
    else if(kind==='line'||kind==='sim'||m.kind==='web'){m.name=name;m.kind=kind}
    return m
  }
  // Move a member to another sign-in identity. Member and seat ids stay, so bills and claims stay too.
  function rebind(s,m,user,name=m.name){
    for(const e of s.events)for(const seat of [...e.people,...e.waitlist]){
      if(seat.user===m.user){seat.user=user;seat.name=name}
    }
    m.user=user
  }
  function seedProfiles(s){
    upgrade(s)
    personas.forEach((n,i)=>{
      if(!actor(s,'sim-'+i))register(s,'sim-'+i,n,'sim').role=['member','member','super','super'][i]
    })
    return s
  }
  function attendance(data,e){
    const arrival=data.arrival||'',departure=data.departure||'',memo=clean(data.memo??'',180,true)
    if((arrival&&!timeOK(arrival))||(departure&&!timeOK(departure)))fail('到離時間請選擇 10 分鐘的整數倍。')
    const late=overnight(e),start='0'+e.start,end=(late?'1':'0')+e.end
    const from=arrival?(late&&arrival<e.start&&arrival<=e.end?'1':'0')+arrival:start,to=departure?(departure==='00:00'||late&&departure<e.start?'1':'0')+departure:end
    if(from>=to)fail('離開時間需晚於到達時間，且須與活動時段相交。')
    if(from>=end||to<=start)fail('到離時間需與活動時段相交。')
    return {arrival,departure,memo}
  }
  function join(e,name,user,admin=false,data={}){
    if(!admin&&status(e)!=='報名中')fail('這場活動'+status(e)+'，目前無法報名。')
    if(e.cancelled)fail('活動已取消。')
    name=clean(name,64)
    if(user&&e.people.some(p=>p.user===user))fail('你已經報名這一場了。')
    if(user&&e.waitlist?.some(p=>p.user===user))fail('這位玩家已加入候補，請等候核准或先取消候補。')
    if(!user.startsWith('line:')&&e.people.some(p=>norm(p.name)===norm(name)))fail('名單中已有同名朋友，請確認報名或更換暱稱。')
    const extra=num(data.extra??0,0,99)
    if(seats(e)+1+extra>e.cap)fail('只剩 '+(e.cap-seats(e))+' 個名額，請減少同行人數。')
    e.people.push({name,user,id:uid(),paid:false,free:false,extra,...attendance(data,e)})
    return '已加入 '+name+(extra?' 和 '+extra+' 位同行者':'')+'，應付 '+cash((1+extra)*e.fee)+'。目前 '+seats(e)+'/'+e.cap+' 人。'
  }
  const eventBy=(s,code)=>s.events.find(e=>e.code===code&&!e.cancelled)||fail('找不到活動，輸入「活動」查看編號。')
  const info=e=>'#'+e.code+' '+e.title+'\n'+dateText(e.date)+' '+span(e)+' · '+venue+'\n'+seats(e)+'/'+e.cap+' 人 · '+cash(e.fee)+'/人 · '+status(e)
  function conflict(s,e){
    return s.events.find(t=>!t.cancelled&&t.code!==e.code&&begins(e)<ends(t)&&begins(t)<ends(e))
  }
  function validEvent(s,data,old=null){
    if(!data||!validDate(data.date)||!timeOK(data.start)||!timeOK(data.end)||data.start===data.end&&data.end!=='00:00')fail('起訖時間需為 10 分鐘間隔，且開始與結束不能相同。')
    // A submitted or settled claim is a historical snapshot of the activity date.
    // Rescheduling that date would move bills and monthly reports away from it.
    if(old&&old.date!==data.date){
      const refs=new Set(old.people.map(p=>p.id))
      if(old.people.some(p=>p.paid)||s.claims.some(c=>['pending','approved'].includes(c.state)&&(c.code===old.code||refs.has(c.ref))))fail('已有收款或核銷紀錄，不能變更活動日期，避免帳單與月報不一致。')
    }
    if(old?.date!==data.date)openMonth(s,data.date)
    const e={title:clean(data.title,40),place:venue,date:data.date,start:data.start,end:data.end,art:num(data.art,0,3),cap:num(data.cap,1,100),fee:num(data.fee,0,10000000),note:clean(data.note||'',220,true),closed:!!old&&!!data.closed}
    if(old)e.code=old.code
    if(old&&seats(old)>e.cap)fail('人數上限不能低於已報名人數。')
    // A waiting party must still fit as a whole in the event, even after an organizer changes it.
    // Do not silently resize, remove or promote anyone on the waiting list.
    if(old&&e.cap<old.cap){
      const tooLarge=old.waitlist?.find(p=>party(p)>e.cap)
      if(tooLarge)fail('候補名單中有 '+party(tooLarge)+' 人的一組，請先確認或移除該候補，再調低人數上限。')
    }
    if(old&&old.fee!==e.fee&&old.people.some(p=>p.paid||pending(s,p.id)))fail('已有收款或核銷申請，請先核對。')
    if(old)for(const p of old.people)if(p.arrival||p.departure)attendance(p,e)
    if(old&&(e.start!==old.start||e.end!==old.end))for(const p of old.waitlist||[]){
      if(p.arrival||p.departure)try{attendance(p,e)}catch{fail('候補「'+p.name+'」的到離時間與新時段不符，請先確認候補資料再修改活動。')}
    }
    const other=conflict(s,e)
    if(other)fail(venue+'與 #'+other.code+' 的時段重疊，請重新選擇時間。')
    return e
  }
  function publish(s,e,author){
    const code=String(s.next++)
    s.events.push({...e,code,people:[],waitlist:[],author})
    return code
  }
  function adjustParty(s,e,p,extra){
    num(extra,0,99)
    if(extra===(p.extra||0))return
    if(p.paid||pending(s,p.id))fail('已收款或待核銷，無法調整同行人數。')
    if(e.closed&&extra>(p.extra||0))fail('報名已截止，無法增加同行者。')
    if(seats(e)-party(p)+1+extra>e.cap)fail('名額不足，請減少同行人數。')
    p.extra=extra
  }
  const pending=(s,ref)=>s.claims.find(c=>c.ref===ref&&c.state==='pending')
  const lockedOrder=(s,o)=>o.paid.length||s.claims.some(c=>c.order===o.id&&c.state==='pending')
  // References under review, gathered once so that long ledgers are not rescanned for every row.
  const waitingRefs=s=>new Set(s.claims.filter(c=>c.state==='pending').map(c=>c.ref))
  // One pass over the ledger for any number of members.
  function billsFor(s,members,waiting=waitingRefs(s)){
    const byUser=new Map(members.map(m=>[m.user,[]])),byMember=new Map(members.map(m=>[m.id,byUser.get(m.user)]))
    for(const e of s.events){
      if(e.cancelled||!e.fee)continue
      const seen=new Set()
      for(const p of e.people){
        const rows=byUser.get(p.user)
        if(!rows||seen.has(p.user))continue
        seen.add(p.user)
        if(!p.free)rows.push({ref:p.id,kind:'入場費',title:e.title,date:e.date,code:e.code,count:party(p),single:e.fee,amount:e.fee*party(p),paid:p.paid})
      }
    }
    for(const o of s.orders){
      const links=(o.links||[]).filter(l=>byMember.has(l.member))
      if(!links.length)continue
      const split=shares(o),amounts=new Map(split.map(r=>[r.name,r.amount]))
      for(const link of links){
        const r=split.find(r=>r.name===link.name)
        if(r&&r.amount)byMember.get(link.member).push({ref:link.id||o.id,kind:'外送費',title:o.shop+' · '+link.name,date:o.date,amount:r.amount,paid:r.paid,order:o.id,diner:r.name,...(dinerNeedsReview(s,o,link,amounts)?{needsReview:true}:{})})
      }
    }
    for(const [id,rows] of byMember)byMember.set(id,rows.map(r=>({...r,waiting:!r.paid&&(r.needsReview||waiting.has(r.ref))===true})).sort((a,b)=>b.date.localeCompare(a.date)))
    return byMember
  }
  const bills=(s,m)=>!m||m.role==='owner'?[]:billsFor(s,[m]).get(m.id)
  const total=rows=>rows.reduce((n,r)=>n+r.amount,0)
  // Unpaid bills by member. Claims under review are counted apart and never chased.
  function dues(s){
    const all=billsFor(s,s.members)
    return s.members.map(m=>{
      const open=all.get(m.id).filter(b=>!b.paid),rows=open.filter(b=>!b.waiting),waiting=open.filter(b=>b.waiting&&!b.needsReview)
      return {id:m.id,name:m.name,rows,total:total(rows),waiting:waiting.length,waitingTotal:total(waiting),reminded:s.reminders.find(r=>r.member===m.id)?.sent||''}
    }).filter(d=>d.rows.length)
  }
  // Money owed under a name with no member account: nobody can be reminded until it is linked.
  function unlinkedDues(s){
    const users=new Set(s.members.map(m=>m.user)),ids=new Set(s.members.map(m=>m.id))
    const seated=s.events.filter(e=>!e.cancelled&&e.fee).flatMap(e=>e.people.filter(p=>!p.paid&&!p.free&&!users.has(p.user))
      .map(p=>({kind:'入場費',name:p.name,title:e.title,date:e.date,amount:e.fee*party(p)})))
    const eaten=s.orders.flatMap(o=>shares(o).filter(r=>!r.paid&&r.amount&&!o.links?.some(l=>l.name===r.name&&ids.has(l.member)))
      .map(r=>({kind:'外送費',name:r.name,title:o.shop,date:o.date,amount:r.amount})))
    return [...seated,...eaten].sort((a,b)=>b.date.localeCompare(a.date))
  }
  // Recomputed on every read, so settled, cancelled or submitted bills drop out by themselves.
  function reminderFor(s,m){
    const sent=m&&s.reminders.find(r=>r.member===m.id)
    if(!sent)return null
    const rows=bills(s,m).filter(b=>!b.paid&&!b.waiting&&sent.refs.includes(b.ref))
    return rows.length?{sent:sent.sent,rows,total:total(rows)}:null
  }
  function remind(s,ids){
    if(!Array.isArray(ids)||!ids.length)fail('請選擇要提醒的會員。')
    const targets=dues(s).filter(d=>ids.includes(d.id))
    if(!targets.length)fail('這些會員目前沒有待付款項。')
    for(const d of targets){
      s.reminders=s.reminders.filter(r=>r.member!==d.id)
      s.reminders.push({member:d.id,sent:now(),refs:d.rows.map(r=>r.ref)})
    }
    return targets.length
  }
  const wishLimit=3
  const openWish=(s,id)=>s.wishes.find(w=>w.id===id&&w.state==='open')||fail('這張許願籤已實現或移除。')
  function wishAction(s,me,a){
    if(!me)fail('請先以玩家身分登入。')
    if(a.type==='saveWish'){
      const old=a.id?openWish(s,a.id):null
      if(old&&old.author!==me.id)fail('只能修改自己的許願籤。')
      if(!old&&s.wishes.filter(w=>w.state==='open'&&w.author===me.id).length>=wishLimit)fail('每人最多 '+wishLimit+' 張許願籤，請先修改或移除原有的籤。')
      const data={cat:num(a.cat,0,2),title:clean(a.title,40),note:clean(a.note||'',150,true),amount:num(a.amount??0)}
      if(old){Object.assign(old,data,{edited:now()});return old.id}
      const wish={id:uid(),author:me.id,name:me.name,...data,votes:[],state:'open',sent:now()}
      s.wishes.push(wish);return wish.id
    }
    const wish=openWish(s,a.id)
    if(a.type==='voteWish'){
      if(wish.author===me.id)fail('不能附議自己的許願籤。')
      wish.votes=wish.votes.filter(id=>id!==me.id)
      if(a.on===true)wish.votes.push(me.id)
      return wish.votes.length
    }
    if(a.type==='removeWish'){
      if(wish.author!==me.id&&!rights(me.role).money)fail('只能移除自己的許願籤。')
      s.wishes=s.wishes.filter(w=>w!==wish);return '已移除許願籤。'
    }
    // Granting books a real expense. The gift under the tree always reads from that expense.
    if(!rights(me.role).money)fail('只有大師玩家可以核准支出。')
    if(!validDate(a.date))fail('請選擇支出日期。')
    const row={id:uid(),date:a.date,cat:wish.cat,label:clean(a.label,80),amount:num(a.amount,1)}
    s.expenses.unshift(row)
    Object.assign(wish,{state:'granted',expense:row.id,granted:now()})
    return row.id
  }
  // Names are visible to the wisher and the owner only, like the attendance lists.
  function wishList(s,me,admin){
    return s.wishes.map(({author,name,votes,expense,...w})=>{
      const spent=expense&&s.expenses.find(x=>x.id===expense)
      return {...w,votes:votes.length,mine:!!me&&author===me.id,voted:!!me&&votes.includes(me.id),
        ...(admin||me&&author===me.id?{name:byId(s,author)?.name||name}:{}),
        ...(spent?{cat:spent.cat,expense:{date:spent.date,label:spent.label,amount:spent.amount}}:{})}
    }).sort((a,b)=>b.votes-a.votes||a.sent.localeCompare(b.sent))
  }
  const payMethods=['轉帳','現金','LINE Pay','其他']
  // Most used in the member's last ten submissions, the latest one wins a tie. A batch counts once.
  function usualMethod(s,m){
    if(!m)return ''
    const seen=new Set(),counts=new Map()
    for(const c of s.claims){
      const key=c.batch||c.id
      if(c.author!==m.id||!['pending','approved'].includes(c.state)||seen.has(key))continue
      seen.add(key);counts.set(c.method,(counts.get(c.method)||0)+1)
      if(seen.size===10)break
    }
    return [...counts].sort((a,b)=>b[1]-a[1])[0]?.[0]||''
  }
  function submitClaims(s,me,items,a){
    if(!Array.isArray(items)||!items.length||items.length>200)fail('請選擇要核銷的帳單。')
    if(new Set(items.map(x=>x?.ref)).size!==items.length)fail('帳單重複，請重新選擇。')
    if(!payMethods.includes(a.method))fail('請選擇付款方式。')
    const memo=clean(a.memo||'',150,true),open=bills(s,me)
    // Check every row before writing any claim, so a batch is all or nothing.
    const rows=items.map(item=>{
      const row=open.find(r=>r.ref===item?.ref)
      if(row?.needsReview)fail('這筆舊版外送分帳需請屋主先人工核對會員對應。')
      if(!row||row.paid||row.waiting||row.amount<=0)fail('此筆帳單已結清、已送審或不屬於你。')
      if(item.amount!==undefined&&item.amount!==row.amount)fail('帳單金額已更新，請重新核對。')
      return row
    })
    const batch=rows.length>1?{batch:uid()}:{}
    const claims=rows.map(row=>({id:uid(),author:me.id,name:me.name,ref:row.ref,order:row.order,code:row.code,title:row.title,kind:row.kind,date:row.date,count:row.count||1,amount:row.amount,method:a.method,memo,state:'pending',sent:now(),...batch}))
    s.claims.unshift(...claims)
    return claims
  }
  function claimedBill(s,request){
    const r=bills(s,byId(s,request.author)).find(x=>x.ref===request.ref)
    if(r?.needsReview)fail('這筆舊版外送分帳需先退回申請，再由屋主人工核對會員對應。')
    if(!r||r.paid||r.amount!==request.amount||request.kind&&r.kind!==request.kind||request.order&&r.order!==request.order||r.kind==='外送費'&&request.title&&r.title!==request.title)fail('帳目已變動，請退回申請再核對。')
    return r
  }
  function approveClaims(s,me,ids){
    if(!rights(me.role).money)fail('你沒有此類審核權限。')
    if(!Array.isArray(ids)||!ids.length||new Set(ids).size!==ids.length)fail('請選擇要核銷的申請。')
    const claims=ids.map(id=>s.claims.find(c=>c.id===id&&c.state==='pending')||fail('有申請已處理或不存在，請重新核對。'))
    claims.forEach(c=>claimedBill(s,c))
    for(const c of claims)processReview(s,me,{kind:'claim',id:c.id,decision:'approved'})
    return claims.length
  }
  function settle(s,request){
    const r=claimedBill(s,request)
    if(r.kind==='入場費')eventBy(s,r.code).people.find(p=>p.id===r.ref).paid=true
    else s.orders.find(o=>o.id===r.order).paid.push(r.diner)
  }
  function processReview(s,me,a){
    if(!['proposal','claim'].includes(a.kind)||!['approved','rejected','withdrawn'].includes(a.decision))fail('申請操作錯誤。')
    const isEvent=a.kind==='proposal',list=isEvent?s.proposals:s.claims
    const item=list.find(r=>r.id===a.id)
    if(!item||item.state!=='pending')fail('這筆申請已處理或不存在。')
    const reason=clean(a.reason||'',150,true)
    if(a.decision==='withdrawn'){
      if(item.author!==me.id)fail('只能撤回自己的申請。')
    }else{
      if(!rights(me.role)[isEvent?'events':'money'])fail('你沒有此類審核權限。')
      if(item.author===me.id)fail('不能審核自己的申請。')
      if(a.decision==='rejected'&&!reason)fail('請填寫退回原因。')
      if(a.decision==='approved'){
        if(isEvent){
          const e=validEvent(s,item.event)
          if(ends(e)<=now())fail('活動時間已過，請退回改期。')
          item.code=publish(s,e,me.id)
        }else settle(s,item)
      }
    }
    Object.assign(item,{state:a.decision,decided:now(),reviewer:me.name,reviewerId:me.id,reason})
    return item.code||item.id
  }
  const categories=['場地費','桌遊支出','雜項']
  function byMonth(s){
    const months=new Map(),at=d=>{const k=d.slice(0,7);return months.get(k)||months.set(k,{expenses:[],events:[]}).get(k)}
    for(const x of s.expenses)at(x.date).expenses.push(x)
    for(const e of s.events)if(!e.cancelled)at(e.date).events.push(e)
    return months
  }
  function actuals(months,month,closed){
    const rows=months.get(month)||{expenses:[],events:[]}
    const expenses=[...rows.expenses].sort((a,b)=>b.date.localeCompare(a.date))
    const income=[...(closed[month]||[]),...rows.events.map(e=>({
      date:e.date,title:e.title,code:e.code,amount:e.fee*e.people.reduce((n,p)=>n+(p.paid&&!p.free?party(p):0),0),
      due:e.fee*e.people.reduce((n,p)=>n+(p.free?0:party(p)),0),fee:e.fee,count:seats(e)
    }))].sort((a,b)=>b.date.localeCompare(a.date))
    const paid=income.reduce((n,e)=>n+e.amount,0),spent=expenses.reduce((n,x)=>n+x.amount,0)
    return {expenses,income,paid,spent,net:paid-spent}
  }
  function monthReport(s,month,months=byMonth(s)){
    if(!validDate(month+'-01'))fail('月份不正確。')
    const current=actuals(months,month,s.closed||{})
    const previousMonth=plus(month+'-01',-1).slice(0,7)
    const previous=actuals(months,previousMonth,s.closed||{})
    const budget=previous.paid,expenses=current.expenses
    const ratios=s.ratios[month]||[50,30,20]
    const unit=budget%100===0?100:1
    const raw=ratios.map(r=>budget/unit*r/100)
    const amounts=raw.map(Math.floor)
    const remain=budget/unit-amounts.reduce((a,b)=>a+b,0)
    const rank=[0,1,2].sort((a,b)=>(raw[b]-amounts[b])-(raw[a]-amounts[a]))
    for(let k=0;k<remain;k++)amounts[rank[k]]++
    const cats=categories.map((label,i)=>({label,ratio:ratios[i],plan:amounts[i]*unit,spent:expenses.filter(x=>x.cat===i).reduce((a,x)=>a+x.amount,0)}))
    return {month,...current,previousMonth,previousNet:previous.net,previousSpent:previous.spent,budget,cats,ratios}
  }
  // Older, fully settled records. Anything unpaid or under review stays in daily use however old it is.
  function archivable(s,before){
    const waiting=waitingRefs(s),old=d=>d<before&&!s.reopened[d.slice(0,7)]
    return {
      // An overnight event may start before the cutoff yet still hold the venue past it.
      events:s.events.filter(e=>old(e.date)&&(e.cancelled||ends(e)<=before+' 00:00')&&!e.people.some(p=>waiting.has(p.id)||!e.cancelled&&e.fee&&!p.paid&&!p.free)),
      orders:s.orders.filter(o=>old(o.date)&&!s.claims.some(c=>c.order===o.id&&c.state==='pending')&&shares(o).every(r=>r.paid||!r.amount)),
      claims:s.claims.filter(c=>c.state!=='pending'&&old((c.decided||c.sent).slice(0,10))),
      proposals:s.proposals.filter(p=>p.state!=='pending'&&old((p.decided||p.sent).slice(0,10)))
    }
  }
  // Month totals keep one short line per stored event, so reports and next month's budget stay exact.
  function closeMonths(s,{events,orders}){
    for(const x of [...events,...orders])s.closed[x.date.slice(0,7)]??=[]
    const months=byMonth({expenses:[],events})
    for(const month of months.keys())s.closed[month].push(...actuals(months,month,{}).income)
  }
  // Receipt text extraction can remove invisible layout controls. Match those harmless
  // formatting variants, not similar spellings, and never pick between conflicting aliases.
  const dinerKey=name=>typeof name==='string'?R.normalizeText(name).replace(/\s/g,'').toLowerCase():''
  function dinerMatches(list,name){
    const key=dinerKey(name)
    return key?(list||[]).filter(x=>dinerKey(x.name)===key):[]
  }
  const dinerAliasAmbiguous=(list,name)=>new Set(dinerMatches(list,name).map(x=>x.member)).size>1
  function dinerAlias(list,name){
    const matches=dinerMatches(list,name)
    return new Set(matches.map(x=>x.member)).size===1?matches[0]:undefined
  }
  function saveAlias(s,user,name,member){
    if(!dinerKey(name))fail('姓名缺少可辨識文字，請更正姓名或取消記住配對。')
    const matches=dinerMatches(s.dinerAliases.filter(x=>x.user===user),name)
    // An explicit correction updates an existing exact alias; if the formatting
    // variants already disagree, leave the other aliases for manual review.
    const exact=matches.filter(x=>norm(x.name)===norm(name))
    const consistent=dinerAlias(matches,name)
    if(consistent){
      // Redundant aliases that already agreed are one remembered mapping.
      for(const alias of matches)alias.member=member
      consistent.name=name
    }else if(exact.length===1)Object.assign(exact[0],{name,member})
    else s.dinerAliases.push({id:uid(),user,name,member})
  }
  function suggestedMembers(name,contacts){
    return dinerMatches(contacts,name)
  }
  function memberOrder(s,me,a){
    if(a.type==='receipt'||a.type==='manual'){
      const raw=a.type==='manual'?a.order:R.parse(a.text)
      const o=addOrder(s,raw,a.type==='receipt'||a.fromPDF?'pdf':'manual',a.separateManual===true)
      o.creator=me.id;o.creatorName=me.name
      return o.id
    }
    const o=s.orders.find(o=>o.id===a.orderId)
    if(!o||o.creator!==me.id||!['linkDiners','linkFood','rename','method','deleteOrder'].includes(a.type))fail('這項操作需要屋主權限。')
    // Only the creator can maintain their own order. No payment or role changes here.
    return apply(s,{type:a.type,orderId:o.id,remember:a.remember,assignments:a.assignments,member:a.member,name:a.name,method:a.method,i:a.i},'host',true,me.id)
  }
  function apply(s,a,user='host',admin=true,linkActor=owner.id){
    upgrade(s)
    let me=admin?owner:actor(s,user)
    if(a.type==='forgetDiner'){
      if(!me)fail('請先登入。')
      s.dinerAliases=s.dinerAliases.filter(x=>x.user!==me.id||x.id!==a.id)
      return '已移除姓名配對。'
    }
    if(a.type==='profile'&&!admin){
      if(me&&me.kind!=='web')fail('LINE 顯示名稱會自動更新。')
      return register(s,user,a.name).id
    }
    if(a.type==='join'){
      if(!me)me=register(s,user,a.name)
      return join(eventBy(s,a.code),me.name,user,false,a)
    }
    if(a.type==='waitlist'||a.type==='leaveWaitlist'){
      if(!me||admin)fail('請先以玩家身分登入。')
      const e=eventBy(s,a.code)
      if(a.type==='leaveWaitlist'){
        if(!e.waitlist.some(p=>p.user===user))fail('你不在候補名單中。')
        e.waitlist=e.waitlist.filter(p=>p.user!==user);return '已取消候補。'
      }
      if(e.closed||status(e)==='已結束')fail('活動已截止或結束。')
      if(e.people.some(p=>p.user===user)||e.waitlist.some(p=>p.user===user))fail('你已經報名或候補。')
      const extra=num(a.extra??0,0,e.cap-1)
      e.waitlist.push({id:uid(),name:me.name,user,extra,...attendance(a,e),sent:now()})
      return '已加入候補，共 '+(extra+1)+' 人。'
    }
    if(a.type==='attend'||a.type==='leave'){
      const e=eventBy(s,a.code),p=e.people.find(x=>x.user===user)
      // The optional snapshot belongs to the form that was opened, not a later
      // refresh. Compare it to the current seat inside the existing transaction.
      // Old clients and LINE actions omit it and retain their existing behavior.
      if(a.type==='attend'&&Object.hasOwn(a,'attendanceBaseline')){
        const b=a.attendanceBaseline
        if(!p||!b||b.id!==p.id||b.extra!==(p.extra||0)||b.arrival!==(p.arrival||'')||b.departure!==(p.departure||'')||b.memo!==(p.memo||''))fail('報名資料已在其他裝置更新，請重新開啟活動確認最新資料。')
      }
      if(!p)fail('你沒有報名這一場。')
      if(status(e)==='已結束')fail('活動已結束，請洽屋主。')
      if(a.type==='attend'){
        const details=attendance(a,e)
        adjustParty(s,e,p,a.extra??p.extra??0)
        Object.assign(p,details)
        return '報名已更新。共 '+party(p)+' 人，應付 '+cash(p.free?0:party(p)*e.fee)+'。'
      }
      if(p.paid||pending(s,p.id))fail('已收費或待核銷，請先聯絡屋主或撤回申請。')
      e.people=e.people.filter(x=>x!==p)
      return '已取消 '+p.name+' 在 #'+e.code+' 的報名。'
    }
    if(a.type==='propose'){
      if(!me)me=register(s,user,a.name)
      const e=validEvent(s,{...a.event,fee:admin?a.event.fee:defaultFee})
      if(ends(e)<=now())fail('請選擇尚未結束的活動時段。')
      if(s.proposals.some(p=>p.state==='pending'&&p.author===me.id&&p.event.date===e.date&&p.event.start===e.start&&p.event.end===e.end))fail('你已申請相同時段。')
      const proposal={id:uid(),author:me.id,name:me.name,event:e,state:'pending',sent:now()}
      s.proposals.unshift(proposal)
      return proposal.id
    }
    if(a.type==='claim'){
      return submitClaims(s,me,[{ref:a.ref,amount:a.amount}],a)[0].id
    }
    if(a.type==='claimMany'){
      if(Array.isArray(a.items)&&a.items.some(x=>!Number.isSafeInteger(x?.amount)))fail('帳單金額已更新，請重新核對。')
      return submitClaims(s,me,a.items,a).length
    }
    if(a.type==='approveClaims'&&me)return approveClaims(s,me,a.ids)
    if(['saveWish','voteWish','removeWish','grantWish'].includes(a.type))return wishAction(s,me,a)
    if(a.type==='remind'){
      if(!rights(me?.role).money)fail('只有屋主可以提醒未繳會員。')
      return remind(s,a.members)
    }
    if(a.type==='review'&&me)return processReview(s,me,a)
    if(a.type==='acceptRequest'){
      if(!rights(me?.role).requests)fail('你沒有承接開團需求的權限。')
      const item=s.proposals.find(p=>p.id===a.id&&p.state==='pending')||fail('此開團需求已處理或不存在。')
      if(item.author===me.id)fail('不能承接自己的申請。')
      const e=validEvent(s,{...item.event,fee:admin?item.event.fee:defaultFee})
      if(ends(e)<=now())fail('活動時間已過，請重新申請。')
      item.code=publish(s,e,me.id)
      Object.assign(item,{state:'approved',decided:now(),reviewer:me.name,reviewerId:me.id,reason:'已承接開團'})
      return item.code
    }
    if(a.type==='save'){
      if(!rights(me?.role).publish)fail('你沒有發起活動的權限。')
      const old=a.event?.code?eventBy(s,a.event.code):null
      if(old&&!canManage(me,old))fail('只能管理自己發起的活動。')
      const e=validEvent(s,{...a.event,fee:admin?a.event.fee:old?.fee??defaultFee},old)
      if(!admin&&ends(e)<=now()&&(!old||ends(old)>now()))fail('請選擇尚未結束的活動時段。')
      if(old){Object.assign(old,e);return old.code}
      return publish(s,{...e,closed:!!a.event.closed},me.id)
    }
    const eventOps=['add','cancelEvent','remove','party','linkSeat','waitApprove','waitRemove','waitMove']
    if(eventOps.includes(a.type)){
      const e=eventBy(s,a.code)
      if(!canManage(me,e))fail('只能管理自己發起的活動，或需要大師玩家權限。')
      if(a.type==='add'){
        const m=a.member?byId(s,a.member):null
        if(a.member&&!m)fail('會員不存在。')
        return join(e,m?.name||a.name,m?.user||'manual-'+uid(),true,a)
      }
      if(a.type==='cancelEvent'){
        if(e.people.some(p=>p.paid||pending(s,p.id)))fail('請先核對收款或核銷申請。')
        e.cancelled=true;return '活動已取消。'
      }
      if(a.type.startsWith('wait')){
        const i=e.waitlist.findIndex(x=>x.id===a.person)
        if(i<0)fail('找不到候補玩家。')
        const p=e.waitlist[i]
        if(a.type==='waitMove'){
          if(![-1,1].includes(a.direction))fail('候補順序不正確。')
          const j=i+a.direction
          if(j>=0&&j<e.waitlist.length)[e.waitlist[i],e.waitlist[j]]=[e.waitlist[j],e.waitlist[i]]
          return '已調整候補順序。'
        }
        if(a.type==='waitRemove'){e.waitlist.splice(i,1);return '已移除候補。'}
        if(status(e)==='已結束'||e.closed)fail('活動已結束或截止。')
        if(seats(e)+party(p)>e.cap)fail('目前名額不足，無法核准候補。')
        const attendanceData=attendance(p,e)
        e.waitlist.splice(i,1)
        e.people.push({id:p.id,user:p.user,name:p.name,extra:p.extra,...attendanceData,paid:false,free:false})
        return '已核准候補。'
      }
      const p=e.people.find(x=>x.id===a.person)||fail('找不到這位朋友。')
      if(pending(s,p.id))fail('待核銷的費用請到審核中心處理。')
      if(a.type==='party'){adjustParty(s,e,p,a.extra);return '同行人數已更新。'}
      if(a.type==='remove'){
        if(p.paid)fail('請先確認退款並取消已收費標記。')
        e.people=e.people.filter(x=>x!==p)
      }else if(a.type==='linkSeat'){
        const target=byId(s,a.member)
        if(!p.user.startsWith('manual-')||!target||e.people.some(x=>x.user===target.user)||e.waitlist.some(x=>x.user===target.user))fail('這筆報名無法連結，請檢查是否已報名。')
        p.user=target.user;p.name=target.name
      }
      return '已更新名單。'
    }
    if(!admin&&me&&(a.type==='receipt'||a.type==='manual'||a.orderId))return memberOrder(s,me,a)
    if(!admin)fail('這項操作需要屋主權限。')
    if(a.type==='expense'){
      if(!validDate(a.date))fail('請選擇支出日期。')
      const row={id:a.id||uid(),date:a.date,cat:num(a.cat,0,2),label:clean(a.label,80),amount:num(a.amount,1)}
      if(a.id){const old=s.expenses.find(x=>x.id===a.id)||fail('找不到支出。');Object.assign(old,row)}
      else s.expenses.unshift(row)
      return row.id
    }
    if(a.type==='deleteExpense'){
      if(!s.expenses.some(x=>x.id===a.id))fail('找不到支出。')
      s.expenses=s.expenses.filter(x=>x.id!==a.id)
      // Undoing the purchase puts the wish back on the tree with its votes.
      for(const w of s.wishes)if(w.expense===a.id){w.state='open';delete w.expense;delete w.granted}
      return '已刪除支出。'
    }
    if(a.type==='ratios'){
      if(!validDate(a.month+'-01')||!Array.isArray(a.ratios)||a.ratios.length!==3||a.ratios.reduce((a,r)=>a+num(r,0,100),0)!==100)fail('三項比例請填整數，合計需為 100%。')
      s.ratios[a.month]=[...a.ratios];return '已更新當月預算。'
    }
    if(a.type==='role'){
      const target=byId(s,a.id)
      if(!target||!validRole(a.role))fail('會員或等級無效。')
      s.history.unshift({id:uid(),sent:now(),name:target.name,from:target.role,to:a.role})
      target.role=a.role
      return '已更新會員等級。'
    }
    if(a.type==='invite'){s.invite=uid();return '原邀請連結已失效。'}
    if(a.type==='bot'){
      const i=num(a.who,0,3);seedProfiles(s)
      return bot(s,clean(a.text,300),'sim-'+i,personas[i])
    }
    if(a.type==='receipt'||a.type==='manual')return memberOrder(s,owner,a)
    if(a.orderId){
      const o=s.orders.find(o=>o.id===a.orderId)||fail('找不到這筆訂單。')
      if(a.type==='linkDiners'){
        const rows=shares(o), used=new Set()
        if(!Array.isArray(a.assignments)||!a.assignments.length||a.assignments.length>rows.length)fail('請確認點餐人。')
        const links=a.assignments.map(({name,member,amount})=>{
          const row=rows.find(r=>r.name===name)
          if(!row||row.amount!==amount||row.paid||used.has(name)||o.links?.some(l=>l.name===name))
            fail('分帳已變更，請重新開啟會員對應表。')
          if(!byId(s,member))fail('找不到這位會員。')
          used.add(name)
          return {name,member,id:uid()}
        })
        if(a.remember===true){
          const choices=new Map()
          for(const {name,member} of links){
            const key=dinerKey(name)
            if(!key)fail('姓名缺少可辨識文字，請更正姓名或取消記住配對。')
            if(choices.has(key)&&choices.get(key)!==member)fail('相同姓名對應到不同會員，請取消記住配對後再確認。')
            choices.set(key,member)
          }
          for(const {name,member} of links)saveAlias(s,linkActor,name,member)
        }
        o.links=[...(o.links||[]),...links]
      }else if(a.type==='foodPaid'||a.type==='linkFood'){
        if(!shares(o).some(r=>r.name===a.name))fail('找不到點餐人。')
        o.links??=[]
        const links=o.links.filter(l=>l.name===a.name)
        if(links.some(l=>pending(s,l.id||o.id)))fail('這筆費用正在核銷，請先到審核中心處理。')
        if(a.type==='foodPaid'){
          const amounts=new Map(shares(o).map(r=>[r.name,r.amount]))
          if(links.some(l=>dinerNeedsReview(s,o,l,amounts)))fail('這筆外送分帳需請屋主先人工核對會員對應。')
          o.paid=o.paid.filter(p=>p!==a.name);if(a.on)o.paid.push(a.name)
        }else{
          if(o.paid.includes(a.name))fail('已收款，無法變更連結。')
          if(a.member&&!byId(s,a.member))fail('找不到這位會員。')
          if(a.member&&a.remember===true&&!dinerKey(a.name))fail('姓名缺少可辨識文字，請更正姓名或取消記住配對。')
          o.links=o.links.filter(l=>l.name!==a.name)
          if(a.member&&a.remember===true)saveAlias(s,linkActor,a.name,a.member)
          if(a.member)o.links.push({name:a.name,member:a.member,id:uid()})
        }
      }else{
        if(lockedOrder(s,o))fail('已有收款紀錄或核銷申請，請先核對。')
        if(a.type==='method')o.method=a.method==='ratio'?'ratio':'equal'
        else if(a.type==='rename'){
          const item=o.items[num(a.i,0,o.items.length-1)]
          const next=clean(a.name,36)
          o.links=(o.links||[]).filter(l=>l.name!==item.name&&l.name!==next)
          item.name=next
        }else if(a.type==='deleteOrder')s.orders=s.orders.filter(x=>x!==o)
        else fail('未知操作。')
      }
      return '已更新外送單。'
    }
    const e=eventBy(s,a.code)
    const p=e.people.find(x=>x.id===a.person)||fail('找不到這位朋友。')
    if(pending(s,p.id))fail('待核銷的費用請到審核中心處理。')
    if(a.type!=='pay')fail('無法執行操作。')
    if(!['paid','free','due'].includes(a.state))fail('收款狀態不正確。')
    p.paid=a.state==='paid';p.free=a.state==='free'
    return '已更新名單。'
  }
  function paymentRecords(s){
    const waiting=waitingRefs(s)
    return [...s.events.filter(e=>!e.cancelled).flatMap(e=>e.people.map(p=>({date:e.date,title:e.title,kind:'入場費',name:p.name,count:party(p),amount:p.free?0:e.fee*party(p),state:p.free||!e.fee?'免收費':p.paid?'已收費':waiting.has(p.id)?'待核銷':'未收費'}))),
      ...s.orders.flatMap(o=>{
        const split=shares(o),amounts=new Map(split.map(r=>[r.name,r.amount]))
        return split.map(r=>({date:o.date,title:o.shop,kind:'外送費',name:r.name,count:1,amount:r.amount,state:o.links?.some(l=>l.name===r.name&&dinerNeedsReview(s,o,l,amounts))?(r.paid?'已收費（待人工核對）':'待人工核對'):r.paid?'已收費':o.links?.some(l=>l.name===r.name&&waiting.has(l.id||o.id))?'待核銷':'未收費'}))
      })].sort((a,b)=>b.date.localeCompare(a.date))
  }
  function view(s,user,admin){
    upgrade(s)
    const me=admin?owner:actor(s,user),caps=rights(me?.role),open=s.claims.filter(c=>c.state==='pending'),waiting=new Set(open.map(c=>c.ref))
    const events=s.events.map(e=>{
      const manage=canManage(me,e)
      const {waitlist,...rest}=e
      return {...rest,manage,headcount:seats(e),people:e.people.map(p=>{
        if(!manage&&p.user!==user)return {}
        const {user:identity,...other}=p
        return {...other,manual:identity?.startsWith('manual-'),mine:identity===user,waiting:waiting.has(p.id)}
      }),waitCount:waitlist.length,waitlist:waitlist.filter(p=>manage||p.user===user).map(({user:identity,...p})=>({...p,mine:identity===user})),waitPosition:waitlist.findIndex(p=>p.user===user)+1}
    })
    const months=new Set([day().slice(0,7),...s.events.map(e=>e.date.slice(0,7)),...s.expenses.map(x=>x.date.slice(0,7)),...Object.keys(s.ratios),...Object.keys(s.closed)])
    // Include an otherwise empty month immediately after the last transaction.
    for(const m of [...months]){
      const next=plus(m+'-01',32).slice(0,7)
      if(validDate(next+'-01'))months.add(next)
    }
    const ledger=byMonth(s),reports=Object.fromEntries([...months].map(m=>[m,monthReport(s,m,ledger)]))
    const orders=s.orders.filter(o=>admin||!!me&&o.creator===me.id).map(o=>{const refs=open.filter(c=>c.order===o.id).map(c=>c.ref);return {...o,locked:o.paid.length||refs.length>0,waiting:refs}})
    const dinerAliases=s.dinerAliases.filter(x=>me&&x.user===me.id&&byId(s,x.member))
      .map(({id,name,member})=>({id,name,member,display:byId(s,member).name}))
    return {events,admin,dinerAliases,closedMonths:Object.keys(s.closed).sort().reverse(),me:me?tag(me):null,caps,orders,reports,contacts:admin||caps.publish||orders.length?s.members.map(m=>({id:m.id,name:m.name})):[],invite:admin?s.invite:'',next:admin?s.next:null,
      members:admin?s.members.map(tag):[],history:admin?s.history.slice(0,100):[],bills:bills(s,me),reminder:reminderFor(s,me),usualMethod:usualMethod(s,me),wishes:wishList(s,me,admin),dues:caps.money?dues(s):[],unlinkedDues:caps.money?unlinkedDues(s):[],
      paymentRecords:caps.paymentRead?paymentRecords(s):[],claims:s.claims.filter(c=>caps.money||c.author===me?.id),
      proposals:s.proposals.filter(p=>caps.requests||p.author===me?.id)}
  }

  const ref=id=>id.slice(0,8).toUpperCase()
  function lookup(list,id){
    const found=list.filter(x=>ref(x.ref||x.id)===id.toUpperCase())
    if(found.length!==1)fail('找不到唯一的紀錄，請重新查詢或在網站確認。')
    return found[0]
  }
  // A short LINE display code is usable only if it selects exactly one of the member's bills.
  // Count all own bills, including settled/pending ones; never silently pick an eligible collision.
  const billEligible=b=>!b.paid&&!b.waiting&&!b.needsReview&&b.amount>0
  function lineBill(rows,number){
    const matches=rows.filter(b=>ref(b.ref)===number.toUpperCase())
    return matches.length===1&&billEligible(matches[0])?matches[0]:null
  }
  const lineBillChoices=rows=>rows.filter(b=>billEligible(b)&&lineBill(rows,ref(b.ref))===b)
  function lineBillRecovery(rows,link){
    const available=lineBillChoices(rows),other=rows.filter(b=>!b.paid)
    const lines=available.slice(0,22).map(b=>b.date+' '+b.title+' · '+b.kind+' '+cash(b.amount)+' · #'+ref(b.ref))
    if(rows.some(b=>billEligible(b)&&!available.includes(b)))lines.push('另有帳單的簡短編號重複，請到網站逐筆確認。')
    if(other.some(b=>b.waiting&&!b.needsReview))lines.push('已送審的帳單請到「我的申請」查看待核銷狀態。')
    if(rows.some(b=>b.needsReview))lines.push('待人工核對的帳單請先聯絡屋主。')
    return '這個帳單編號無法選取，可能已更新、結清、送審或重複。\n'+(available.length?'請重新選擇自己的待付款帳單：\n':'目前沒有可在 LINE 申請核銷的帳單。\n')+lines.join('\n')+link
  }
  function queue(v){
    return [...(v.caps.requests?v.proposals:[]),...(v.caps.money?v.claims:[])].filter(r=>r.state==='pending'&&r.author!==v.me?.id)
  }
  const stateName={pending:'待審核',approved:'已核准',rejected:'已退回',withdrawn:'已撤回'}
  function bot(s,msg,user,name='',admin=false,receiptHelp='傳送 Uber Eats PDF 建立分帳',web={}){
    upgrade(s)
    if(!admin&&name&&!actor(s,user))register(s,user,name,user.startsWith('line:')?'line':'sim')
    const v=view(s,user,admin), me=v.me
    const text=msg.trim().normalize('NFKC').replace(/\s+/g,' ').replace(/[？?！!。]+$/,'')
      .replace(/^(?:我想|我要|請幫我|幫我|想要)(參加|報名|取消|查帳單|看帳單|開團|查活動)/,'$1')
      .replace(/^(參加|報名|取消|同行|備註|到離)\s*#?(\d+)(?=\s|\+|$)/,'$1 $2')
      .replace(/^((?:參加|報名) \d+)\s*\+\s*(\d+)/,'$1 +$2')
    const [,cmd,n='',tail='']=text.match(/^(\S+)(?:\s+#?(\S+))?(?:\s+(.+))?$/)||[]
    const list=sorted(s.events).filter(e=>!e.cancelled)
    const dispatch=a=>apply(s,a,user,admin)
    const dOf=x=>x==='明天'?plus(day(),1):x==='今天'||!x?day():x
    if(['活動','參加','報名','查活動','開團','查詢','最近有什麼活動','有什麼活動','近期活動'].includes(text)){
      const parts=list.filter(e=>status(e)!=='已結束').slice(0,10).map(info)
      return parts.length?parts.join('\n\n')+'\n\n點「參加」選擇總人數（含本人），或輸入「參加 編號 3人」（本人與兩位同行）；「+2」表示額外同行兩人。':'目前沒有開放中的活動。'
    }
    if(cmd==='時段'||cmd==='場地'||/^(今天|明天)(有什麼活動|有空嗎|有活動嗎|有什麼團|有開團嗎)$/.test(text)){
      const d=dOf(/^(今天|明天)/.test(text)?text.slice(0,2):n)
      if(!validDate(d))fail('請輸入「時段 YYYY-MM-DD」或「時段 明天」。')
      return dateText(d)+' · '+venue+'\n'+(during(list,d).map(e=>'#'+e.code+' '+span(e,'–',d)+'　'+e.title+'（'+seats(e)+'/'+e.cap+'）').join('\n')||'目前沒有活動。')
    }
    if(cmd==='同行'){
      if(!/^\+?\d{1,2}$/.test(tail))fail('請輸入「同行 102 +2」，數字為額外同行人數。')
      const p=eventBy(s,n).people.find(p=>p.user===user)||fail('你尚未報名。')
      return dispatch({type:'attend',code:n,extra:Number(tail),arrival:p.arrival,departure:p.departure,memo:p.memo})
    }
    if(['報名','參加','+1','備註','到離'].includes(cmd)){
      const registering=['報名','參加','+1'].includes(cmd)
      const totalParty=registering&&tail.match(/^(\d+) *人(?: |$)/)
      const companions=tail.match(/^\+(\d+)(?: |$)/)
      const note=companions?tail.slice(companions[0].length):totalParty?tail.slice(totalParty[0].length):tail
      const extra=note.match(/^(\d\d:\d\d|-) (\d\d:\d\d|-)(?: (.*))?$/)
      if(registering){
        // Count-like tokens at the argument boundary are not free-text memos.
        // Permit ordinary prose (or an explicit 備註 prefix), never silently infer a count.
        const countLike=/^(?:[+\-−]?\s*\d+(?:[.,]\d+)?(?:e[+\-]?\d+)?(?: *(?:個人|人|位|名))?|[零〇一二兩两三四五六七八九十百千萬万]+ *(?:個人|人|位|名))(?: |$|(?=[,+−-]))/i
        const partyHint='請明確指定總參加人數（只選一種格式），例如「參加 '+n+' 3人」（含本人），或「參加 '+n+' +2」（額外同行）。若要寫備註，請加上「備註」。'
        // Common list separators can disguise two competing count expressions as a memo.
        // Only match another count-shaped token, not ordinary text such as "/ 4號桌".
        const dividedCounts=/^(?:\d+ *(?:個人|人|位|名)|\+ *\d+|[零〇一二兩两三四五六七八九十百千萬万]+ *(?:個人|人|位|名)) *[、,\/;|&] *(?:[+] *\d+|\d+(?: *(?:個人|人|位|名))?|[零〇一二兩两三四五六七八九十百千萬万]+ *(?:個人|人|位|名))(?= |$|[、,\/;|&+−-])/u
        if(dividedCounts.test(tail)||totalParty&&Number(totalParty[1])<1||!totalParty&&!companions&&countLike.test(tail)||note!==tail&&!extra&&(countLike.test(note)||/^[+−-]\s*\d/.test(note)))fail(partyHint)
        // A time-shaped argument must match the documented two-time grammar; otherwise
        // reject it before signup rather than recording the intended time as a memo.
        if(!extra&&/^(?:\d{1,2}:\d|-(?: |$))/.test(note))fail('請輸入兩個到離時間，例如「參加 '+n+' 3人 19:00 21:00」。若要寫備註，請加上「備註」。')
      }
      const data=extra?{arrival:extra[1]==='-'?'':extra[1],departure:extra[2]==='-'?'':midnight(extra[2]),memo:extra[3]||''}:{memo:note}
      if(cmd==='備註'||cmd==='到離'){
        if(!extra&&cmd==='到離')fail('請輸入「到離 編號 19:10 21:50 備註」。')
        if(!extra){
          const p=eventBy(s,n).people.find(p=>p.user===user)
          Object.assign(data,{arrival:p?.arrival,departure:p?.departure})
        }
        return dispatch({type:'attend',code:n,...data})
      }
      if(admin)fail('請用朋友身分參加活動。')
      if(!me)fail('請先連結 LINE 名稱。')
      if(!companions&&/^[+-]/.test(tail))fail('請用「參加 '+n+' +2」指定同行人數。')
      const result=dispatch({type:'join',code:n,extra:companions?Number(companions[1]):totalParty?Number(totalParty[1])-1:0,...data})
      return result+'\n'+info(eventBy(s,n))+'\n可輸入「同行 '+n+' +2」設定額外人數，或「到離 '+n+' 19:10 21:50 晚到」。'
    }
    if(cmd==='候補'){
      const extra=tail.match(/^\+(\d+)$/)
      if(tail&&!extra)fail('請輸入「候補 編號 +2」。')
      return dispatch({type:'waitlist',code:n,extra:extra?Number(extra[1]):0})
    }
    if(cmd==='取消候補')return dispatch({type:'leaveWaitlist',code:n})
    if(cmd==='承接'){
      const item=lookup(queue(v).filter(x=>x.event).map(x=>({...x,ref:x.id})),n)
      return '已承接開團 #'+dispatch({type:'acceptRequest',id:item.id})+'，開放報名。'
    }
    if(cmd==='取消'||cmd==='-1')return dispatch({type:'leave',code:n})
    if(text==='我的活動'||text==='我的報名')return list.filter(e=>e.people.some(p=>p.user===user)).map(e=>{
      const p=e.people.find(x=>x.user===user)
      return info(e)+'\n本人與同行共 '+party(p)+' 人，預計 '+(p.arrival||e.start)+' – '+((p.departure||e.end)==='00:00'||overnight(e)&&(p.departure||e.end)<e.start?'隔日 ':'')+(p.departure||e.end)+(p.memo?' · '+p.memo:'')
    }).join('\n\n')||'還沒有報名的活動。'
    if(/^(我的|查|看|查看)?(費用|帳單|賬單|帳款|應付金額)$/.test(text)||/^(我)?(還)?(欠|要付|要繳|要給|需付)多少(錢|元)?$/.test(text)){
      const open=v.bills.filter(b=>!b.paid),total=arr=>cash(arr.reduce((a,b)=>a+b.amount,0)),review=v.bills.filter(b=>b.needsReview)
      if(!v.bills.length)return '你目前沒有帳單。餐費要先由外送發起人或屋主連結會員。'
      return '我的帳單 · '+me.name+'\n待付款 '+total(open.filter(b=>!b.waiting))+' · 待核銷 '+total(open.filter(b=>b.waiting&&!b.needsReview))+(review.length?' · 待人工核對 '+review.length+' 筆':'')+'\n\n'+[...open,...v.bills.filter(b=>b.paid)].slice(0,22).map(r=>r.date+' '+r.title+'\n'+r.kind+(r.count>1?'（'+r.count+' 人）':'')+' '+cash(r.amount)+' · '+(r.needsReview?(r.paid?'已結清（待人工核對）':'待人工核對'):r.paid?'已結清':r.waiting?'待核銷':'未付款 #'+ref(r.ref))).join('\n\n')+(open.some(b=>!b.waiting)?'\n\n已付款請點下方帳單，或輸入「申請核銷 單號 轉帳 選填備註」。':'')
    }
    if(cmd==='選擇人數'){
      const item=eventBy(s,n)
      if(item.people.some(p=>p.user===user))return '你已經報名這一場了。輸入「同行 '+n+' +0」改為僅本人，或用 +1、+2 等指定同行人數。'
      const waiting=item.waitlist.findIndex(p=>p.user===user)
      if(waiting>=0){
        if(status(item)==='已結束')return '這場活動已結束，未遞補。'
        return '你目前候補第 '+(waiting+1)+' 組，共 '+party(item.waitlist[waiting])+' 人。請等候核准，或輸入「取消候補 '+n+'」。'
      }
      if(status(item)!=='報名中')return info(item)+(status(item)==='已額滿'?'\n活動已額滿，可輸入「候補 '+n+' +0」加入候補。':'\n這一場已無法報名，請選擇其他活動。')
      const left=item.cap-seats(item)
      return info(item)+'\n'+(left===1?'僅剩 1 個名額，可報名本人。':'請選擇同行人數（總人數含本人），最多再帶 '+(left-1)+' 人。也可輸入「參加 '+n+' +'+Math.min(2,left-1)+'」。')
    }
    const billsLink=web.bills?'\n網站帳單與申請核銷：'+web.bills:'\n請到網站的「帳單」查看與申請核銷。'
    if(text==='網站')return web.home?'信義桌遊小屋網站：'+web.home+billsLink:'請向屋主取得網站連結。'
    if(/^(撤回申請|撤回核銷|取消核銷|撤回付款)(?: |$)/.test(text))return '尚未核銷的申請可到網站帳單頁點「我的申請」撤回；已核銷請聯絡屋主。'+billsLink
    if(/^(付款方式|如何付款|怎麼付款)$/.test(text))return '請依屋主提供的方式完成付款，再到網站帳單申請核銷；送出後等待屋主確認。'+billsLink
    if(['付款','申請核銷','已付款','我已付款'].includes(cmd)&&!n)return bot(s,'帳單',user,name,admin,receiptHelp,web)+billsLink
    if(cmd==='付款'){
      const b=lineBill(v.bills,n)
      if(!b)return lineBillRecovery(v.bills,billsLink)
      return b.date+' '+b.title+' · '+b.kind+(b.count>1?'（含同行共 '+b.count+' 人）':'')+' '+cash(b.amount)+'\n已付款再選擇付款方式送審。送出後須等核銷確認。'+billsLink
    }
    if(['申請核銷','已付款','我已付款'].includes(cmd)){
      const b=lineBill(v.bills,n)
      if(!b)return lineBillRecovery(v.bills,billsLink)
      const [method,...other]=tail.replace(/^LINE Pay/,'LINEPay').split(' ')
      dispatch({type:'claim',ref:b.ref,amount:b.amount,method:method==='LINEPay'?'LINE Pay':method,memo:other.join(' ')})
      return b.kind+' '+cash(b.amount)+' 已送出，待核銷。可輸入「我的申請」查看狀態。'
    }
    if(['開團','新增活動','申請活動'].includes(cmd)){
      if(admin)fail('大師玩家可直接在網站建立活動。')
      const m=tail.match(/^(\d\d:\d\d) (\d\d:\d\d) (\d+) (\d+) (.+)$/)
      if(!m||!n)return '請輸入「開團 日期 開始 結束 人數 每人費用 名稱」，例如\n開團 '+plus(day(),3)+' 19:00 22:00 6 100 策略遊戲夜'
      const type=v.caps.publish?'save':'propose'
      const id=dispatch({type,event:{date:dOf(n),start:m[1],end:midnight(m[2]),cap:+m[3],fee:100*Number(m[4]),title:m[5],art:2}})
      const late=m[2]<m[1]?'活動於隔日 '+m[2]+' 結束。':''
      return (type==='save'?'「'+m[5]+'」已發布 #'+id+'，開放報名。':'「'+m[5]+'」開團需求已送出，等待承接。')+late
    }
    if(/^(收支|費用用途|收費明細|支出|收費管理|公帳|錢花在哪裡)(?: |$)/.test(text)){
      const report=monthReport(s,n||day().slice(0,7))
      return report.month+' 小屋收支（僅入場費）\n上月盈餘 '+cash(report.previousNet)+'（實收 '+cash(report.budget)+' − 支出 '+cash(report.previousSpent)+'）\n本月預算 '+cash(report.budget)+'，依上月實收入場費分配\n本月已收 '+cash(report.paid)+' · 支出 '+cash(report.spent)+' · 結餘 '+cash(report.paid-report.spent)+'\n'+report.cats.map(c=>c.label+' '+c.ratio+'% 預算 '+cash(c.plan)+' / 已用 '+cash(c.spent)).join('\n')+'\n\n支出明細\n'+(report.expenses.map(e=>e.date+' '+categories[e.cat]+' · '+e.label+' '+cash(e.amount)).join('\n')||'本月尚無支出。')
    }
    if(text==='我的申請'){
      return [...v.proposals,...v.claims].filter(p=>p.author===me?.id).sort((a,b)=>b.sent.localeCompare(a.sent)).slice(0,16).map(p=>(p.event?p.event.title:p.title+' '+cash(p.amount))+' · '+(p.event&&p.state==='pending'?'待承接':p.event&&p.state==='approved'?'已開團':p.amount&&p.state==='approved'?'已核銷':p.amount&&p.state==='pending'?'待核銷':stateName[p.state])+(p.code?' #'+p.code:'')+(p.reason?'\n'+p.reason:'')).join('\n\n')||'還沒有送出申請。'
    }
    if(text==='待審'||text==='待審核'){
      if(!v.caps.requests&&!v.caps.money)fail('目前是一般會員，可輸入「我的申請」查詢進度。')
      if(!queue(v).length)return '目前沒有待審核的申請。'
      return queue(v).map(p=>'#'+ref(p.id)+' '+p.name+' · '+(p.event?p.event.title+'\n'+p.event.date+' '+span(p.event)+' · '+p.event.cap+' 人 · '+cash(p.event.fee)+'/人\n'+p.event.note:p.date+' '+p.title+' '+p.kind+(p.count>1?'（共 '+p.count+' 人）':'')+' '+cash(p.amount)+'\n'+p.method+' '+p.memo)).join('\n\n').slice(0,4150)+(v.caps.events?'\n\n輸入「核准 申請編號」或「退回 申請編號 原因」。':'\n\n輸入「承接 申請編號」直接開團。')
    }
    if(['核准','退回'].includes(cmd)){
      const item=lookup(queue(v).map(x=>({...x,ref:x.id})),n)
      dispatch({type:'review',kind:item.event?'proposal':'claim',id:item.id,decision:cmd==='核准'?'approved':'rejected',reason:tail})
      return '申請 #'+n+' 已'+cmd+'。'
    }
    return '嗨，'+(me?.name||'朋友')+'！我是信義桌遊小屋助手。\n「活動」看近期活動、按參加\n「我的活動」看報名和到離時間\n「時段 明天」看場地\n「取消 編號」取消報名\n「候補 編號 +2」加入候補\n「取消候補 編號」取消候補\n「帳單」查詢費用、申請核銷\n「收支」查看小屋預算及支出\n'+receiptHelp+'\n「開團 教學」看活動申請範例\n「我的申請」看審核結果'+(v.caps.money||v.caps.requests?'\n「待審」查看可處理項目':'')+'\n輸入「分帳」查當日外送。'
  }
  function quick(s,user,admin,text=''){
    const v=view(s,user,admin),out=[]
    const billText=text.trim().normalize('NFKC').replace(/\s+/g,' ').replace(/[？?！!。]+$/,'')
    const billMatch=billText.match(/^(付款|申請核銷|已付款|我已付款)(?: #?(\S+))?(?: .+)?$/)
    const availableBill=billMatch?.[1]==='付款'&&billMatch[2]&&lineBill(v.bills,billMatch[2])
    const joined=text.match(/^(?:參加|報名) #?(\d+)/)
    const myEvent=joined&&v.events.find(e=>e.code===joined[1]&&e.people.some(p=>p.mine))
    const choice=text.match(/^選擇人數 (\d+)$/)
    const chosen=choice&&v.events.find(e=>e.code===choice[1]&&!e.cancelled)
    const target=chosen&&status(chosen)==='報名中'&&!chosen.waitPosition&&!chosen.people.some(p=>p.mine)&&chosen
    if(chosen?.waitPosition&&status(chosen)!=='已結束'){
      out.push(['取消候補 #'+chosen.code,'取消候補 '+chosen.code])
    }else if(target){
      for(let n=0;n<Math.min(6,target.cap-seats(target));n++)out.push([('共 '+(n+1)+' 人（含本人）')+' '+cash(target.fee*(n+1)),'參加 '+target.code+' +'+n])
    }else if(myEvent){
      const mine=myEvent.people.find(p=>p.mine)
      if(!mine.paid&&!mine.waiting)for(let n=0;n<=Math.min(4,myEvent.cap-seats(myEvent)+(mine.extra||0));n++){
        if(n!==(mine.extra||0))out.push([n?'改為同行 +'+n:'改為僅本人','同行 '+myEvent.code+' +'+n])
      }
    }else if(availableBill){
      const number=ref(availableBill.ref)
      const usual=v.usualMethod
      for(const method of [...payMethods].sort((a,b)=>(b===usual)-(a===usual)))out.push([(method===usual?'常用 · ':'已付 · ')+method,'申請核銷 '+number+' '+method])
    }else if(/帳單|費用|多少|賬單|帳款|應付金額/.test(text)||billMatch){
      for(const b of lineBillChoices(v.bills).slice(0,7))out.push(['申請 '+(b.code?'#'+b.code:'餐費 '+ref(b.ref).slice(0,4))+' '+cash(b.amount),'付款 '+ref(b.ref)])
    }else if(!admin){
      const events=sorted(v.events)
      const waits=events.filter(e=>e.waitPosition&&!e.cancelled&&status(e)!=='已結束')
      for(const e of waits.slice(0,3))out.push(['取消候補 #'+e.code,'取消候補 '+e.code])
      const list=events.filter(e=>status(e)==='報名中'&&!e.waitPosition&&!e.people.some(p=>p.mine))
      for(const e of list.slice(0,5-out.length))out.push(['參加 #'+e.code,'選擇人數 '+e.code])
    }
    out.push(['活動','活動'],['我的帳單','帳單'],['小屋收支','收支'],['我的活動','我的活動'],['明日時段','時段 明天'],['我的申請','我的申請'])
    if(v.caps.requests||v.caps.money)out.push(['待審核','待審'])
    if(!admin)out.push(['申請開團','開團 教學'])
    return out.slice(0,13)
  }
  return {manualOrderConflict,wishLimit,payMethods,dinerAlias,dinerAliasAmbiguous,suggestedMembers,defaultFee,canManage,seats,party,categories,monthReport,R,uid,fresh,demo,names,day,plus,clock,validDate,dateText,status,cash,apply,view,join,sorted,bot,addOrder,shares,bill,info,upgrade,roles,venue,actor,byId,register,rebind,dues,bills,paymentRecords,archivable,closeMonths,rights,queue,personas,seedProfiles,quick,conflict,overnight,ends,during,span,ref,timeOK,stateName,lineEndpoint}
}
