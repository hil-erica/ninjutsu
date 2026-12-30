import test from 'node:test'
import assert from 'node:assert/strict'
import {defaults} from '../src/protocol/v2/viewModel'
import {preferenceKeys,saveSettings,settingsReader} from '../src/protocol/v2/viewSettings'

test('gaze survives camera dropouts across both viewers while intrinsics remain per camera',()=>{
  const front=preferenceKeys('robot','a','front'),none=preferenceKeys('robot','a')
  const read=settingsReader(),readOverlay=settingsReader()
  saveSettings(front,{...defaults,joint:8,angle:70,mode:'head'})
  assert.equal(read(none).joint,8)
  assert.equal(read(none).angle,defaults.angle)
  saveSettings(none,{...read(none),joint:15})
  for(const reader of [read,readOverlay]){
    assert.equal(reader(front).joint,15)
    assert.equal(reader(front).angle,70)
    assert.equal(reader(front).mode,'head')
    assert.equal(reader(preferenceKeys('robot','b','front')).joint,-1)
    assert.equal(reader(preferenceKeys('other','a')).joint,-1)
  }
})
