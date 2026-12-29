import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'

// Execute the actual hosted templates and actions with isolated mock transport and DOM.
// The startup call is invoked by each test, rather than automatically at evaluation.
const built=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const source=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
assert.notEqual(source,built)
function boot(hash='',fetcher=async()=>{throw Error('unexpected request')}){
 const nodes=new Map(),values=new Map(),intervals=[],paths=[]
 const querySelector=k=>{
   if(k==='#issue'&&!nodes.get('#root')?.innerHTML.includes('id="issue"')&&!nodes.get('#layer')?.innerHTML.includes('id="issue"'))return null
   if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}})
   return nodes.get(k)
 }
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
 const context=vm.createContext({URL,URLSearchParams,TextDecoder,TextEncoder,location:{hash,search:'',origin:'https://qa.example',assign(){},reload(){}},history:{replaceState(_a,_b,path){paths.push(path)}},crypto:webcrypto,fetch:fetcher,window:{addEventListener(){}},document:{querySelector,addEventListener(){},body:querySelector('body'),visibilityState:'visible'},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(fn){intervals.push(fn)},confirm:()=>true})
 vm.runInContext(source,context)
 return {context,run:x=>vm.runInContext(x,context),root:()=>querySelector('#root').innerHTML,dialog:()=>querySelector('#layer').innerHTML,intervals,paths}
}
const C=tableDay()
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return{promise,resolve,reject}}

test('an unavailable invitation check keeps the invite and offers an in-page retry',async()=>{
 const invite='1234567890abcdef1234567890abcdef'
 let calls=0
 const q=boot('#invite='+invite+'&event=101',async(url,options)=>{
   if(url==='/api/club')return Response.json({error:'請登入'},{status:401})
   if(url==='/api/auth/status')return Response.json({owner:true,line:true})
   if(url==='/api/auth/invite'){
     assert.equal(JSON.parse(options.body).invite,invite)
     if(!calls++)throw Error('mock transport failure')
     return Response.json({valid:true})
   }
   throw Error(url)
 })
 await q.run('hostedStart()')
 assert.match(q.root(),/暫時無法驗證邀請連結/)
 assert.match(q.root(),/重新驗證邀請/)
 assert.match(q.root(),/已有帳號，直接登入/)
 assert.match(q.root(),/連線中斷/)
 assert.ok(!q.root().includes(invite))
 assert.equal(q.run('invite'),invite)
 assert.ok(q.paths.includes('/'))
 await q.run('action("retryAuth")')
 assert.match(q.root(),/id="siteRegister"/)
 assert.equal(q.run('invite'),invite)
 assert.equal(q.run('initialEvent'),'101')
 assert.equal(calls,2)
})

test('hosted LINE login requests only receipt and bills return pages from URL fragments',async()=>{
 for(const [page,expected] of [['3',3],['5',5],['9',0],['//example.invalid',0]]){
   let sent
   const q=boot('#page='+encodeURIComponent(page),async(url,options)=>{
     if(url==='/api/club')return Response.json({error:'請登入'},{status:401})
     if(url==='/api/auth/status')return Response.json({owner:true,line:true})
     if(url==='/api/auth/line'){sent=JSON.parse(options.body);return Response.json({url:'https://access.line.me/oauth'})}
     throw Error(url)
   })
   await q.run('hostedStart()')
   await q.run('action("lineSignIn")')
   assert.equal(sent.page,expected)
 }
})

test('signed-out navigation is stable while sign-in metadata and a previous refresh complete',async()=>{
 const s=C.fresh(),member=C.register(s,'qa-player','QA會員')
 const data={...C.view(s,member.user,false),account:{username:'qa',password:true},stamp:1}
 const refresh=deferred(),metadata=deferred(),loggedOut=deferred()
 let loads=0,statusCalls=0,out=false
 const q=boot('',async url=>{
   if(url==='/api/club'){
     if(out)return Response.json({error:'請登入'},{status:401})
     if(loads++===0)return Response.json(data)
     return refresh.promise
   }
   if(url==='/api/auth/logout'){out=true;return Response.json({})}
   if(url==='/api/auth/status'){
     if(statusCalls++===0){loggedOut.resolve();return metadata.promise}
     return Response.json({owner:true,line:true})
   }
   throw Error(url)
 })
 await q.run('hostedStart()')
 assert.match(q.root(),/近期活動/)
 const stale=q.intervals[0]()
 assert.equal(loads,2)
 const switching=q.run('guard(()=>action("siteLogout"))')
 await loggedOut.promise
 assert.match(q.root(),/id="siteLogin"/)
 assert.equal(q.run('db===null&&live===null&&raw===null'),true)
 assert.doesNotMatch(q.root(),/近期活動|QA會員/)
 metadata.reject(Error('mock transport failure'))
 await switching
 assert.match(q.root(),/已登出/)
 assert.match(q.root(),/重新讀取登入方式/)
 refresh.resolve(Response.json({...data,stamp:2}))
 await stale
 assert.equal(q.run('db===null&&live===null&&raw===null'),true)
 assert.match(q.root(),/id="siteLogin"/)
 await q.run('action("retryAuth")')
 assert.match(q.root(),/使用 LINE 登入/)
})

test('proposal decisions distinguish accepted and returned requests',()=>{
 const s=C.fresh(),member=C.register(s,'qa-player','QA一般會員'),supervisor=C.register(s,'qa-super','QA超級會員')
 supervisor.role='super'
 const event={title:'QA開團',date:C.plus(C.day(),1),start:'18:00',end:'20:00',cap:4,fee:10000,art:0}
 const id=C.apply(s,{type:'propose',event},member.user,false)
 C.apply(s,{type:'acceptRequest',id},supervisor.user,false)
 const denied=C.apply(s,{type:'propose',event:{...event,date:C.plus(event.date,1)}},member.user,false)
 C.apply(s,{type:'review',kind:'proposal',id:denied,decision:'rejected',reason:'請改期'})
 const q=boot();q.context.view=C.view(s,member.user,false)
 q.run('db=view;myRequests()')
 assert.match(q.dialog(),/已開團/)
 assert.match(q.dialog(),/處理說明 · 已承接開團/)
 assert.doesNotMatch(q.dialog(),/退回原因 · 已承接開團/)
 assert.match(q.dialog(),/退回原因 · 請改期/)
 assert.match(q.dialog(),/修改後重新送審/)
})

test('player eligibility, party capacity and pending payment controls remain consistent',()=>{
 const s=C.fresh(),guest=C.register(s,'qa-guest','QA會員'),other=C.register(s,'qa-other','QA其他會員'),supervisor=C.register(s,'qa-super','QA高階會員')
 supervisor.role='super'
 const as=(who,a)=>C.apply(s,a,who.user,false)
 const event={title:'QA候補團',date:C.plus(C.day(),1),start:'18:00',end:'20:00',cap:3,fee:10000,art:0}
 const id=as(guest,{type:'propose',event})
 assert.throws(()=>as(guest,{type:'acceptRequest',id}),/權限/)
 const code=as(supervisor,{type:'acceptRequest',id})
 assert.throws(()=>as(other,{type:'cancelEvent',code}),/管理/)
 as(guest,{type:'join',code,extra:1})
 assert.equal(C.view(s,guest.user,false).bills[0].amount,20000)
 assert.throws(()=>as(other,{type:'join',code,extra:1}),/名額/)
 as(other,{type:'waitlist',code,extra:1})
 const waitId=C.view(s,supervisor.user,false).events[0].waitlist[0].id
 assert.throws(()=>as(supervisor,{type:'waitApprove',code,person:waitId}),/名額不足/)
 const bill=C.view(s,guest.user,false).bills[0]
 const claim=as(guest,{type:'claim',ref:bill.ref,amount:bill.amount,method:'現金'})
 assert.throws(()=>as(guest,{type:'leave',code}),/待核銷/)
 assert.throws(()=>as(guest,{type:'attend',code,extra:0}),/待核銷/)
 const q=boot();q.context.view=C.view(s,guest.user,false)
 q.run('db=view;detail("'+code+'")')
 assert.match(q.dialog(),/待核銷/)
 assert.match(q.dialog(),/id="partySize"[^>]* disabled/)
 assert.doesNotMatch(q.dialog(),/data-act="leave:/) // guidance may mention cancellation, but the action stays unavailable
 as(guest,{type:'review',kind:'claim',id:claim,decision:'withdrawn'})
 as(guest,{type:'attend',code,extra:0})
 as(supervisor,{type:'waitApprove',code,person:waitId})
 assert.equal(C.view(s,other.user,false).bills[0].amount,20000)
})
