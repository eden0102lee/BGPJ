import fs from 'node:fs'
import path from 'node:path'
import {fileURLToPath} from 'node:url'
const root=fileURLToPath(new URL('..',import.meta.url))
const read=p=>fs.readFileSync(path.join(root,p),'utf8')
const write=(p,v)=>fs.writeFileSync(path.join(root,p),v)
for(const sub of ['dist/server','dist/.openai/drizzle'])fs.mkdirSync(path.join(root,sub),{recursive:true})
for(const p of ['.openai/hosting.json','drizzle/0000_club.sql'])if(fs.existsSync(path.join(root,p)))write(p.startsWith('drizzle/')?'dist/.openai/'+p:'dist/'+p,read(p))
// Mozilla PDF.js 5.6.205 (Apache 2.0). Bundle the prebuilt modules, including
// the in-process worker, for offline operation. No third-party requests or eval.
function embedded(p){
  const input=read('vendor/'+p+'.min.mjs')
  return input.substring(0,input.lastIndexOf('export{')).replaceAll('import.meta.url','"https://local.invalid/pdf.js"')
    .replace(/await import\(\s*\/\*webpackIgnore: true\*\/\s*\/\*@vite-ignore\*\/\s*[\w.]+\)/g,'Promise.reject(new Error("Dynamic modules disabled"))')
}
const pdf=`
let receiptPDF
function loadReceiptPdf(){
  if(receiptPDF)return receiptPDF
  const process=undefined,navigator=globalThis.navigator||{userAgent:"",platform:"",language:"zh-TW"},DOMMatrix=globalThis.DOMMatrix||class {constructor(){this.a=this.d=1;this.b=this.c=this.e=this.f=0}}
  ;(function(){
  ${embedded('pdf.worker')}
  })()
  ;(function(){
  ${embedded('pdf')}
  })()
  return receiptPDF=globalThis.pdfjsLib
}`
const shared=read('receipt.js')+'\n'+read('core.js')
const extra=read('client/art.js')+'\n'+read('client/report.js')+'\n'+read('client/app.js')
const base=read('client/index.html').replace('/*STYLE*/',()=>read('client/style.css'))
const esc=s=>s.replace(/<\/script/gi,'<\\/script')
const version=JSON.parse(read('package.json')).version
const offline=base.replace('/*APP*/',()=>esc('const OFFLINE=true,HOSTED=false;\nconst APP_VERSION='+JSON.stringify(version)+';\n'+pdf+'\n'+shared+'\n'+extra))
write('dist/tableday.html',offline.replace('</body>','<!--\n'+read('vendor/LICENSE').replaceAll('--','—')+'\n--></body>'))
write('TableDay.html',read('dist/tableday.html'))
const shell=base.replace('/*APP*/',()=>esc('const OFFLINE=false,HOSTED=false;\n'+shared+'\n'+extra)).replace('<!--SCRIPT-->','')
const loader=`function pdfBrowser(){${pdf}\nreturn loadReceiptPdf}\n`
write('dist/server/index.js',loader+'const loadReceiptPdf=pdfBrowser();\n'+shared+'\nconst SHELL='+JSON.stringify(shell)+';\n'+read('worker/line.js')+'\n'+read('worker/index.js'))
write('dist/test-lib.mjs',pdf+'\n'+shared+'\nexport {tableDay,receiptTools};')

// Production site: static pages plus one Worker module. See site/README.md.
fs.mkdirSync(path.join(root,'dist/site/public'),{recursive:true})
const page=p=>write('dist/site/public/'+p,read('site/client/'+p))
for(const p of ['index.html','admin.html','_headers'])page(p)
write('dist/site/public/site.css',read('client/style.css')+'\n'+read('site/client/site.css'))
const front='const OFFLINE=false,HOSTED=true;\n'+shared+'\n'+read('client/art.js')+'\n'+read('site/client/api.js')+'\n'
write('dist/site/public/app.js',front+read('site/client/auth.js')+'\n'+read('client/report.js')+'\n'+read('client/app.js'))
write('dist/site/public/admin.js',front+read('site/client/admin.js'))
write('dist/site/public/pdf.js',pdf+'\nexport default loadReceiptPdf')
write('dist/site/public/pdf-license.txt',read('vendor/LICENSE'))
const schema=read('site/schema.sql').replace(/^--.*$/gm,'').split(/;\s*$/m).map(q=>q.trim()).filter(Boolean)
write('dist/site/worker.js','function loadReceiptPdf(){throw Error("PDF is parsed in the browser")}\nconst SCHEMA='+JSON.stringify(schema)+';\n'+shared+'\n'+read('worker/line.js')+'\n'+read('site/store.js')+'\n'+read('site/worker.js'))
console.log('Built website, portable HTML and production site')
