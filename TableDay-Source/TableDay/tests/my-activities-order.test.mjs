import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'

const hosted=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const portable=(await readFile(new URL('../dist/tableday.html',import.meta.url),'utf8')).match(/<script type="module">([\s\S]*?)<\/script>/)[1]
// 00:30 in Taipei on January 2, while UTC still says January 1.
const time=Date.parse('2027-01-01T16:30:00Z')
class TaipeiClock extends Date {
 constructor(...args){super(...(args.length?args:[time]))}
 static now(){return time}
}
function boot(built){
 const source=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
 assert.notEqual(source,built)
 const nodes=new Map(),values=new Map(),querySelector=k=>{
   if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}})
   return nodes.get(k)
 }
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)}
 const ctx=vm.createContext({Date:TaipeiClock,URL,URLSearchParams,TextDecoder,TextEncoder,location:{hash:'',search:'',origin:'https://qa.example'},crypto:webcrypto,fetch:async()=>{throw Error('no external network')},window:{addEventListener(){}},document:{querySelector,addEventListener(){},body:querySelector('body'),visibilityState:'visible'},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){},confirm:()=>true})
 vm.runInContext(source,ctx)
 const run=x=>vm.runInContext(x,ctx)
 run(`
  const qa=C.fresh(),guest=C.register(qa,'synthetic-guest','合成會員','web'),other=C.register(qa,'synthetic-other','合成他人','web')
  const create=(title,date,start='18:00',end='20:00')=>C.apply(qa,{type:'save',event:{title,date,start,end,cap:3,fee:10000,art:0}},'host',true)
  const add=(code,member=guest.id)=>C.apply(qa,{type:'add',code,member},'host',true)
  const past=Array.from({length:6},(_,i)=>{const code=create('合成過往'+(i+1),C.plus(C.day(),-i-1));add(code);return code})
  const overnight=create('合成跨日正在進行',C.plus(C.day(),-1),'23:00','02:00');add(overnight)
  const next=create('合成今日已報名',C.day());add(next)
  const wait=create('合成明日候補',C.plus(C.day(),1));C.apply(qa,{type:'waitlist',code:wait,extra:1},guest.user,false)
  const cancelled=create('合成本人取消紀錄',C.plus(C.day(),2));add(cancelled);C.apply(qa,{type:'cancelEvent',code:cancelled},'host',true)
  const oldCancelled=create('合成本人舊取消紀錄',C.plus(C.day(),-3),'21:00','22:00');add(oldCancelled);C.apply(qa,{type:'cancelEvent',code:oldCancelled},'host',true)
  const otherCancelled=create('合成他人取消紀錄',C.plus(C.day(),3));add(otherCancelled,other.id);C.apply(qa,{type:'cancelEvent',code:otherCancelled},'host',true)
  const otherNext=create('合成他人未來活動',C.plus(C.day(),4));add(otherNext,other.id)
  db=C.view(qa,guest.user,false);page=0;filter='我的活動';more=false
 `)
 return {run}
}
const cards=html=>[...html.matchAll(/<article\s+class="event"[^>]*>[\s\S]*?<\/article>/g)].map(m=>({html:m[0],title:m[0].match(/<h3>(.*?)<\/h3>/)?.[1]}))
for(const [label,built] of [['hosted',hosted],['portable',portable]])test(label+' My Activities prioritizes Taipei overnight/current bookings and waitlist over six past visits while retaining authorized history',()=>{
 const {run}=boot(built)
 assert.equal(run('C.day()'),'2027-01-02')
 assert.notEqual(run('C.status(db.events.find(e=>e.code===overnight))'),'已結束')
 assert.equal(run('C.status(db.events.find(e=>e.code===past[0]))'),'已結束')
 const first=run('homeList()'),titles=cards(first).map(x=>x.title)
 assert.equal(titles.length,6)
 assert.deepEqual(titles.slice(0,3),['合成跨日正在進行','合成今日已報名','合成明日候補'])
 assert.match(first,/候補中/)
 assert.match(first,/查看更多活動/)
 run('more=true');const all=cards(run('homeList()'))
 assert.equal(all.length,11)
 assert.deepEqual(all.slice(0,3).map(x=>x.title),titles.slice(0,3))
 assert.deepEqual(all.slice(4).map(x=>x.title),['合成過往1','合成過往2','合成本人舊取消紀錄','合成過往3','合成過往4','合成過往5','合成過往6'])
 assert.doesNotMatch(all.find(x=>x.title==='合成本人舊取消紀錄').html,/進行中|data-act=|<button/)
 const cancelled=all[3]
 assert.equal(cancelled.title,'合成本人取消紀錄')
 assert.match(cancelled.html,/已取消/);assert.match(cancelled.html,/取消紀錄/)
 assert.doesNotMatch(cancelled.html,/data-act=|<button/)
 assert.doesNotMatch(run('homeList()'),/合成他人取消紀錄|合成他人未來活動|查看更多活動/)
 // Search retains own history without bringing in someone else's record.
 run('q="取消紀錄";more=false');assert.deepEqual(cards(run('homeList()')).map(x=>x.title),['合成本人取消紀錄','合成本人舊取消紀錄'])
 run('q="";filter="全部"');assert.deepEqual(cards(run('homeList()')).map(x=>x.title),['合成跨日正在進行','合成今日已報名','合成明日候補','合成他人未來活動'])
 run('filter="報名中"');assert.deepEqual(cards(run('homeList()')).map(x=>x.title),['合成跨日正在進行','合成今日已報名','合成明日候補','合成他人未來活動'])
 run('filter="已結束"');assert.deepEqual(cards(run('homeList()')).map(x=>x.title),Array.from({length:6},(_,i)=>'合成過往'+(6-i)))
})
