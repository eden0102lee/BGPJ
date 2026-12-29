import fs from 'node:fs'
import path from 'node:path'
import {createHash} from 'node:crypto'

// The regular server and the LINE assistant both use the same adapter.
// A single process owns a given file. Never use an empty tester ID here.
export function testFile(base, tester) {
  if(!/^U[a-f0-9]{32}$/.test(tester)) throw Error('請填入個人 Your user ID。')
  return base+'.line-test-'+createHash('sha256').update(tester).digest('hex').slice(0,16)+'.json'
}
export function fileStore(file) {
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700})
  const current=()=>fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):null
  return {prepare(){return {
    first:async()=>current(),
    bind(data,revision=0){return {async run(){
      if((current()?.revision||0)!==revision)return {meta:{changes:0}}
      fs.writeFileSync(file+'.tmp',JSON.stringify({revision:revision+1,data}),{mode:0o600})
      fs.renameSync(file+'.tmp',file)
      return {meta:{changes:1}}
    }}}
  }}}
}
