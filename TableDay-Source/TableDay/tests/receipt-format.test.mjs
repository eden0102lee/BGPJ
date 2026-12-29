import test from 'node:test'
import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {readFileSync} from 'node:fs'
import vm from 'node:vm'
import {tableDay} from '../dist/test-lib.mjs'
import {receiptRows,syntheticReceiptPdf} from './fixtures/synthetic-receipt.mjs'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const C=tableDay(),R=C.R
const changed=(from,to,rows=receiptRows)=>rows.flatMap(row=>row===from?[...([].concat(to))]:[row])
const load=async(rows)=>R.parse(await R.extract(syntheticReceiptPdf(rows)))

test('synthetic receipt accepts explicit parenthesized discounts, full-width currency and next-row amounts',async()=>{
  let rows=changed('總計 $1,024.00','總計 ＮＴ＄1,024.00')
  rows=changed('外送費優惠 -$10.00','外送費優惠 （ＮＴ＄10.00）',rows)
  rows=changed('會員獎勵 -$35.00',['會員獎勵','(NT $35.00)'],rows)
  const order=await load(rows)
  assert.equal(order.total,102400);assert.equal(order.subtotal,99000)
  assert.deepEqual(order.fees.map(f=>[f.label,f.amount]),[['外送費',1000],['服務費',6900],['外送費優惠',-1000],['會員獎勵',-3500]])
  for(const method of ['equal','ratio'])assert.equal(R.split(order,method).reduce((sum,r)=>sum+r.amount,0),order.total)
})

test('synthetic receipt excludes a clearly labelled post-subtotal savings summary, not actual fees',async()=>{
  const rows=changed('會員獎勵 -$35.00',['會員獎勵 -$35.00','Uber One 優惠和其他獎勵 $45.00'])
  const order=await load(rows)
  assert.equal(order.total,102400);assert.equal(order.fees.length,4)
  assert.equal(order.subtotal+order.fees.reduce((sum,r)=>sum+r.amount,0),order.total)
  await assert.rejects(()=>load(changed('會員獎勵 -$35.00','會員獎勵 $35.00')),/附加費或折扣與實付總計不符/)
})

test('synthetic receipt rejects fractional-cent, bad grouping and ambiguous price rows instead of choosing a value',async()=>{
  for(const rows of [
    changed('1 測試牛肉麵 $200.00','1 測試牛肉麵 $200.000'),
    changed('總計 $1,024.00','總計 $10,24.00'),
    changed('1 測試牛肉麵 $200.00','1 測試牛肉麵 $200.00 $199.00'),
    changed('會員獎勵 -$35.00','會員獎勵 -$-35.00')
  ])await assert.rejects(()=>load(rows),/金額格式|多個金額|多筆金額/)
})

test('directional PDF formatting marks do not change the diner name or payment-page boundary',async()=>{
  let rows=changed('測試甲 (您)','測\u200e試\u202c甲（您）')
  rows=changed('款項','款\u200f項',rows)
  const text=await R.extract(syntheticReceiptPdf(rows))
  assert.doesNotMatch(text,/虛構付款資料|虛構地址/)
  const order=R.parse(text)
  assert.deepEqual(order.items.map(i=>i.name),['測試甲','測試甲','測試乙','測試丙'])
  // Paste text may retain the formatting characters that the PDF engine removes.
  assert.deepEqual(R.parse(rows.join('\n')).items.map(i=>i.name),['測試甲','測試甲','測試乙','測試丙'])
  assert.equal(order.total,102400)
})

test('remembered diner keys normalize only formatting, not spelling or conflicting mappings',()=>{
  const list=[{id:'alias1',name:'測\u200e試\u202c甲',member:'member1',display:'虛構甲'}]
  assert.equal(C.dinerAlias(list,'測試甲')?.member,'member1')
  assert.equal(C.dinerAlias(list,'測試丙'),undefined)
  assert.deepEqual(C.suggestedMembers('Ａ\u200f 測試',[{name:'A測試',id:'m1'},{name:'AB測試',id:'m2'}]).map(m=>m.id),['m1'])
  const conflicting=[...list,{id:'alias2',name:'測試甲',member:'member2',display:'虛構乙'}]
  assert.equal(C.dinerAlias(conflicting,'測試甲'),undefined)
  assert.equal(C.dinerAliasAmbiguous(conflicting,'測試甲'),true)
})

test('alias lookup and explicit correction never rewrite already-linked or confirmed bills',()=>{
  const s=C.seedProfiles(C.fresh()),owner=a=>C.apply(s,a)
  const a=s.members[0],b=s.members[1],oldName='Ａ\u200e 小測'
  const first=owner({type:'manual',order:{date:C.day(),shop:'虛構手動甲',fees:[],items:[{name:oldName,label:'餐',qty:1,amount:10000}]}})
  owner({type:'linkFood',orderId:first,name:oldName,member:a.id,remember:true})
  owner({type:'foodPaid',orderId:first,name:oldName,on:true})
  const confirmed=structuredClone(s.orders.find(o=>o.id===first))
  const next=owner({type:'manual',order:{date:C.day(),shop:'虛構手動乙',fees:[],items:[{name:'A小測',label:'餐',qty:1,amount:12000}]}})
  const aliases=()=>C.view(s,'host',true).dinerAliases
  assert.equal(C.dinerAlias(aliases(),'A小測')?.member,a.id)
  // An explicit manual correction of the remembered alias applies prospectively.
  owner({type:'linkFood',orderId:next,name:'A小測',member:b.id,remember:true})
  assert.equal(C.dinerAlias(aliases(),oldName)?.member,b.id)
  assert.deepEqual(s.orders.find(o=>o.id===first),confirmed)
  assert.ok(C.bills(s,a).some(r=>r.order===first&&r.paid))
  assert.equal(C.bills(s,b).find(r=>r.order===next).amount,12000)
})


test('import and manual mapping UI never preselects a conflicting remembered alias',()=>{
  const html=readFileSync('dist/tableday.html','utf8'),content=html.match(/<script type="module">([\s\S]*?)<\/script>/)[1]
  const nodes=new Map(),values=new Map()
  const querySelector=k=>{if(!nodes.has(k))nodes.set(k,{value:'',innerHTML:'',classList:{add(){},remove(){}},dataset:{},focus(){},querySelector,scrollIntoView(){}});return nodes.get(k)}
  const storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)}
  const ctx=vm.createContext({console,URL,URLSearchParams,TextDecoder,TextEncoder,location:{hash:''},crypto:webcrypto,window:{addEventListener(){}},document:{querySelector,addEventListener(){},body:querySelector('body')},localStorage:storage,sessionStorage:storage,structuredClone,scrollTo(){},clearTimeout(){},setTimeout(){},setInterval(){}})
  vm.runInContext(content,ctx)
  const exec=s=>vm.runInContext(s,ctx)
  const fixture={id:'fixture-order',shop:'虛構店家',date:C.day(),items:[{name:'測試甲',label:'餐',qty:1,amount:10000}],fees:[],total:10000,subtotal:10000,method:'equal',paid:[],links:[]}
  exec('db.orders=['+JSON.stringify(fixture)+'];db.contacts=[{name:"測試甲",id:"member1"},{name:"測試乙",id:"member2"}];db.dinerAliases=[{name:"測\\u200e試甲",member:"member1"},{name:"測試甲",member:"member2"}];matchDiners(db.orders[0])')
  const panel=()=>querySelector('#layer').innerHTML
  assert.match(panel(),/已記住的配對有衝突，請核對編號/)
  assert.doesNotMatch(panel(),/value="member[12]" selected/)
  exec("linkForm('foodLink','fixture-order',0)")
  assert.match(panel(),/已記住的配對有衝突，請核對編號/)
  assert.doesNotMatch(panel(),/value="member[12]" selected/)
  exec('openImport()')
  assert.match(panel(),/改用手動新增外送單/)
  assert.match(panel(),/data-act="manual"/)
})
