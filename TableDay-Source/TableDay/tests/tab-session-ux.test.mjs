import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'
import {openDatabase,serve} from '../site/dev.mjs'

const built=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const source=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
assert.notEqual(built,source)
const C=tableDay(),defer=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b});return {promise,resolve,reject}}
function boot(fetcher,hash='',tab=new Map(),BroadcastChannel=undefined){
 const nodes=new Map(),values=new Map(),intervals=[],timers=new Map();let n=0,reloads=0
 const q=k=>{
   if(k==='#issue'&&!nodes.get('#root')?.innerHTML.includes('id="issue"')&&!nodes.get('#layer')?.innerHTML.includes('id="issue"'))return null
   if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',hidden:true,classList:{add(){},remove(){}},dataset:{},focus(){},querySelector:q,scrollIntoView(){}})
   return nodes.get(k)
 }
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
 const session={getItem:k=>tab.get(k)??null,setItem:(k,v)=>tab.set(k,v),removeItem:k=>tab.delete(k)}
 const context=vm.createContext({URL,URLSearchParams,TextDecoder,TextEncoder,AbortController,BroadcastChannel,location:{hash,search:'',origin:'https://qa.example',assign(){},reload(){reloads++}},history:{replaceState(){}},crypto:webcrypto,fetch:fetcher,window:{addEventListener(){}},document:{querySelector:q,addEventListener(){},body:q('body'),visibilityState:'visible'},localStorage:storage,sessionStorage:session,structuredClone,scrollTo(){},clearTimeout:id=>timers.delete(id),setTimeout(fn,ms){timers.set(++n,{fn,ms});return n},setInterval(fn){intervals.push(fn)},confirm:()=>true})
 vm.runInContext(source,context)
 return {context,run:x=>vm.runInContext(x,context),root:()=>q('#root').innerHTML,dialog:()=>q('#layer').innerHTML,status:()=>q('#network-status').textContent,issue:()=>q('#issue')?.textContent,intervals,timers,reloads:()=>reloads}
}

const key='tableday-member-page'
test('same-tab refresh restores an allowed page; explicit link or unavailable role beats remembered page',async()=>{
 const s=C.fresh(),member=C.register(s,'mock-tab','合成玩家'),view={...C.view(s,member.user,false),stamp:1,account:{username:'mock',password:true}}
 const fetcher=async(path)=>path==='/api/club'?Response.json(view):Response.json({owner:true,line:false})
 const tab=new Map(),q=boot(fetcher,'',tab);await q.run('hostedStart()')
 q.run('goto(5)');assert.equal(tab.get(key),'5')
 const refreshed=boot(fetcher,'',tab);await refreshed.run('hostedStart()')
 assert.equal(refreshed.run('page'),5)
 const independent=boot(fetcher,'',new Map());await independent.run('hostedStart()')
 assert.equal(independent.run('page'),0)
 const explicit=boot(fetcher,'#page=3',tab);await explicit.run('hostedStart()');assert.equal(explicit.run('page'),3)
 tab.set(key,'4');const invalid=boot(fetcher,'',tab);await invalid.run('hostedStart()');assert.equal(invalid.run('page'),0)
 // Storage contains only a page number, not account identity or token.
 assert.equal(tab.get(key),'0')
})
test('only verified logout creates an ephemeral same-browser message; modal tab reloads then checks actual session',async t=>{
 if(Number(process.versions.node.split('.')[0])<24){t.skip('Node 24 needed');return}
 const DB=await openDatabase(),server=await serve({port:0,env:{DB,ADMIN_KEY:'synthetic-tab-only-20261229'}})
 t.after(async()=>{await new Promise(done=>server.close(done));DB.close()})
 const origin='http://127.0.0.1:'+server.address().port,jar=new Map(),channels=[],messages=[];let offline=false,calls=0
 class Channel{
  constructor(name){this.name=name;channels.push(this)}
  postMessage(data){messages.push(data);for(const other of channels)if(other!==this&&other.name===this.name)other.onmessage?.({data})}
 }
 const fetcher=async(path,opts)=>{
   if(path==='/api/auth/logout'){calls++;if(offline)throw Error('offline')}
   const url=new URL(path,origin);assert.equal(url.origin,origin)
   const headers=new Headers(opts.headers);headers.set('origin',origin)
   if(jar.size)headers.set('cookie',[...jar].map(([n,v])=>n+'='+v).join('; '))
   const res=await fetch(url,{...opts,headers})
   for(const c of res.headers.getSetCookie()){let pair=c.split(';')[0],i=pair.indexOf('='),n=pair.slice(0,i),v=pair.slice(i+1);if(v)jar.set(n,v);else jar.delete(n)}
   return res
 }
 const aTab=new Map(),bTab=new Map(),a=boot(fetcher,'',aTab,Channel)
 a.context.values={key:'synthetic-tab-only-20261229',username:'tabowner',password:'Synthetic-tab-47!',again:'Synthetic-tab-47!'}
 await a.run('(async()=>post("auth/owner",{...values,...await newPassword(values)}))()')
 await a.run('hostedStart()');a.run('goto(2);hostedAccount()');assert.equal(aTab.get(key),'2')
 const b=boot(fetcher,'',bTab,Channel);await b.run('hostedStart()');b.run('goto(3);hostedAccount()');assert.equal(bTab.get(key),'3')
 offline=true;await a.run('guard(()=>action("siteLogout"))')
 assert.equal(calls,1);assert.deepEqual(messages,[]);assert.equal(b.reloads(),0);assert.equal(bTab.get(key),'3')
 assert.match(a.issue(),/尚無法確認已登出/)
 offline=false;await a.run('guard(()=>action("siteLogout"))')
 assert.equal(calls,2);assert.deepEqual(messages,['logout']);assert.equal(b.reloads(),1);assert.equal(bTab.has(key),false);assert.equal(aTab.has(key),false)
 const reloaded=boot(fetcher,'',bTab,Channel);await reloaded.run('hostedStart()')
 assert.match(reloaded.root(),/id="siteLogin"/)
 // A normal login on this tab starts from home, not the old user's page.
 reloaded.context.values={username:'tabowner',password:'Synthetic-tab-47!'}
 await reloaded.run('hostedSubmit("siteLogin",values)');assert.equal(reloaded.run('page'),0)
})
