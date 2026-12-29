// Discover test modules without relying on shell glob expansion (Windows/Node 18+).
import {readdirSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import path from 'node:path'

const root=fileURLToPath(new URL('..',import.meta.url))
const tests=readdirSync(path.join(root,'tests'),{withFileTypes:true})
  .filter(entry=>entry.isFile()&&entry.name.endsWith('.test.mjs'))
  .map(entry=>path.join('tests',entry.name)).sort()
if(!tests.length)throw Error('No test modules found in tests/')
const run=spawnSync(process.execPath,['--test',...process.argv.slice(2),...tests],{cwd:root,stdio:'inherit'})
if(run.error)throw run.error
process.exitCode=run.status??1
