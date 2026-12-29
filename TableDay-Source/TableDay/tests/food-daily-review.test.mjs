import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import vm from 'node:vm'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'

const C=tableDay()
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

for(const [label,built] of [['hosted',hosted],['portable',portable]])test(label+' daily food groups stable member identity, separates unresolved names, and confirms direct payments',async()=>{
 const s=C.fresh(),a=C.register(s,'mock-a','合成同名','web'),b=C.register(s,'mock-b','合成同名','web')
 const add=(shop,name,amount,member)=>{
  const id=C.apply(s,{type:'manual',order:{date:C.day(),shop,items:[{name,label:'合成餐點',qty:1,amount}],fees:[]}})
  if(member)C.apply(s,{type:'linkFood',orderId:id,name,member:member.id})
  return id
 }
 const a1=add('合成店甲','小明',14500,a),a2=add('合成店乙','阿明',5500,a),b1=add('合成店丙','小明',23000,b)
 const c1=add('合成店丁','小明',7000),c2=add('合成店丁','小明',3000)
 const q=boot(built,s)
 q.sync();q.run('goto(3)')
 const rows=()=>JSON.parse(q.run('JSON.stringify(combined())'))
 const expected=[20000,23000,7000,3000].sort((x,y)=>x-y)
 assert.deepEqual(rows().map(r=>r.total).sort((x,y)=>x-y),expected)
 assert.equal(rows().length,4)
 assert.equal(rows().find(r=>r.name.includes(C.ref(a.id))).n,2)
 assert.equal(rows().find(r=>r.name.includes(C.ref(b.id))).n,1)
 assert.equal(rows().filter(r=>r.name.includes('未連結')).length,2)
 assert.notEqual(rows().find(r=>r.name.includes(C.ref(c1))).name,rows().find(r=>r.name.includes(C.ref(c2))).name)
 assert.equal(rows().reduce((n,r)=>n+r.total,0),53000)
 assert.match(q.root(),/4 組/)
 const copy=q.run('dailyBill()')
 for(const id of [a.id,b.id,c1,c2])assert.ok(copy.includes(C.ref(id)))
 assert.match(copy,/合計 \$530/)
 const messages=[]
 let accept=false
 q.context.confirm=text=>{messages.push(text);return accept}
 const act=()=>q.run('action('+JSON.stringify('foodPaid:'+a1+':0')+')')
 await act()
 assert.equal(q.calls.length,0)
 assert.match(messages[0],/標記已收款/)
 assert.match(messages[0],/外送費 \$145/)
 assert.ok(messages[0].includes(C.ref(a.id)))
 assert.match(messages[0],/合成店甲/)
 assert.match(messages[0],/不影響入場費/)
 assert.equal(rows().reduce((n,r)=>n+r.paid,0),0)
 accept=true;await act()
 assert.equal(q.calls.length,1)
 assert.deepEqual(q.calls[0],{type:'foodPaid',orderId:a1,name:'小明',on:true})
 assert.equal(rows().find(r=>r.name.includes(C.ref(a.id))).paid,14500)
 assert.equal(rows().find(r=>r.name.includes(C.ref(b.id))).paid,0)
 assert.deepEqual(C.bills(s,a).map(r=>[r.amount,r.paid]).sort((x,y)=>x[0]-y[0]),[[5500,false],[14500,true]])
 assert.deepEqual(C.bills(s,b).map(r=>[r.amount,r.paid]),[[23000,false]])
 accept=false;await act()
 assert.match(messages[2],/改回未收款/)
 assert.equal(q.calls.length,1)
 accept=true;await act()
 assert.equal(q.calls.length,2)
 assert.equal(rows().reduce((n,r)=>n+r.paid,0),0)
 assert.equal(C.monthReport(s,C.day().slice(0,7)).paid,0)
 q.switchUser(a.user,false)
 await assert.rejects(act(),/只有大師玩家/)
 assert.equal(q.calls.length,2)
})
