import {execFileSync} from 'node:child_process'
import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash, X509Certificate} from 'node:crypto'
import {isIPv4} from 'node:net'

// Pin a temporary certificate only in the isolated test browser.
export function certificate(ip='127.0.0.1') {
  if (!isIPv4(ip)) throw Error('Invalid LAN address')
  const dir=mkdtempSync(join(tmpdir(),'ninjutsu-lan-'))
  const cert=join(dir,'test.crt'),key=join(dir,'test.key')
  const git='C:/Program Files/Git/usr/bin/openssl.exe'
  const openssl=existsSync(git)?git:'openssl'
  const env={...process.env}
  if (openssl===git) env.OPENSSL_CONF='C:/Program Files/Git/mingw64/etc/ssl/openssl.cnf'
  execFileSync(openssl,['req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=localhost',
    '-addext','subjectAltName=IP:'+ip+(ip==='127.0.0.1'?',DNS:localhost':''),'-keyout',key,'-out',cert],{env,stdio:'pipe'})
  const spki=new X509Certificate(readFileSync(cert)).publicKey.export({type:'spki',format:'der'})
  const pin=createHash('sha256').update(spki).digest('base64')
  return {cert,key,pin,dispose:()=>rmSync(dir,{recursive:true,force:true})}
}
