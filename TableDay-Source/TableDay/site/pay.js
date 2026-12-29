// Payment instructions live apart from the ledger. Viewing them never writes bills, claims or payments.
const PAY_PURPOSES={entry:'入場費',food:'外送代收'}
const PAY_METHODS=['現金','轉帳','LINE Pay','其他']
const PAY_TEXT=400
const payNow=()=>Date.now()
const payLabel=purpose=>PAY_PURPOSES[purpose]||purpose
const seedPayGuides=env=>['entry','food'].map(purpose=>env.DB.prepare('INSERT OR IGNORE INTO pay_guides(purpose,method,instructions,enabled,confirmed,version,updated) VALUES(?,?,?,?,?,?,?)').bind(purpose,'','',0,0,1,payNow()))
async function ensurePayGuides(env){
  return ready(env,async()=>{
    await env.DB.batch(seedPayGuides(env))
    const rows=(await env.DB.prepare('SELECT purpose,method,instructions,enabled,confirmed,version,updated FROM pay_guides').all()).results
    if(rows.length<2)return undefined
    return Object.fromEntries(rows.map(r=>[r.purpose,r]))
  })
}
const publicGuide=row=>row?.enabled&&row.confirmed&&row.method&&row.instructions?{enabled:true,method:row.method,instructions:row.instructions,version:row.version}:{enabled:false}
const ownerGuide=row=>({purpose:row.purpose,label:payLabel(row.purpose),method:row.method,instructions:row.instructions,enabled:!!row.enabled,confirmed:!!row.confirmed,version:row.version,updated:row.updated})
function payText(value,required){
  if(typeof value!=='string')refuse('請檢查文字內容。')
  const text=value.replace(/\r\n/g,'\n').trim()
  if(text.length>PAY_TEXT||/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))refuse('請檢查文字內容，限 '+PAY_TEXT+' 字。')
  if(required&&!text)refuse('請填寫付款指示。')
  if(/https?:\/\/|www\.|line:\/\/|data:image|<\/?[a-z][\s\S]*>/i.test(text))refuse('付款指示請用純文字，目前不支援連結或 QR。')
  return text
}
function billNeedsReview(s,bill){
  if(bill?.needsReview)return true
  if(bill?.kind!=='外送費')return false
  const order=s.orders.find(o=>o.id===bill.order)
  if(!order)return true
  const links=(order.links||[]).filter(l=>(l.id||order.id)===bill.ref)
  return links.length!==1||(order.links||[]).filter(l=>l.name===links[0].name).length>1
}
function payableBills(s,member){
  const rows=D.bills(s,member),refs=rows.map(b=>b.ref)
  return rows.filter(b=>!b.paid&&!b.waiting&&b.amount>0&&!billNeedsReview(s,b)&&refs.filter(ref=>ref===b.ref).length===1)
}
function chosenBills(s,member,refs){
  if(!Array.isArray(refs)||!refs.length||refs.length>200)refuse('請選擇要查看的待付帳款。')
  if(refs.some(ref=>typeof ref!=='string'||!/^[a-zA-Z0-9-]{1,80}$/.test(ref)))refuse('帳單資料不正確，請重新選擇。')
  if(new Set(refs).size!==refs.length)refuse('帳單重複，請重新選擇。')
  const open=payableBills(s,member)
  return refs.map(ref=>{
    const row=open.find(b=>b.ref===ref)
    if(!row)refuse('此筆帳單已結清、已送審、待人工核對或不屬於你。')
    return row
  })
}
function payGroups(rows,guides){
  return [['entry','入場費','入場費'],['food','外送代收','外送費']].map(([purpose,label,kind])=>{
    const list=rows.filter(b=>b.kind===kind)
    if(!list.length)return null
    return {purpose,label,rows:list.map(b=>({ref:b.ref,title:b.title,date:b.date,kind:b.kind,amount:b.amount,count:b.count||1})),total:list.reduce((n,b)=>n+b.amount,0),guide:publicGuide(guides[purpose])}
  }).filter(Boolean)
}
async function memberPay(req,env,a){
  const me=await session(req,env)
  if(!me)refuse('請重新登入。',401)
  if(me.owner)refuse('請以會員帳號查看付款指示。',403)
  if(a.type!=='preview')return reply({},404)
  const guides=await ensurePayGuides(env)
  const {s}=await loadState(env)
  const member=D.byId(s,me.id)
  if(!member)refuse('找不到會員資料，請聯絡屋主。',401)
  const rows=chosenBills(s,member,a.refs)
  return reply({groups:payGroups(rows,guides)})
}
async function ownerProof(env,me,proof){
  await throttle(env,[['payguide:'+me.id,10]])
  const row=await env.DB.prepare('SELECT hash FROM accounts WHERE member_id=?').bind(me.id).first()
  if(!row?.hash||!isHex(proof,64)||await sealed(me.id,proof)!==row.hash)refuse('目前的密碼不正確。',403)
  await clearThrottle(env,'payguide:'+me.id).run()
}
async function adminPay(req,env,a,me){
  if(a.type==='payGuides'){
    const guides=await ensurePayGuides(env)
    return reply({guides:['entry','food'].map(purpose=>ownerGuide(guides[purpose]))})
  }
  if(a.type!=='savePayGuide')return reply({},404)
  if(!PAY_PURPOSES[a.purpose])refuse('請選擇付款用途。')
  if(a.confirm!==true)refuse('請確認這次變更。')
  if(!Number.isSafeInteger(a.version)||a.version<1)refuse('設定版本不正確，請重新整理。')
  if(typeof a.enabled!=='boolean')refuse('操作不正確。')
  const guides=await ensurePayGuides(env),before=guides[a.purpose]
  if(before.version!==a.version)refuse('設定已更新，請重新整理。',409)
  const method=a.method===undefined?before.method:typeof a.method==='string'?a.method.trim():refuse('請選擇付款方式。')
  const instructions=a.instructions===undefined?before.instructions:payText(a.instructions,false)
  if(method&&!PAY_METHODS.includes(method))refuse('請選擇付款方式。')
  const destChanged=method!==before.method||instructions!==before.instructions
  const savingDest=a.method!==undefined||a.instructions!==undefined
  const enabling=a.enabled&&!before.enabled
  if((destChanged||savingDest||enabling||a.enabled)&&(!method||!instructions))refuse('啟用或修改前請先填寫付款方式與指示。')
  if(destChanged||savingDest||enabling)await ownerProof(env,me,a.proof)
  if(a.enabled&&!(before.confirmed||savingDest||destChanged))refuse('請先確認收款目的地。')
  const confirmed=savingDest||destChanged||before.confirmed?1:0
  const auditTarget=payLabel(a.purpose)+' · v'+(a.version+1)+' · '+(a.enabled?'啟用':'停用')
  try{
    await env.DB.batch([
      env.DB.prepare('UPDATE pay_guides SET method=?1,instructions=?2,enabled=?3,confirmed=?4,updated=?5,version=CASE WHEN version=?6 THEN version+1 END WHERE purpose=?7')
        .bind(method,instructions,a.enabled?1:0,confirmed,payNow(),a.version,a.purpose),
      auditRow(env,{...OWNER,action:'變更收款指示',target:auditTarget})
    ])
  }catch(e){
    if(/NOT NULL|pay_guides\.version/i.test(e.message))refuse('設定已更新，請重新整理。',409)
    throw e
  }
  const saved=(await ensurePayGuides(env))[a.purpose]
  return reply({guide:ownerGuide(saved)})
}
const disablePayGuideStatements=(env,now=payNow())=>[
  env.DB.prepare('UPDATE pay_guides SET enabled=0,confirmed=0,version=version+1,updated=?').bind(now)
]
