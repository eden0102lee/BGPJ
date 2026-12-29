// Runs the production site on this computer with the same Worker code and a SQLite file instead of D1.
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {randomBytes} from 'node:crypto'

const root=fileURLToPath(new URL('..',import.meta.url)),assets=path.join(root,'dist/site/public')
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.txt':'text/plain; charset=utf-8'}

export async function openDatabase(file=':memory:'){
  let DatabaseSync
  try{({DatabaseSync}=await import('node:sqlite'))}catch{throw Error('本機執行正式版需要 Node.js 24 以上，目前為 '+process.version+'。')}
  if(file!==':memory:')fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const db=new DatabaseSync(file)
  db.exec('PRAGMA journal_mode=WAL')
  const size=()=>{const n=q=>Object.values(db.prepare(q).get())[0];return n('PRAGMA page_count')*n('PRAGMA page_size')}
  const execute=(sql,args)=>{
    const q=db.prepare(sql)
    if(q.columns().length)return {results:q.all(...args).map(r=>({...r})),success:true,meta:{changes:0,size_after:size()}}
    return {results:[],success:true,meta:{changes:Number(q.run(...args).changes),size_after:size()}}
  }
  const statement=(sql,args=[])=>({sql,args,
    bind:(...next)=>statement(sql,next),
    all:async()=>execute(sql,args),run:async()=>execute(sql,args),
    first:async key=>{const row=execute(sql,args).results[0]??null;return row&&key?row[key]:row}})
  return {close:()=>db.close(),prepare:sql=>statement(sql),
    async batch(list){
      db.exec('BEGIN IMMEDIATE')
      try{const out=list.map(s=>execute(s.sql,s.args));db.exec('COMMIT');return out}catch(e){db.exec('ROLLBACK');throw e}
    }}
}
export async function serve({port=8790,env}){
  const {default:app}=await import(pathToFileURL(path.join(root,'dist/site/worker.js')))
  const headers=Object.fromEntries(fs.readFileSync(path.join(assets,'_headers'),'utf8').split(/\r?\n/).filter(l=>/^\s+\S+:/.test(l)).map(l=>[l.slice(0,l.indexOf(':')).trim(),l.slice(l.indexOf(':')+1).trim()]))
  delete headers['Strict-Transport-Security']
  const server=http.createServer(async(input,output)=>{
    try{
      const origin='http://'+input.headers.host,own=['127.0.0.1:','localhost:'].map(h=>h+server.address().port)
      if(!own.includes(input.headers.host)){output.writeHead(403);return output.end()}
      const url=new URL(input.url,origin),name={'/':'index.html','/admin':'admin.html'}[url.pathname]||url.pathname.slice(1)
      if(!url.pathname.startsWith('/api/')&&/^[\w.-]+$/.test(name)&&name!=='_headers'&&fs.existsSync(path.join(assets,name))){
        output.writeHead(200,{...headers,'Content-Type':types[path.extname(name)]||'application/octet-stream','Cache-Control':'no-cache'})
        return output.end(fs.readFileSync(path.join(assets,name)))
      }
      const res=await app.fetch(new Request(url,{method:input.method,headers:input.headers,...(['GET','HEAD'].includes(input.method)?{}:{body:input,duplex:'half'})}),env)
      output.writeHead(res.status,{...Object.fromEntries(res.headers),...(res.headers.getSetCookie().length?{'Set-Cookie':res.headers.getSetCookie()}:{})})
      output.end(Buffer.from(await res.arrayBuffer()))
    }catch(e){console.error(e);output.writeHead(500);output.end()}
  })
  await new Promise(done=>server.listen(port,'127.0.0.1',done))
  return server
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  await import('../scripts/build.mjs')
  const DB=await openDatabase(process.env.SITE_DB||path.join(root,'.data/site.sqlite')),keyFile=path.join(root,'.data/site-admin-key.txt')
  let key=process.env.ADMIN_KEY
  if(!key){
    if(!fs.existsSync(keyFile))fs.writeFileSync(keyFile,randomBytes(24).toString('hex'),{mode:0o600})
    key=fs.readFileSync(keyFile,'utf8').trim()
  }
  const port=Number(process.env.PORT||8790)
  await serve({port,env:{...process.env,DB,ADMIN_KEY:key}})
  console.log('正式版本機預覽 http://localhost:'+port+'/')
  if(!process.env.ADMIN_KEY)console.log('第一次設定屋主帳號所需的管理金鑰存放於 .data/site-admin-key.txt')
}
