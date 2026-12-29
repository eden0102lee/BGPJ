import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'

const C=tableDay()
function fixture(){
 const s=C.fresh(),amy=C.register(s,'mock-amy','合成甲','web'),ben=C.register(s,'mock-ben','合成乙','web')
 const add=(member,tag,offset,extra,foodAmount)=>{
  const date=C.plus(C.day(),offset),code=C.apply(s,{type:'save',event:{date,title:'手動入場'+tag,start:'19:00',end:'22:00',art:0,cap:6,fee:10000,note:''}})
  C.apply(s,{type:'add',code,member:member.id,extra})
  const orderId=C.apply(s,{type:'manual',order:{date:C.day(),shop:'手動外送'+tag,items:[{name:'餐'+tag,label:'合成餐點',qty:1,amount:foodAmount}],fees:[]}})
  C.apply(s,{type:'linkFood',orderId,name:'餐'+tag,member:member.id})
  const items=C.bills(s,member).map(({ref,amount})=>({ref,amount}))
  assert.equal(C.apply(s,{type:'claimMany',items,method:'轉帳',memo:'合成備註'+tag},member.user,false),2)
  const rows=s.claims.filter(c=>c.author===member.id)
  return {date,code,orderId,entry:rows.find(r=>r.kind==='入場費'),food:rows.find(r=>r.kind==='外送費'),batch:rows[0].batch}
 }
 return {s,amy,ben,a:add(amy,'甲',3,0,14500),b:add(ben,'乙',4,1,23000)}
}

const hosted=await readFile(new URL('../dist/site/public/app.js',import.meta.url),'utf8')
const portable=(await readFile(new URL('../dist/tableday.html',import.meta.url),'utf8')).match(/<script type="module">([\s\S]*?)<\/script>/)[1]
function boot(built,s){
 const source=built.replace(/;\(HOSTED\?hostedStart\(\):start\(\)\)\.catch\(problem\)\s*$/,'')
 assert.notEqual(source,built)
 const nodes=new Map(),values=new Map(),calls=[]
 const querySelector=k=>{
   if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}})
   return nodes.get(k)
 }
 const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
 class MockFormData{
   constructor(form){this.fields=form.fields||{}}
   *[Symbol.iterator](){yield* Object.entries(this.fields)}
   getAll(k){return k in this.fields?[this.fields[k]]:[]}
 }
 const context=vm.createContext({console,URL,URLSearchParams,TextDecoder,TextEncoder,FormData:MockFormData,location:{hash:'',search:'',origin:'https://qa.example'},history:{replaceState(){}},crypto:webcrypto,window:{addEventListener(){}},fetch:async()=>{throw Error('manual review should not use a real network')},document:{querySelector,addEventListener(){},body:querySelector('body'),visibilityState:'visible'},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){},confirm:()=>true})
 vm.runInContext(source,context)
 let user='host',admin=true
 const run=x=>vm.runInContext(x,context),sync=()=>run('db=live='+JSON.stringify(C.view(s,user,admin))+';raw=null;render()')
 context.__manualUpdate=async action=>{
   const a=structuredClone(action);calls.push(a)
   const result=C.apply(s,a,user,admin);sync();return result
 }
 run('update=__manualUpdate')
 return {context,run,sync,calls,root:()=>querySelector('#root').innerHTML,dialog:()=>querySelector('#layer').innerHTML,switchUser(u='host',owner=true){user=u;admin=owner;sync()}}
}
function picks(rows,id='approveManyForm'){
 const nodes=new Map(),data=rows.map(({row,checked})=>({value:row.id||row.ref,checked,dataset:{amount:String(row.amount),purpose:row.kind==='入場費'?'entry':'food'}}))
 return {
   dataset:{},fields:{},rows:data,getAttribute:k=>k==='id'?id:null,
   querySelectorAll:k=>k==='[data-pick]'?data:[],
   querySelector(k){if(!nodes.has(k))nodes.set(k,{textContent:'',hidden:false,disabled:false});return nodes.get(k)}
 }
}
const decision=(id,value,reason='')=>({dataset:{},fields:{kind:'claim',id,decision:value,reason},getAttribute:k=>k==='id'?'decisionForm':null})
const pickIds=html=>[...html.matchAll(/data-pick value="([^"]+)"/g)].map(x=>x[1]).sort()

for(const [label,built] of [['hosted',hosted],['portable',portable]])test(label+' manual review filters purposes, starts each owner choice empty, and settles only explicitly picked claims',async()=>{
 const {s,amy,ben,a,b}=fixture(),q=boot(built,s)
 q.switchUser();q.run('reviewPane="money";goto(4)')
 assert.match(q.root(),/待核銷款項/)
 assert.match(q.root(),/2 筆 · \$300/)
 assert.match(q.root(),/2 筆 · \$375/)
 assert.match(q.root(),/4 筆 · \$675/)
 assert.match(q.root(),/手動入場甲/)
 await q.run('action("moneyFilter:food")')
 assert.match(q.root(),/目前顯示 2 筆 · \$375/)
 assert.doesNotMatch(q.root(),/手動入場甲|手動入場乙/)
 assert.match(q.root(),/手動外送甲/)
 await q.run('action("approveMany")')
 assert.deepEqual(pickIds(q.dialog()),[a.food.id,b.food.id].sort())
 assert.doesNotMatch(q.dialog(),/\bchecked\b/)
 assert.match(q.dialog(),/btn primary wide" disabled/)
 assert.equal(q.calls.length,0,'opening and filtering cannot settle claims')
 // A mixed batch is a separate explicit scope. It starts unchecked too.
 await q.run('action('+JSON.stringify('approveMany:'+a.batch)+')')
 assert.deepEqual(pickIds(q.dialog()),[a.entry.id,a.food.id].sort())
 assert.doesNotMatch(q.dialog(),/\bchecked\b/)
 assert.match(q.dialog(),/同批尚待核銷 2 筆/)
 assert.match(q.dialog(),/同批申請不代表每筆均已收款/)
 const form=picks([{row:a.entry,checked:false},{row:a.food,checked:true}])
 q.context.__form=form;q.run('syncPicks(__form)')
 assert.equal(form.querySelector('[data-picked]').textContent,1)
 assert.equal(form.querySelector('[data-pickedtotal]').textContent,'$145')
 assert.equal(form.querySelector('[data-pick-purpose="entry"]').textContent,'0 筆 · $0')
 assert.equal(form.querySelector('[data-pick-purpose="food"]').textContent,'1 筆 · $145')
 assert.equal(form.querySelector('button.primary').disabled,false)
 // Defensive duplicate and empty selection checks must not send an approval.
 form.rows.push({...form.rows[1]})
 q.run('syncPicks(__form)');assert.equal(form.querySelector('button.primary').disabled,true)
 assert.equal(form.querySelector('[data-pick-warning]').hidden,false)
 await assert.rejects(q.run('submit(__form)'),/不能重複選擇/)
 form.rows.pop();form.rows[1].checked=false;q.run('syncPicks(__form)')
 assert.equal(form.querySelector('button.primary').disabled,true)
 await assert.rejects(q.run('submit(__form)'),/請先勾選/)
 assert.equal(q.calls.length,0)
 form.rows[1].checked=true;q.run('syncPicks(__form)')
 await q.run('submit(__form)')
 assert.deepEqual(q.calls[0],{type:'approveClaims',ids:[a.food.id]})
 assert.equal(a.food.state,'approved');assert.equal(a.entry.state,'pending')
 assert.ok(s.orders.find(o=>o.id===a.orderId).paid.includes('餐甲'))
 assert.equal(C.monthReport(s,a.date.slice(0,7)).paid,0,'food is not venue income')
 // Single-claim review shows full purpose, date, member, method and memo.
 await q.run('action('+JSON.stringify('approve:claim:'+a.entry.id)+')')
 assert.match(q.dialog(),/手動入場甲/);assert.match(q.dialog(),/入場費/);assert.ok(q.dialog().includes(a.date))
 assert.match(q.dialog(),/轉帳/);assert.match(q.dialog(),/付款備註：合成備註甲/)
 assert.ok(q.dialog().includes(C.ref(amy.id)))
 q.context.__form=decision(a.entry.id,'approved')
 await q.run('submit(__form)')
 assert.equal(a.entry.state,'approved');assert.equal(C.monthReport(s,a.date.slice(0,7)).paid,10000)
 // Rejection and the member's withdrawal stay manual; no other bill is altered.
 await q.run('action('+JSON.stringify('reject:claim:'+b.food.id)+')')
 assert.match(q.dialog(),/外送費/);assert.match(q.dialog(),/付款備註：合成備註乙/)
 q.context.__form=decision(b.food.id,'rejected','請重新核對合成付款')
 await q.run('submit(__form)')
 assert.equal(b.food.state,'rejected');assert.equal(b.entry.state,'pending')
 q.switchUser(ben.user,false);q.run('goto(5)')
 assert.match(q.root(),/請重新核對合成付款/)
 assert.doesNotMatch(q.root(),/手動入場甲|手動外送甲/)
 await q.run('action('+JSON.stringify('withdraw:claim:'+b.entry.id)+')')
 assert.equal(b.entry.state,'withdrawn');assert.ok(C.bills(s,ben).every(r=>!r.paid&&!r.waiting))
 // Member multi-claim remains available, with its selected costs separated.
 await q.run('action("claimMany")')
 assert.match(q.dialog(),/入場費 <b data-pick-purpose="entry">1 筆 · \$200/)
 assert.match(q.dialog(),/外送費 <b data-pick-purpose="food">1 筆 · \$230/)
 assert.throws(()=>q.run('approveManyForm()'),/只有大師玩家/)
 C.apply(s,{type:'role',id:ben.id,role:'super'});q.switchUser(ben.user,false)
 assert.throws(()=>q.run('approveManyForm()'),/只有大師玩家/)
 assert.throws(()=>q.run('confirmReview("claim",'+JSON.stringify(b.entry.id)+',"approved")'),/只有大師玩家/)
 assert.deepEqual(q.calls.map(x=>x.type),['approveClaims','review','review','review'])
})
