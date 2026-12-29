import {copyFileSync,cpSync,mkdirSync,readFileSync,writeFileSync,existsSync} from 'node:fs'
import {join,resolve,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
process.chdir(root)
if(process.platform!=='win32') throw Error('Build the Windows bundle on Windows')
const license=process.env.NODE_LICENSE_FILE||join(dirname(process.execPath),'LICENSE')
if(!existsSync(license)||!readFileSync(license,'utf8').includes('Node.js is licensed'))
  throw Error('Set NODE_LICENSE_FILE to the LICENSE for Node.js '+process.version)
const name='ninjutsu-lan-'+new Date().toISOString().replace(/\D/g,'').slice(0,14)
const target=join(root,'artifacts',name)
mkdirSync(target,{recursive:true})
function copy(file,dest=file){
  mkdirSync(dirname(join(target,dest)),{recursive:true})
  copyFileSync(file,join(target,dest))
}
cpSync('dist',join(target,'dist'),{recursive:true,filter:path=>!path.replaceAll('\\','/').startsWith('dist/utils')})
const html=join(target,'dist/kagebunshin.html')
writeFileSync(html,readFileSync(html,'utf8').replace(/<a href="(?:\.\/utils\/|https:\/\/hil-erica\.github\.io\/)[^"]*"[^>]*>[^<]*<\/a>/g,''))
for (const f of ['server/signaling/hub.mjs','server/signaling/server.mjs','scripts/lan/run.mjs']) copy(f)
cpSync('node_modules/ws',join(target,'node_modules/ws'),{recursive:true})
copy(process.execPath,'node.exe')
copy(license,'licenses/Node-'+process.version+'.txt')
copy('docs/lan/01_RUNBOOK.md','README.txt')
copy('docs/THREE_VIEWER.md','THREE_VIEWER.md')
execFileSync('pwsh',['-NoProfile','-NonInteractive','-File',join(root,'scripts/manual/build.ps1'),
  '-OutputPath',join(target,'USER_GUIDE.html')],{windowsHide:true})
for(const lib of ['three','ajv','bootstrap','ws','@skyway-sdk/room','@skyway-sdk/token']){
  const file=['LICENSE','LICENSE.md','LICENSE.txt'].map(f=>join('node_modules',lib,f)).find(f=>existsSync(f))
  if(file)copy(file,'licenses/'+lib.replace('/','-')+'.txt')
}
for (const [file,cmd] of Object.entries({'init-lan':'init','start-lan':'both','start-lan-unity':'unity',
    'start-lan-server':'server','start-lan-robot':'robot','stop-lan':'stop'})){
  const script=['@echo off','cd /d "%~dp0"', '"%~dp0node.exe" scripts\\lan\\run.mjs '+cmd+(cmd==='init'?' %*':''),
    'if errorlevel 1 pause','']
  writeFileSync(join(target,file+'.bat'),script.join('\r\n'),'ascii')
}
execFileSync('pwsh',['-NoProfile','-NonInteractive','-Command',
  'Add-Type -AssemblyName System.IO.Compression.FileSystem; [IO.Compression.ZipFile]::CreateFromDirectory($env:LAN_PACKAGE, $env:LAN_PACKAGE + ".zip")'],
  {windowsHide:true,env:{...process.env,LAN_PACKAGE:target}})
console.log(target+'.zip',createHash('sha256').update(readFileSync(target+'.zip')).digest('hex'))
