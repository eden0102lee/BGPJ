// Ledger storage. core.js keeps working on one plain state object; this file maps it to one row per
// record and writes back only what changed, in a single transaction guarded by the ledger revision.
const TABLES=[['members','members','id'],['events','events','code'],['orders','orders','id'],['claims','claims','id'],['proposals','proposals','id'],
  ['expenses','expenses','id'],['wishes','wishes','id'],['diner_aliases','dinerAliases','id'],['reminders','reminders','member'],['role_history','history','id']]
// D1 allows at most five SELECT terms in a compound query.
const ARCHIVED=['events','orders','claims','proposals']
const loads=all=>[TABLES.slice(0,5),TABLES.slice(5)].map(group=>group.map(([t])=>"SELECT '"+t+"' t,id,pos,data FROM "+t+(!all&&ARCHIVED.includes(t)?' WHERE archived=0':'')).join(' UNION ALL ')+' ORDER BY t,pos')
const LOADS=loads(false),LOADS_ALL=loads(true)
const uid=()=>Array.from(crypto.getRandomValues(new Uint8Array(32)),x=>x.toString(16).padStart(2,'0')).join('')

async function createSchema(env){
  await env.DB.batch(SCHEMA.map(sql=>env.DB.prepare(sql)))
  await env.DB.prepare('INSERT OR IGNORE INTO ledger(id,revision,secret,created) VALUES(1,0,?,?)').bind(uid(),Date.now()).run()
  // Preserve the old seen ring on the additive schema migration without replaying or storing replies.
  const now=Date.now()
  await env.DB.prepare(`INSERT OR IGNORE INTO line_webhook_receipts(event_id,source_hash,occurred,created,expires,updated,status)
    SELECT json_each.value,'',0,?,?,?,'legacy' FROM meta,json_each(meta.value) WHERE meta.key='seen' AND json_each.type='text'`).bind(now,now,now).run()
}
// The first request on an empty database creates the tables.
async function ready(env,fn){
  try{const value=await fn();if(value!==undefined)return value}
  catch(e){if(!/no such table/i.test(e.message))throw e}
  await createSchema(env)
  return fn()
}
async function loadState(env,all=false){
  return ready(env,async()=>{
    const [head,meta,...parts]=await env.DB.batch(['SELECT revision FROM ledger WHERE id=1','SELECT key,value FROM meta',...(all?LOADS_ALL:LOADS)].map(q=>env.DB.prepare(q)))
    if(!head.results.length)return undefined
    const rows=Object.fromEntries(TABLES.map(([t])=>[t,new Map()]))
    for(const part of parts)for(const r of part.results)rows[r.t].set(r.id,r)
    const keys=new Map(meta.results.map(r=>[r.key,r.value]))
    const s=D.fresh()
    for(const [key,value] of keys)s[key]=JSON.parse(value)
    for(const [t,field] of TABLES)s[field]=[...rows[t].values()].map(r=>JSON.parse(r.data))
    D.upgrade(s)
    return {s,revision:head.results[0].revision,rows,keys}
  })
}
// Lists only ever grow at either end, so existing rows keep their position.
function positions(ids,old){
  const first=ids.findIndex(id=>old.has(id))
  if(first<0)return ids.map((_,i)=>i)
  const start=old.get(ids[first]).pos
  let last=start-1
  return ids.map((id,i)=>{
    if(i<first)return start-first+i
    const pos=old.get(id)?.pos
    return last=pos>last?pos:last+1
  })
}
function changes(env,{s,rows,keys}){
  const out=[],put=(sql,...args)=>out.push(env.DB.prepare(sql).bind(...args))
  for(const [table,field,key] of TABLES){
    const old=rows[table],list=s[field],ids=list.map(x=>String(x[key])),pos=positions(ids,old),live=new Set(ids)
    if(live.size!==ids.length)throw Error('資料編號重複，未儲存變更。')
    const gone=[...old.keys()].filter(id=>!live.has(id))
    if(gone.length)put('DELETE FROM '+table+' WHERE id IN (SELECT value FROM json_each(?))',JSON.stringify(gone))
    let chunk=[],size=0
    // Bound values are limited to 2 MB, so large imports go in several statements.
    const flush=()=>{
      if(chunk.length)put('INSERT INTO '+table+"(id,pos,data) SELECT json_extract(value,'$[0]'),json_extract(value,'$[1]'),json_extract(value,'$[2]') FROM json_each(?) WHERE true ON CONFLICT(id) DO UPDATE SET pos=excluded.pos,data=excluded.data",JSON.stringify(chunk))
      chunk=[];size=0
    }
    list.forEach((item,i)=>{
      const data=JSON.stringify(item),before=old.get(ids[i])
      if(before&&before.pos===pos[i]&&before.data===data)return
      if(data.length>400000)throw Error('單筆資料過大，未儲存變更。')
      chunk.push([ids[i],pos[i],data])
      if((size+=data.length)>300000)flush()
    })
    flush()
  }
  const fields=new Set(TABLES.map(([,field])=>field))
  for(const [key,value] of Object.entries(s)){
    if(fields.has(key)||value===undefined)continue
    const data=JSON.stringify(value)
    if(keys.get(key)!==data)put('INSERT INTO meta(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',key,data)
  }
  return out
}
const auditRow=(env,{id,name,action,target=''})=>env.DB.prepare('INSERT INTO audit(at,actor_id,actor_name,action,target) VALUES(?,?,?,?,?)').bind(Date.now(),id,name,action,String(target).slice(0,200))
// Requests on the free plan get 10 ms of CPU, so settled history must not be loaded every time.
const archiveCutoff=()=>D.plus(D.plus(D.day().slice(0,7)+'-01',-32).slice(0,7)+'-01',0)
const archiveDue=(s,now=Date.now())=>s.archivedBefore!==archiveCutoff()||Object.values(s.reopened).some(until=>until<now)
const archive=env=>txn(env,s=>{
  if(!archiveDue(s))return {readOnly:true}
  for(const [month,until] of Object.entries(s.reopened))if(until<Date.now())delete s.reopened[month]
  s.archivedBefore=archiveCutoff()
  const old=D.archivable(s,s.archivedBefore)
  D.closeMonths(s,old)
  return {value:true,statements:TABLES.filter(([t])=>old[t]?.length).map(([t,,key])=>env.DB.prepare('UPDATE '+t+' SET archived=1 WHERE id IN (SELECT value FROM json_each(?))').bind(JSON.stringify(old[t].map(x=>x[key]))))}
})
// fn may return extra statements (accounts, sessions) that must succeed or fail with the ledger.
async function txn(env,fn,all=false){
  for(let i=0;i<6;i++){
    const state=await loadState(env,all)
    const result=fn(state.s,state.revision)
    if(result.readOnly)return result.value
    try{
      await env.DB.batch([
        // A stale revision writes NULL into a NOT NULL column, which rolls the whole batch back.
        env.DB.prepare('UPDATE ledger SET revision=CASE WHEN revision=? THEN revision+1 END WHERE id=1').bind(state.revision),
        ...changes(env,state),...(result.statements||[]),...(result.audit||[]).map(a=>auditRow(env,a))])
      env.revision=state.revision+1
      return result.value
    }catch(e){
      if(/ledger\.revision/.test(e.message))continue
      if(/accounts\.username/.test(e.message))throw Error('這個帳號已有人使用，請換一個。')
      throw e
    }
  }
  throw Error('同時操作人數較多，請再試一次。')
}


// Operational reply receipts deliberately do not appear in TABLES, meta or any backup.
function lineReceiptStore(env){
  const db=env.DB,terminal=status=>status!=='pending'
  const get=event=>ready(env,()=>db.prepare('SELECT * FROM line_webhook_receipts WHERE event_id=?').bind(event).first())
  const digest=user=>sha('line-reply-source:'+user)
  const actor=async(user,host)=>{
    if(host)return 'owner'
    const row=await db.prepare('SELECT m.id,a.status FROM members m LEFT JOIN accounts a ON a.member_id=m.id WHERE m.user=?').bind(user).first()
    return row?.status==='suspended'?null:row?.id||''
  }
  const record=({event,source,actorId,occurred,now,payload})=>{
    const expires=(occurred||now)+LINE_REPLY_EVENT_LIMIT,pending=expires>now
    return db.prepare('INSERT INTO line_webhook_receipts(event_id,source_hash,actor_id,occurred,created,expires,updated,status,payload) VALUES(?,?,?,?,?,?,?,?,?)')
      .bind(event,source,pending?actorId:null,occurred,now,expires,now,pending?'pending':'expired',pending?payload:null)
  }
  const cleanup=(now=Date.now())=>ready(env,()=>db.batch([
    db.prepare("UPDATE line_webhook_receipts SET status='expired',payload=NULL,actor_id=NULL,lease=NULL,lease_until=0,updated=? WHERE expires<=? AND payload IS NOT NULL").bind(now,now),
    // Signed LINE timestamps let us reject stale arrivals after their tombstones are purged.
    // Legacy records with no timestamp are bounded by the previous seen list and retained.
    db.prepare('DELETE FROM line_webhook_receipts WHERE occurred>0 AND occurred<=? AND payload IS NULL').bind(now-LINE_RECEIPT_RETENTION)
  ]))
  const invalidate=()=>db.prepare("UPDATE line_webhook_receipts SET status='cancelled',payload=NULL,actor_id=NULL,lease=NULL,lease_until=0,updated=? WHERE payload IS NOT NULL").bind(Date.now())
  const invalidateActor=actorId=>db.prepare("UPDATE line_webhook_receipts SET status='cancelled',payload=NULL,actor_id=NULL,lease=NULL,lease_until=0,updated=? WHERE actor_id=? AND payload IS NOT NULL").bind(Date.now(),actorId)
  const cancel=(event,source,status)=>db.prepare("UPDATE line_webhook_receipts SET status=?,payload=NULL,actor_id=NULL,lease=NULL,lease_until=0,updated=? WHERE event_id=? AND source_hash=? AND payload IS NOT NULL")
    .bind(status,Date.now(),event,source).run()
  const acquire=async(event,source,user,host,lease,now)=>{
    // Check the binding and suspension in the same statement as the lease. A delayed reply
    // cannot expose the previous member's balance after a LINE account is rebound.
    return db.prepare(`UPDATE line_webhook_receipts SET status='sending',attempts=attempts+1,lease=?1,lease_until=?2,updated=?3
      WHERE event_id=?4 AND source_hash=?5 AND payload IS NOT NULL AND expires>?3 AND attempts<?6
      AND (status='pending' OR (status='sending' AND lease_until<=?3))
      AND ((?7=1 AND actor_id='owner') OR (?7=0 AND actor_id='' AND NOT EXISTS(SELECT 1 FROM members WHERE user=?8))
      OR (?7=0 AND EXISTS(SELECT 1 FROM members m LEFT JOIN accounts a ON a.member_id=m.id WHERE m.user=?8 AND m.id=actor_id AND coalesce(a.status,'active')='active')))
      RETURNING payload,attempts,expires`).bind(lease,now+LINE_REPLY_LEASE,now,event,source,LINE_REPLY_MAX_ATTEMPTS,host?1:0,user).first()
  }
  const finish=(event,source,lease,status,http,requestId,now=Date.now())=>db.prepare(`UPDATE line_webhook_receipts SET status=?,http=?,request_id=?,updated=?,
      payload=CASE WHEN ? THEN NULL ELSE payload END,actor_id=CASE WHEN ? THEN NULL ELSE actor_id END,lease=NULL,lease_until=0
      WHERE event_id=? AND source_hash=? AND lease=? AND status='sending' RETURNING status`)
    .bind(status,http,requestId,now,terminal(status)?1:0,terminal(status)?1:0,event,source,lease).first()
  return {get,digest,actor,record,cleanup,invalidate,invalidateActor,cancel,acquire,finish}
}
