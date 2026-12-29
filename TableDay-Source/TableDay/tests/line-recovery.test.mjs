import test from 'node:test'
import assert from 'node:assert/strict'
import {webcrypto,createHmac} from 'node:crypto'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const {default:app}=await import('../dist/site/worker.js')
const {tableDay}=await import('../dist/test-lib.mjs')
const {openDatabase}=await import('../site/dev.mjs')
const C=tableDay(),origin='https://club.example',adminKey='test-recovery-key-0123456789',secret='mock-chat-secret',accessToken='mock-only-access-token'
const sub='U'+'a'.repeat(32),other='U'+'b'.repeat(32)
const sqlite=await openDatabase().then(d=>{d.close();return true},()=>false)
const site=(name,fn)=>test(name,{skip:sqlite?false:'需要 Node.js 24 以上的內建 SQLite'},fn)
const proposal=(name='測試申請')=>'開團 明天 19:00 22:00 6 100 '+name
const mkEvent=(id,text,extra={})=>({type:'message',mode:'active',source:{type:'user',userId:sub},replyToken:'mock-token-'+id,webhookEventId:id,
  timestamp:Date.now(),deliveryContext:{isRedelivery:false},message:{type:'text',id,text},...extra})
const again=evt=>({...evt,deliveryContext:{isRedelivery:true}})
const delayGate=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return {promise,resolve}}
const statusLine=(status,message='temporary',requestId='fake-request-id')=>Response.json({message},{status,headers:{'x-line-request-id':requestId}})
const proof='a'.repeat(64),salt='0'.repeat(32)
async function setup(t){
  const DB=await openDatabase(),calls=[],accepted=new Set()
  t.after(()=>DB.close())
  let replyMock=async()=>statusLine(200)
  const env={DB,ADMIN_KEY:adminKey,LINE_CHANNEL_SECRET:secret,LINE_CHANNEL_ACCESS_TOKEN:accessToken,LINE_LOGIN_CHANNEL_ID:'mock-login',LINE_LOGIN_CHANNEL_SECRET:'mock-login-secret',
    lineFetch:async(url,options)=>{
      if(url.endsWith('/token'))return Response.json({id_token:'mock-id-token'})
      if(url.endsWith('/verify'))return Response.json({iss:'https://access.line.me',aud:'mock-login',sub,name:'測試會員',nonce:options.body.get('nonce'),exp:Date.now()/1000+60})
      if(url.includes('/profile/'))return Response.json({userId:url.split('/').at(-1),displayName:'測試會員'})
      assert.equal(url,'https://api.line.me/v2/bot/message/reply','No push or other external call is allowed')
      assert.equal(options.headers['X-Line-Retry-Key'],undefined,'Reply API must not use a retry-key header')
      assert.equal(options.headers.Authorization,'Bearer '+accessToken)
      const payload=JSON.parse(options.body);calls.push(payload)
      const res=await replyMock(payload,accepted)
      if(res.ok){assert.ok(!accepted.has(payload.replyToken));accepted.add(payload.replyToken)}
      return res
    }}
  const visitor=()=>{
    const jar=new Map()
    return async(path,body={},method='POST')=>{
      const cookie=[...jar].map(([k,v])=>k+'='+v).join('; ')
      const r=await app.fetch(new Request(origin+'/api/'+path,{method,headers:{origin,cookie},...(method==='POST'?{body:JSON.stringify(body)}:{})}),env)
      for(const value of r.headers.getSetCookie()){
        const pair=value.match(/^([^=]+)=([^;]*)/);if(pair)pair[2]?jar.set(pair[1],pair[2]):jar.delete(pair[1])
      }
      const text=await r.text()
      return {status:r.status,location:r.headers.get('location'),data:text?JSON.parse(text):null}
    }
  }
  const owner=visitor()
  assert.equal((await owner('auth/owner',{key:adminKey,username:'boss',salt,proof})).status,200)
  const invite=(await owner('club',{type:'load'})).data.invite
  const hook=async(events,bad=false)=>{
    const body=JSON.stringify({events}),signature=bad?'wrong':createHmac('sha256',secret).update(body).digest('base64')
    return app.fetch(new Request(origin+'/api/line/webhook',{method:'POST',headers:{'x-line-signature':signature},body}),env)
  }
  assert.equal((await hook([mkEvent('join','加入 '+invite)])).status,200)
  calls.length=0;accepted.clear()
  return {env,DB,owner,visitor,hook,calls,accepted,mock(fn){replyMock=fn},
    receipt:id=>DB.prepare('SELECT * FROM line_webhook_receipts WHERE event_id=?').bind(id).first(),
    count:table=>DB.prepare('SELECT count(*) n FROM '+table).first('n'),
    actions:()=>DB.prepare("SELECT count(*) n FROM audit WHERE action='LINE 私訊'").first('n')}
}
site('durable LINE reply retries temporary failure with the exact payload and no duplicate write',async t=>{
  const x=await setup(t),evt=mkEvent('temporary',proposal('私人測試備註'))
  let attempts=0
  x.mock(async()=>statusLine(++attempts===1?503:200))
  assert.equal((await x.hook([evt])).status,200)
  assert.equal(x.calls.length,2);assert.deepEqual(x.calls[0],x.calls[1])
  assert.equal(await x.count('proposals'),1);assert.equal(await x.actions(),1)
  let row=await x.receipt(evt.webhookEventId)
  assert.deepEqual([row.status,row.attempts,row.payload,row.actor_id,row.http],['accepted',2,null,null,200])
  const audit=(await x.DB.prepare("SELECT target FROM audit WHERE action='LINE 私訊'").first()).target
  assert.equal(audit,'開團')
  await x.hook([again(evt)]);assert.equal(x.calls.length,2)
  const backup=(await x.owner('admin',{type:'backup'})).data
  const dump=JSON.stringify({row,backup,audit})
  assert.ok(!dump.includes(evt.replyToken)&&!dump.includes(accessToken)&&!dump.includes(secret))
  assert.ok(!JSON.stringify(backup).includes('line_webhook_receipts'))
})
site('a redelivery recovers a stored reply even after the old seen ring has rolled over',async t=>{
  const x=await setup(t),evt=mkEvent('stored',proposal())
  x.mock(async()=>statusLine(503))
  assert.equal((await x.hook([evt])).status,502)
  assert.equal(x.calls.length,2)
  let row=await x.receipt('stored')
  assert.equal(row.status,'pending');assert.equal(row.attempts,2);assert.ok(row.payload)
  assert.ok(!row.payload.includes(evt.replyToken)&&!row.payload.includes(accessToken))
  await x.DB.prepare("UPDATE meta SET value=? WHERE key='seen'").bind(JSON.stringify(Array.from({length:800},(_,i)=>'later-'+i))).run()
  x.mock(async()=>statusLine(200))
  assert.equal((await x.hook([again(evt)])).status,200)
  assert.deepEqual(x.calls[0],x.calls[2])
  assert.equal(await x.count('proposals'),1);assert.equal(await x.actions(),1)
  row=await x.receipt('stored');assert.equal(row.status,'accepted');assert.equal(row.attempts,3);assert.equal(row.payload,null)
})
site('ambiguous delivery followed by an invalid one-use reply token ends unknown without another message',async t=>{
  const x=await setup(t),evt=mkEvent('ambiguous',proposal())
  x.mock(async(payload,accepted)=>{
    if(accepted.has(payload.replyToken))return statusLine(400,'Invalid reply token')
    accepted.add(payload.replyToken)
    throw Error('mock accepted then transport failed')
  })
  assert.equal((await x.hook([evt])).status,200)
  assert.equal(x.calls.length,2);assert.equal(x.accepted.size,1)
  const row=await x.receipt('ambiguous');assert.deepEqual([row.status,row.attempts,row.http,row.payload],['unknown',2,400,null])
  assert.equal((await x.hook([again(evt)])).status,200);assert.equal(x.calls.length,2)
  assert.equal(await x.count('proposals'),1);assert.equal(await x.actions(),1)
})
site('an overlapping webhook shares one transaction and does not acquire a live reply lease twice',async t=>{
  const x=await setup(t),evt=mkEvent('race',proposal()),entered=delayGate(),release=delayGate()
  x.mock(async()=>{entered.resolve();await release.promise;return statusLine(200)})
  const one=x.hook([evt]);await entered.promise
  assert.equal((await x.hook([again(evt)])).status,502)
  release.resolve();assert.equal((await one).status,200)
  assert.equal((await x.hook([again(evt)])).status,200)
  assert.equal(x.calls.length,1);assert.equal(await x.count('proposals'),1);assert.equal(await x.actions(),1)
  assert.equal((await x.receipt('race')).status,'accepted')
})
site('an interrupted first delivery and a crash after accepted reply preserve the receipt',async t=>{
  const x=await setup(t),evt=mkEvent('before-send',proposal('一')),prepare=x.DB.prepare
  let failFirst=true
  x.DB.prepare=sql=>{
    if(failFirst&&sql.startsWith("UPDATE line_webhook_receipts SET status='sending'")){
      failFirst=false;throw Error('simulated worker stopped before reply')
    }
    return prepare(sql)
  }
  assert.equal((await x.hook([evt])).status,502)
  x.DB.prepare=prepare
  assert.equal((await x.receipt('before-send')).attempts,0);assert.equal(await x.count('proposals'),1)
  assert.equal((await x.hook([again(evt)])).status,200)
  assert.equal(await x.count('proposals'),1);assert.equal(await x.actions(),1)
  const second=mkEvent('after-send',proposal('二').replace('19:00 22:00','22:00 23:00'))
  let crash=true
  x.DB.prepare=sql=>{
    if(crash&&sql.startsWith('UPDATE line_webhook_receipts SET status=?,http=')){
      crash=false;throw Error('simulated worker stopped after accepted reply')
    }
    return prepare(sql)
  }
  assert.equal((await x.hook([second])).status,502);x.DB.prepare=prepare
  assert.equal((await x.receipt('after-send')).status,'sending')
  await x.DB.prepare('UPDATE line_webhook_receipts SET lease_until=0 WHERE event_id=?').bind('after-send').run()
  x.mock(async(payload,accepted)=>accepted.has(payload.replyToken)?statusLine(400,'Invalid reply token'):statusLine(200))
  assert.equal((await x.hook([again(second)])).status,200)
  assert.equal((await x.receipt('after-send')).status,'unknown')
  assert.equal(await x.count('proposals'),2);assert.equal(await x.actions(),2)
})
site('batch processing continues; terminal failures, attempt limits and expiry do not send push',async t=>{
  const x=await setup(t),one=mkEvent('batch-first',proposal('一')),two=mkEvent('batch-second',proposal('二').replace('19:00 22:00','22:00 23:00'))
  x.mock(async p=>statusLine(p.replyToken===one.replyToken?503:200))
  assert.equal((await x.hook([one,two])).status,502)
  assert.equal((await x.receipt('batch-first')).status,'pending');assert.equal((await x.receipt('batch-second')).status,'accepted')
  assert.equal(await x.count('proposals'),2);assert.equal(await x.actions(),2)
  assert.equal((await x.hook([again(one),again(two)])).status,200)
  assert.deepEqual([(await x.receipt('batch-first')).status,(await x.receipt('batch-first')).attempts],['unknown',4])
  const before=x.calls.length
  await x.hook([again(one),again(two)]);assert.equal(x.calls.length,before)
  for(const code of [400,401,403,429]){
    const e=mkEvent('terminal-'+code,'活動');x.mock(async()=>statusLine(code,'not accepted'))
    const calls=x.calls.length
    assert.equal((await x.hook([e])).status,200);assert.equal(x.calls.length,calls+1)
    const row=await x.receipt(e.webhookEventId);assert.equal(row.status,'rejected');assert.equal(row.payload,null)
  }
  x.mock(async()=>statusLine(503))
  const expired=mkEvent('expired','活動')
  assert.equal((await x.hook([expired])).status,502)
  await x.DB.prepare('UPDATE line_webhook_receipts SET expires=0 WHERE event_id=?').bind('expired').run()
  const calls=x.calls.length
  assert.equal((await x.hook([again(expired)])).status,200);assert.equal(x.calls.length,calls)
  assert.deepEqual([(await x.receipt('expired')).status,(await x.receipt('expired')).payload],['expired',null])
  const stale=mkEvent('stale',proposal(),{timestamp:Date.now()-31*86400000})
  assert.equal((await x.hook([stale])).status,200);assert.equal(await x.receipt('stale'),null)
  assert.equal(await x.count('proposals'),2);assert.equal(await x.actions(),2)
})
site('a restored ledger or revoked membership cancels prepared replies and preserves deduplication',async t=>{
  const x=await setup(t),e=mkEvent('restore','帳單')
  x.mock(async()=>statusLine(503))
  assert.equal((await x.hook([e])).status,502)
  const before=x.calls.length,backup=(await x.owner('admin',{type:'backup'})).data
  assert.equal((await x.owner('admin',{type:'restore',backup})).status,200)
  assert.deepEqual([(await x.receipt('restore')).status,(await x.receipt('restore')).payload],['cancelled',null])
  assert.equal((await x.hook([again(e)])).status,200);assert.equal(x.calls.length,before)
  const s=mkEvent('suspend','帳單')
  assert.equal((await x.hook([s])).status,502)
  const member=(await x.owner('club',{type:'load'})).data.members[0]
  await x.owner('admin',{type:'suspend',id:member.id,on:true})
  assert.deepEqual([(await x.receipt('suspend')).status,(await x.receipt('suspend')).payload],['cancelled',null])
  const calls=x.calls.length
  assert.equal((await x.hook([again(s)])).status,200);assert.equal(x.calls.length,calls)
  assert.deepEqual([(await x.receipt('suspend')).status,(await x.receipt('suspend')).payload],['cancelled',null])
})
site('migration retains the previous seen ring; unsigned, group and standby events stay silent',async t=>{
  const x=await setup(t)
  await x.DB.prepare('DROP TABLE line_webhook_receipts').run()
  await x.DB.prepare("UPDATE meta SET value=? WHERE key='seen'").bind(JSON.stringify(['legacy-handled'])).run()
  const e=mkEvent('legacy-handled',proposal())
  assert.equal((await x.hook([e])).status,200)
  assert.equal((await x.receipt('legacy-handled')).status,'legacy')
  assert.equal(await x.count('proposals'),0);assert.equal(x.calls.length,0)
  const invalid=mkEvent('unsigned',proposal())
  assert.equal((await x.hook([invalid],true)).status,401);assert.equal(await x.receipt('unsigned'),null)
  assert.equal((await x.hook([
    mkEvent('group',proposal(),{source:{type:'group',userId:sub,groupId:'mock-group'}}),
    mkEvent('standby',proposal(),{mode:'standby'})
  ])).status,200)
  assert.equal(x.calls.length,0);assert.equal(await x.count('proposals'),0)
})
site('redelivery cannot reuse another signed source or an earlier member binding',async t=>{
  const x=await setup(t),e=mkEvent('binding','帳單')
  x.mock(async()=>statusLine(503));assert.equal((await x.hook([e])).status,502)
  const calls=x.calls.length
  assert.equal((await x.hook([{...again(e),source:{type:'user',userId:other}}])).status,200)
  assert.equal((await x.receipt('binding')).status,'pending');assert.equal(x.calls.length,calls)
  const m=(await x.DB.prepare('SELECT id,data FROM members WHERE user=?').bind('line:'+sub).first())
  const changed=JSON.parse(m.data);changed.user='acct:'+m.id;changed.kind='web'
  // Use a mock binding update to exercise the recipient guard independently of OAuth.
  await x.DB.prepare('UPDATE members SET data=? WHERE id=?').bind(JSON.stringify(changed),m.id).run()
  assert.equal((await x.hook([again(e)])).status,200);assert.equal(x.calls.length,calls)
  assert.deepEqual([(await x.receipt('binding')).status,(await x.receipt('binding')).payload],['cancelled',null])
})

site('the daily cleanup clears expired private payloads without adding them to monthly backups',async t=>{
  const x=await setup(t),evt=mkEvent('cleanup','帳單')
  x.mock(async()=>statusLine(503))
  assert.equal((await x.hook([evt])).status,502)
  const before=await x.receipt('cleanup');assert.ok(before.payload)
  const kv=new Map()
  x.env.BACKUPS={
    async get(k){return kv.get(k)?.text??null},
    async put(k,text,options){kv.set(k,{text,...options})},
    async list({prefix}){return {keys:[...kv].filter(([k])=>k.startsWith(prefix)).map(([name,v])=>({name,metadata:v.metadata}))}}
  }
  await x.DB.prepare('UPDATE line_webhook_receipts SET expires=0 WHERE event_id=?').bind('cleanup').run()
  await app.scheduled({},x.env)
  const row=await x.receipt('cleanup')
  assert.deepEqual([row.status,row.payload,row.actor_id],['expired',null,null])
  const copies=[...kv.values()];assert.equal(copies.length,1)
  assert.ok(!copies[0].text.includes(evt.replyToken)&&!copies[0].text.includes('line_webhook_receipts')&&!copies[0].text.includes(before.payload))
})
site('unlink LINE clears prepared replies immediately, before any redelivery',async t=>{
  const x=await setup(t),v=x.visitor(),start=await v('auth/line',{})
  const state=new URL(start.data.url).searchParams.get('state')
  assert.equal((await v('auth/line/callback?code=mock&state='+state,{},'GET')).status,302)
  assert.equal((await v('club',{type:'load'})).data.me.kind,'line')
  assert.equal((await v('auth/password',{username:'mockmem',salt,proof})).status,200)
  const evt=mkEvent('real-unlink','帳單')
  x.mock(async()=>statusLine(503));assert.equal((await x.hook([evt])).status,502)
  const pending=await x.receipt('real-unlink');assert.ok(pending.payload)
  assert.equal((await v('auth/unlinkLine',{})).status,200)
  const row=await x.receipt('real-unlink')
  assert.deepEqual([row.status,row.payload,row.actor_id],['cancelled',null,null])
  const count=x.calls.length
  assert.equal((await x.hook([again(evt)])).status,200);assert.equal(x.calls.length,count)
})
