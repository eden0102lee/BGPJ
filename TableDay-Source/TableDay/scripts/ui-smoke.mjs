// Browser-only product journey: no persistent database, credentials, or external requests.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {openDatabase,serve} from '../site/dev.mjs'
import './build.mjs'

const require=createRequire(import.meta.url)
let chromium
try{({chromium}=require(process.env.PLAYWRIGHT_MODULE||'playwright'))}
catch{throw Error('Install Playwright first (see site/UI-SMOKE.md).')}
const password='Synthetic_ui-smoke-47!'
const key='synthetic-ui-smoke-only-not-a-real-key'
const title='合成驗收桌遊夜'
const date=new Date(Date.now()+32*3600000).toISOString().slice(0,10)
const options={headless:true,...(process.env.SMOKE_BROWSER?{executablePath:process.env.SMOKE_BROWSER}:{})}
const viewports=[{name:'desktop',width:1440,height:900},{name:'mobile',width:390,height:844}]
const originalFetch=globalThis.fetch
// The in-process production Worker must not contact LINE, D1, or any real service.
globalThis.fetch=async()=>{throw Error('Unexpected server-side network request')}
let stage='',browser

async function journey(viewport){
  const database=await openDatabase()
  let server
  const contexts=[],errors=[]
  const step=(name)=>{stage=viewport.name+' / '+name}
  try{
    server=await serve({port:0,env:{DB:database,ADMIN_KEY:key}})
    const origin='http://127.0.0.1:'+server.address().port
    async function session(){
      const context=await browser.newContext({viewport:{width:viewport.width,height:viewport.height},
        isMobile:viewport.name==='mobile',hasTouch:viewport.name==='mobile',
        deviceScaleFactor:1,locale:'zh-TW',timezoneId:'Asia/Taipei',serviceWorkers:'block'})
      contexts.push(context)
      await context.route('**/*',async route=>{
        if(new URL(route.request().url()).origin===origin)return route.continue()
        errors.push('Unexpected external browser request')
        await route.abort()
      })
      const page=await context.newPage()
      page.setDefaultTimeout(12000)
      page.on('pageerror',error=>errors.push(error.message))
      return page
    }
    const visible=async locator=>await locator.waitFor({state:'visible'})
    const press=async (p,label)=>p.getByRole('button',{name:label,exact:true}).click()
    const field=async(p,id,name,value)=>p.locator('#'+id+' [name="'+name+'"]').fill(value)
    const heading=async(p,name)=>visible(p.getByRole('heading',{name,exact:true}))
    const nav=async(p,name)=>p.getByRole('navigation',{name:'主要選單'}).getByRole('button',{name,exact:true}).click()
    async function layout(p){
      // Whole-page horizontal overflow hides controls on narrow devices.
      const {width,scroll}=await p.evaluate(()=>({width:document.documentElement.clientWidth,scroll:document.documentElement.scrollWidth}))
      assert.ok(scroll<=width+2,`Page overflows viewport: ${scroll}px > ${width}px`)
    }
    async function register(p,id,values){
      for(const [name,value] of Object.entries({...values,password,again:password}))await field(p,id,name,value)
      await p.locator('#'+id+' button.primary').click()
      await visible(p.getByRole('navigation',{name:'主要選單'}))
    }
    const owner=await session()
    step('owner setup from home')
    await owner.goto(origin)
    await heading(owner,'設定屋主帳號');await layout(owner)
    await register(owner,'siteOwner',{key,username:'smokeowner'})
    await heading(owner,'近期活動');await layout(owner)
    step('publish event and share invitation')
    await owner.getByRole('button',{name:'新增活動',exact:true}).first().click()
    await field(owner,'eventform','title',title)
    await field(owner,'eventform','date',date)
    await field(owner,'eventform','cap','8')
    await field(owner,'eventform','fee','100')
    await press(owner,'直接發布活動')
    await visible(owner.getByRole('dialog').getByRole('heading',{name:title,exact:true}))
    await press(owner,'分享活動')
    const invitation=(await owner.locator('#sharetext').inputValue()).split(/\r?\n/).find(line=>line.startsWith(origin+'/#invite='))
    assert.ok(invitation,'A local invitation must be generated via the share UI')
    // A fresh context represents a visitor/member and carries no owner cookies.
    const member=await session()
    step('visitor registration and event signup')
    await member.goto(invitation)
    await heading(member,'加入信義桌遊小屋');await layout(member)
    await register(member,'siteRegister',{name:'合成新玩家',username:'smokeplayer'})
    await visible(member.getByRole('dialog').getByRole('heading',{name:title,exact:true}))
    await press(member,'增加一人')
    assert.equal(await member.locator('#partySize').inputValue(),'2')
    await visible(member.locator('[data-total]').filter({hasText:'$200'}))
    await press(member,'確認參加')
    await visible(member.getByRole('button',{name:'更新報名資料',exact:true}))
    await press(member,'關閉')
    await visible(member.locator('article.event').filter({hasText:title}))
    await layout(member)
    step('member bill')
    await nav(member,'我的帳單')
    await heading(member,'我的帳單')
    const bill=member.locator('section.mybill').filter({hasText:title})
    await visible(bill.getByText('$200',{exact:true}))
    await visible(bill.getByText('待付款',{exact:true}))
    assert.equal(await member.locator('section.mybill').count(),1)
    await layout(member)
    step('public monthly report')
    await nav(member,'收費管理')
    await heading(member,'收費管理')
    await member.locator('#focus').fill(date)
    await visible(member.locator('section.panel .ledgerrow').filter({hasText:title}).filter({hasText:'$200'}))
    await visible(member.getByText('上月盈餘',{exact:true}))
    assert.equal(await member.getByRole('button',{name:'新增支出',exact:true}).count(),0)
    await layout(member)
    assert.deepEqual(errors,[],'Browser must not have uncaught errors or external requests')
    console.log('PASS '+viewport.name+' '+viewport.width+'×'+viewport.height+' — registration, event publication/signup, $200 bill, public report')
  }finally{
    try{await Promise.all(contexts.map(context=>context.close()))}
    finally{try{if(server)await new Promise(resolve=>server.close(resolve))}
      finally{database.close()}}
  }
}
try{
  browser=await chromium.launch(options)
  for(const viewport of viewports){
    try{await journey(viewport)}
    catch(error){process.exitCode=1;console.error('FAIL '+stage+' — '+error.message)}
  }
}finally{
  globalThis.fetch=originalFetch
  if(browser)await browser.close()
}
