import {randomBytes} from 'node:crypto'
import {execFileSync,spawn} from 'node:child_process'
import {existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {resolve,join,dirname} from 'node:path'
import {fileURLToPath} from 'node:url'
import {once} from 'node:events'
import {robotSite,startServer} from '../../server/signaling/server.mjs'

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..')
process.chdir(root)
const [action,host='127.0.0.1',room='reception']=process.argv.slice(2)
const file='lan.private.json'
const stopFile='lan.stop'
const state='lan.running'
function initialize(){
  if (!/^[a-zA-Z0-9.-]+$/.test(host) || !/^[A-Za-z0-9_][A-Za-z0-9_.:-]{0,95}$/.test(room))
    throw Error('Expected an IPv4 address or DNS name and a valid v2 Room name')
  const origin='https://'+host+':8443'
  const robot={user:'robot',robotId:'N2H',token:randomBytes(32).toString('base64url')}
  const config={
    server:{host,port:8443,origins:[origin],robotOrigins:['http://127.0.0.1:4196'],
      cert:'lan.cert.pem',key:'lan.key.pem',rooms:[{id:room,key:'',robots:[robot]}]},
    robot:{...robot,room,port:4196,server:'wss://'+host+':8443/lan/v1',controlUrl:'wss://127.0.0.1:8000/v2/control',
      cameraIds:'front',streaming:false},
  }
  writeFileSync(file,JSON.stringify(config,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log('Created',file,'(private). Install the TLS certificate and key before starting.')
}
function unityWindow(){
  const command=[
    "$p=@(Get-Process -Name MiracleHuman -ErrorAction Stop | Where-Object { $_.MainWindowTitle -ceq 'MiracleHuman' })",
    "if ($p.Count -ne 1 -or $p[0].MainWindowHandle -eq 0) { exit 1 }",
    '$p[0].MainWindowHandle.ToInt64()',
  ].join('; ')
  return execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',command],
    {encoding:'utf8',windowsHide:true}).trim()
}
function openRobot(url){
  const exe=[process.env.PROGRAMFILES,process.env['PROGRAMFILES(X86)'],process.env.LOCALAPPDATA]
    .filter(Boolean).map(p=>join(p,'Google/Chrome/Application/chrome.exe')).find(p=>existsSync(p))
  if (!exe) throw Error('Install Chrome on the robot PC')
  spawn(exe,['--new-window',url],{detached:true,stdio:'ignore'}).unref()
}
async function start(){
  const cfg=JSON.parse(readFileSync(file,'utf8'))
  if (existsSync(state)) throw Error('Already running or stale lan.running. Check the previous process first.')
  if (existsSync(stopFile)) unlinkSync(stopFile)
  writeFileSync(state,String(process.pid),{flag:'wx'})
  let live,local
  function close(){
    local?.server.close()
    live?.hub.stop()
    live?.server.close()
    process.exit(0)
  }
  process.on('exit',()=>{
    if (existsSync(state) && readFileSync(state,'utf8')===String(process.pid)) unlinkSync(state)
  })
  process.on('SIGINT',close)
  process.on('SIGTERM',close)
  if (action!=='robot'){
    live=startServer(cfg.server)
    await once(live.server,'listening')
    console.log('Operator URL:',cfg.server.origins[0]+'/')
  }
  if (action!=='server'){
    if (action==='unity') cfg.robot.unityWindowId=unityWindow()
    local=robotSite(cfg.robot)
    await once(local.server,'listening')
    openRobot(local.url)
    console.log('Confirm the media source and press Ready in Chrome.')
  }
  console.log('Close the robot tab before stopping. Press Ctrl+C or run stop-lan.bat.')
  setInterval(()=>{if (existsSync(stopFile)) close()},500)
}

try {
  if(action==='init') initialize()
  else if(action==='stop'){
    if(existsSync(state))writeFileSync(stopFile,'stop')
  } else if(['both','robot','server','unity'].includes(action)) await start()
  else throw Error('Use init, both, unity, server, robot or stop')
} catch(e) {
  // Never print the contents of malformed private settings or a launch ticket.
  console.error('LAN startup failed:', e instanceof SyntaxError?'Invalid lan.private.json':e.code||e.message)
  process.exit(1)
}
