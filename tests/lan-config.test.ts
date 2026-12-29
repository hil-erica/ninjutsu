import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readLaunch, debugRole} from '../src/config/launch'
import {readPreferences} from '../src/config/preferences'
import {prepare} from '../src/app/prepare'

test('LAN launches use v2, ignore SkyWay credentials and reserve robot launch for loopback', () => {
  const {setup} = readLaunch('?mode=lan&appid=a&apikey=b&robotId=N2H',readPreferences())
  assert.equal(setup.controlProtocol,'v2')
  assert.equal(setup.robotId + setup.appId + setup.apiKey,'')
  assert.equal(debugRole('example.org','#lan-robot?'),undefined)
  assert.equal(debugRole('127.0.0.1','#lan-robot?'),'robot')
  assert.throws(()=>prepare(setup,{id:'skyway',auth:'app-key',label:'',prepare(){throw Error('called')}}),/Invalid LAN/)
  assert.equal(readLaunch('?mode=lan&controlProtocol=v1',readPreferences()).setup.invalidProtocol,true)
})
