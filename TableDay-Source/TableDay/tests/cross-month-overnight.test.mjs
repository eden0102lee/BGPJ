import test from 'node:test'
import assert from 'node:assert/strict'
import {webcrypto} from 'node:crypto'
import {tableDay} from '../dist/test-lib.mjs'
if(!globalThis.crypto)globalThis.crypto=webcrypto
const c=tableDay()

// Fixed past dates, saved by the owner, so nothing here depends on today.
const base={title:'跨夜場',cap:4,fee:0,art:0,note:''}
const save=(s,date,start,end,extra={})=>c.apply(s,{type:'save',event:{...base,date,start,end,...extra}})
const eligible=(s,cutoff)=>c.archivable(s,cutoff).events.map(e=>e.code)
// Same effect as the site: closed totals are kept and archived rows leave the daily ledger.
function archive(s,cutoff){
  const old=c.archivable(s,cutoff)
  c.closeMonths(s,old)
  for(const key of ['events','orders','claims','proposals'])s[key]=s[key].filter(x=>!old[key].includes(x))
  s.archivedBefore=cutoff
}
const seatPaid=(s,code)=>{
  c.apply(s,{type:'add',code,name:'客人'})
  c.apply(s,{type:'pay',code,person:s.events.find(e=>e.code===code).people[0].id,state:'paid'})
}

test('an event running past the cutoff stays in the conflict check',()=>{
  const s=c.fresh(),code=save(s,'2024-12-31','22:00','02:00')
  assert.equal(c.ends(s.events[0]),'2025-01-01 02:00')
  assert.deepEqual(eligible(s,'2025-01-01'),[])
  archive(s,'2025-01-01')
  assert.deepEqual(s.events.map(e=>e.code),[code])
  assert.throws(()=>save(s,'2025-01-01','01:00','03:00'),/重疊/)
  save(s,'2025-01-01','02:00','03:00')
  assert.deepEqual(c.during(s.events,'2025-01-01').map(e=>e.start).sort(),['02:00','22:00'])
})

test('ending exactly at the cutoff midnight may archive, any later may not',()=>{
  for(const [date,start,end,done] of [
    ['2024-12-31','22:00','00:00',true],
    ['2024-12-31','00:00','00:00',true],
    ['2024-12-31','22:00','00:10',false],
    ['2024-12-30','22:00','02:00',true]
  ]){
    const s=c.fresh(),code=save(s,date,start,end)
    assert.deepEqual(eligible(s,'2025-01-01'),done?[code]:[],date+' '+start+'–'+end)
  }
  const s=c.fresh();save(s,'2024-12-31','22:00','00:00')
  archive(s,'2025-01-01')
  assert.equal(s.events.length,0)
  save(s,'2025-01-01','00:00','01:00')
})

test('income stays in the starting month, once, before and after the later archive',()=>{
  const s=c.fresh(),code=save(s,'2024-12-31','22:00','02:00',{fee:10000})
  seatPaid(s,code)
  const read=()=>['2024-12','2025-01'].map(month=>{
    const r=c.monthReport(s,month)
    return {income:r.income.map(x=>[x.code,x.date,x.amount]),paid:r.paid,budget:r.budget}
  })
  const expected=[{income:[[code,'2024-12-31',10000]],paid:10000,budget:0},{income:[],paid:0,budget:10000}]
  assert.deepEqual(read(),expected)
  archive(s,'2025-01-01')
  assert.equal(s.events.length,1)
  assert.deepEqual(read(),expected)
  archive(s,'2025-02-01')
  assert.equal(s.events.length,0)
  assert.deepEqual(read(),expected)
})

test('across a month boundary, settlement, cancellation and reopening rules still apply',()=>{
  const s=c.fresh(),member=c.register(s,'u','小測')
  const unpaid=save(s,'2025-01-29','22:00','02:00',{fee:10000})
  c.apply(s,{type:'add',code:unpaid,name:'未繳'})
  const waiting=save(s,'2025-01-30','22:00','02:00',{fee:10000})
  c.apply(s,{type:'add',code:waiting,member:member.id})
  c.apply(s,{type:'claim',ref:s.events[1].people[0].id,method:'現金'},'u',false)
  const paid=save(s,'2025-01-31','22:00','02:00',{fee:10000})
  seatPaid(s,paid)
  // Still running at the February cutoff: not even a settled event may leave.
  assert.deepEqual(eligible(s,'2025-02-01'),[])
  assert.deepEqual(eligible(s,'2025-03-01'),[paid])
  s.reopened['2025-01']=Date.parse('2099-01-01')
  assert.deepEqual(eligible(s,'2025-03-01'),[])
  delete s.reopened['2025-01']
  // A cancelled event occupies no time, so it does not need to wait.
  c.apply(s,{type:'cancelEvent',code:save(s,'2025-02-28','22:00','02:00')})
  assert.deepEqual(eligible(s,'2025-03-01'),[paid,'104'])
  assert.ok(!eligible(s,'2025-03-01').includes(unpaid)&&!eligible(s,'2025-03-01').includes(waiting))
})
