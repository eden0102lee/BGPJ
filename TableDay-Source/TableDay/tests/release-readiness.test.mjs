// One user-facing HTTP journey, using the same auth client helpers as the website.
// The server, database, mock LINE service and browser cookies exist only for this test.
import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac, webcrypto} from 'node:crypto'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {openDatabase, serve} from '../site/dev.mjs'

const apiSource=await readFile(new URL('../site/client/api.js',import.meta.url),'utf8')
const {tableDay}=await import('../dist/test-lib.mjs')
const C=tableDay()
const key='release-check-only-not-a-real-key'
const password='Release_check-47!'
const sub='U'+'c'.repeat(32)
const lineSecret='mock-chat-signing-key'
const mockCode='release-check-authorization-code'

async function site(t,origins,line={}){
  const DB=await openDatabase()
  let server
  try{server=await serve({port:0,env:{DB,ADMIN_KEY:key,...line}})}
  catch(error){DB.close();throw error}
  const origin='http://127.0.0.1:'+server.address().port
  origins.add(origin)
  t.after(async()=>{
    try{await new Promise((resolve,reject)=>server.close(error=>error?reject(error):resolve()))}
    finally{DB.close();origins.delete(origin)}
  })
  return origin
}

function browser(origin){
  const jar=new Map()
  async function request(path,options={}){
    const url=new URL(path,origin)
    assert.equal(url.origin,origin,'the browser simulator may only contact its own local test server')
    const headers=new Headers(options.headers)
    headers.set('origin',origin)
    if(jar.size)headers.set('cookie',[...jar].map(([name,value])=>name+'='+value).join('; '))
    const response=await fetch(url,{...options,headers,redirect:'manual'})
    for(const cookie of response.headers.getSetCookie()){
      const [pair]=cookie.split(';'),i=pair.indexOf('='),name=pair.slice(0,i),value=pair.slice(i+1)
      if(value)jar.set(name,value);else jar.delete(name)
    }
    return response
  }
  // Reuse the real browser's fetch and PBKDF2 helpers, not hard-coded password proofs.
  const api=vm.runInNewContext(apiSource+'\n;({post,proofFor,newPassword})',{
    fetch:request,crypto:webcrypto,TextEncoder,Uint8Array
  })
  return {
    request,cookies:()=>[...jar].map(([name,value])=>name+'='+value).join('; '),
    post:api.post,club:a=>api.post('club',a),admin:a=>api.post('admin',a),
    async credentials(username){return api.newPassword({username,password,again:password})},
    async login(username){return api.post('auth/login',{username,proof:await api.proofFor(username,password)})}
  }
}

function mockLINE(){
  const calls=[],replies=[]
  let nonce='',origin=''
  const env={
    LINE_LOGIN_CHANNEL_ID:'777',LINE_LOGIN_CHANNEL_SECRET:'mock-login-secret',
    LINE_CHANNEL_SECRET:lineSecret,LINE_CHANNEL_ACCESS_TOKEN:'mock-chat-token',
    async lineFetch(input,options={}){
      const url=new URL(input)
      calls.push(url.pathname)
      assert.equal(url.origin,'https://api.line.me')
      if(url.pathname==='/oauth2/v2.1/token'){
        assert.equal(options.body.get('code'),mockCode)
        assert.equal(options.body.get('redirect_uri'),origin+'/api/auth/line/callback')
        return Response.json({id_token:'mock-id-token'})
      }
      if(url.pathname==='/oauth2/v2.1/verify'){
        assert.equal(options.body.get('id_token'),'mock-id-token')
        assert.equal(options.body.get('nonce'),nonce)
        return Response.json({iss:'https://access.line.me',aud:'777',sub,name:'驗收玩家',nonce,exp:Date.now()/1000+60})
      }
      if(url.pathname==='/v2/bot/profile/'+sub)return Response.json({userId:sub,displayName:'驗收玩家'})
      if(url.pathname==='/v2/bot/message/reply'){
        assert.equal(options.headers.Authorization,'Bearer mock-chat-token')
        replies.push(JSON.parse(options.body).messages[0].text)
        return Response.json({})
      }
      throw Error('Unexpected mock LINE endpoint: '+url.pathname)
    }
  }
  async function authorize(user,body={}){
    const url=new URL((await user.post('auth/line',body)).url)
    assert.equal(url.origin,'https://access.line.me')
    assert.equal(url.searchParams.get('redirect_uri'),origin+'/api/auth/line/callback')
    const state=url.searchParams.get('state')
    nonce=url.searchParams.get('nonce')
    assert.ok(state&&nonce)
    return user.request('/api/auth/line/callback?'+new URLSearchParams({code:mockCode,state}))
  }
  async function whisper(text,id){
    const body=JSON.stringify({events:[{type:'message',replyToken:'mock-reply',webhookEventId:id,source:{type:'user',userId:sub},message:{type:'text',id,text}}]})
    const signature=createHmac('sha256',lineSecret).update(body).digest('base64')
    const res=await fetch(origin+'/api/line/webhook',{method:'POST',headers:{'x-line-signature':signature},body})
    assert.equal(res.status,200)
    await res.text()
  }
  return {env,calls,replies,authorize,whisper,setOrigin:value=>{origin=value}}
}
const forbidden=(fn,status)=>assert.rejects(fn,error=>error?.status===status)
const billSummary=v=>v.bills.map(({ref,amount,paid})=>({ref,amount,paid}))
const future=n=>C.plus(C.day(),n)
const event=(title,n)=>({title,date:future(n),start:'19:00',end:'22:00',cap:8,fee:10000,art:0,note:''})

test('release journey: HTTP role isolation, shared cross-device bills, mock LINE and isolated restore',async t=>{
  if(Number(process.versions.node.split('.')[0])<24){t.skip('正式版整合驗收需要 Node.js 24');return}
  const origins=new Set(),network=globalThis.fetch
  // Fail closed if a regression tries to bypass lineFetch or leaves the local server.
  t.mock.method(globalThis,'fetch',async(input,options)=>{
    const url=new URL(input instanceof Request?input.url:input)
    assert.ok(origins.has(url.origin),'Unexpected external network request')
    return network(input,options)
  })

  const line=mockLINE(),source=await site(t,origins,line.env)
  line.setOrigin(source)
  const owner=browser(source),member=browser(source),phone=browser(source),superPlayer=browser(source),anonymous=browser(source)
  assert.deepEqual(await owner.post('auth/status'),{owner:false,setup:true,line:true})
  await owner.post('auth/owner',{key,username:'releaseowner',...await owner.credentials('releaseowner')})
  const invite=(await owner.club({type:'load'})).invite
  assert.equal((await member.post('auth/invite',{invite})).valid,true)
  await member.post('auth/register',{invite,name:'驗收玩家',username:'releaseplayer',...await member.credentials('releaseplayer')})
  await superPlayer.post('auth/register',{invite,name:'驗收主揪',username:'releasehost',...await superPlayer.credentials('releasehost')})
  const memberId=(await member.club({type:'load'})).me.id
  const superId=(await superPlayer.club({type:'load'})).me.id
  await owner.club({type:'role',id:superId,role:'super'})
  const code=(await owner.club({type:'save',event:event('驗收桌遊夜',3)})).result

  await forbidden(()=>anonymous.club({type:'load'}),401)
  await forbidden(()=>member.admin({type:'load'}),403)
  await forbidden(()=>superPlayer.admin({type:'load'}),403)
  await forbidden(()=>member.club({type:'save',event:event('越權開團',4)}),400)
  await forbidden(()=>superPlayer.club({type:'save',event:{...event('越權編輯',3),code}}),400)
  assert.ok((await superPlayer.club({type:'save',event:event('主揪的活動',4)})).result)
  const ownerView=await owner.club({type:'load'})
  const basicView=await member.club({type:'load'}),superView=await superPlayer.club({type:'load'})
  assert.deepEqual([basicView.me.role,superView.me.role,ownerView.me.role],['member','super','owner'])
  assert.deepEqual([basicView.caps.publish,basicView.caps.money,superView.caps.publish,superView.caps.money,ownerView.caps.money],[false,false,true,false,true])

  await member.club({type:'join',code,extra:2})
  await phone.login('releaseplayer')
  const before=await member.club({type:'load'}),second=await phone.club({type:'load'})
  assert.equal(second.me.id,memberId)
  assert.deepEqual(billSummary(second),billSummary(before))
  assert.equal(before.bills.length,1)
  assert.equal(before.bills[0].amount,30000)
  assert.ok(phone.cookies()&&member.cookies()&&phone.cookies()!==member.cookies(),'different devices hold separate sessions')

  // Link LINE to the existing member, do not create a second identity or balance.
  const bound=await line.authorize(member,{bind:true})
  assert.equal(bound.status,302)
  assert.match(decodeURIComponent(bound.headers.get('location')),/已連結 LINE/)
  const phoneView=await phone.club({type:'load'})
  assert.equal(phoneView.me.id,memberId)
  assert.equal(phoneView.me.kind,'line')
  assert.deepEqual(billSummary(phoneView),billSummary(before))

  // Provider authentication + signed private LINE reply both use the injected mock transport.
  const lineBrowser=browser(source)
  assert.equal((await line.authorize(lineBrowser)).headers.get('location'),'/')
  assert.equal((await lineBrowser.club({type:'load'})).me.id,memberId)
  await line.whisper('帳單','release-check-bill')
  assert.match(line.replies.at(-1),/\$300/)
  await line.whisper('同行 '+code+' +1','release-check-party')
  const later=await phone.club({type:'load'}),updated=later.bills[0]
  assert.equal(later.bills.length,1)
  assert.equal(updated.ref,before.bills[0].ref)
  assert.equal(updated.amount,20000)
  assert.deepEqual(billSummary(await member.club({type:'load'})),billSummary(later))
  assert.ok(line.calls.includes('/oauth2/v2.1/verify')&&line.calls.includes('/v2/bot/message/reply'))

  const claim=(await phone.club({type:'claim',ref:updated.ref,amount:updated.amount,method:'轉帳',memo:'測試'})).result
  await forbidden(()=>superPlayer.club({type:'approveClaims',ids:[claim]}),400)
  await owner.club({type:'approveClaims',ids:[claim]})
  assert.equal((await member.club({type:'load'})).bills[0].paid,true)
  assert.deepEqual(billSummary(await phone.club({type:'load'})),billSummary(await member.club({type:'load'})))
  assert.deepEqual((await superPlayer.club({type:'load'})).bills,[])
  assert.deepEqual((await superPlayer.club({type:'load'})).claims,[])

  await forbidden(()=>superPlayer.admin({type:'backup'}),403)
  const backup=await owner.admin({type:'backup'})
  assert.equal(backup.format,'tableday-backup')
  assert.equal(backup.state.members.length,2)
  assert.equal(backup.state.events.length,2)
  assert.ok(!JSON.stringify(backup).includes(password))
  assert.ok(!JSON.stringify(backup).includes(key))

  // Restore to a second empty DB (no LINE settings), never to the source.
  const restoredOrigin=await site(t,origins),restoredOwner=browser(restoredOrigin),restoredMember=browser(restoredOrigin)
  await restoredOwner.post('auth/owner',{key,username:'restoredowner',...await restoredOwner.credentials('restoredowner')})
  const newInvite=(await restoredOwner.club({type:'load'})).invite
  assert.notEqual(newInvite,invite)
  assert.deepEqual(await restoredOwner.admin({type:'restore',backup}),{members:2,events:2,orders:0})
  const restored=await restoredOwner.club({type:'load'})
  assert.equal(restored.invite,newInvite)
  assert.equal(restored.members.find(m=>m.id===memberId)?.id,memberId)
  // Original account credentials, session cookies and invitation must not travel with a backup.
  await forbidden(()=>restoredMember.login('releaseplayer'),401)
  const foreignCookieResponse=await fetch(restoredOrigin+'/api/club',{method:'POST',headers:{origin:restoredOrigin,cookie:phone.cookies()},body:JSON.stringify({type:'load'})})
  assert.equal(foreignCookieResponse.status,401)
  await foreignCookieResponse.text()
  assert.equal((await restoredMember.post('auth/invite',{invite})).valid,false)
  const link=(await restoredOwner.admin({type:'resetLink',id:memberId})).url
  const token=new URLSearchParams(new URL(link).hash.slice(1)).get('reset')
  assert.ok(token)
  await restoredMember.post('auth/reset',{token,username:'restoredplayer',...await restoredMember.credentials('restoredplayer')})
  const reactivated=await restoredMember.club({type:'load'}),sourceMember=await phone.club({type:'load'})
  assert.equal(reactivated.me.id,memberId)
  assert.deepEqual(billSummary(reactivated),billSummary(sourceMember))
  assert.equal(reactivated.bills[0].paid,true)

  await restoredOwner.club({type:'save',event:event('僅驗收站存在',5)})
  assert.equal((await restoredOwner.club({type:'load'})).events.length,3)
  assert.equal((await owner.club({type:'load'})).events.length,2)
})
