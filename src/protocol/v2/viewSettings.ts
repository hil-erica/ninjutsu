import {preferences,type Settings} from './viewModel'

// Sensor calibration follows the optical frame. Gaze belongs to the operator
// session's robot/environment, even while CameraInfo is missing or switching.
export function preferenceKeys(robot:string,environment='',frame=''){
  return {
    sensor:'ninjutsu.world.v1.'+JSON.stringify([robot,environment,frame]),
    gaze:'ninjutsu.gaze.v1.'+JSON.stringify([robot,environment]),
  }
}
type Keys=ReturnType<typeof preferenceKeys>
function gazeFields({joint,method,mode,speed,empty}:Settings){
  return {joint,method,mode,speed,empty}
}
const fallback=new Map<string,string>()
function read(key:string){
  try{return fallback.get(key)??localStorage.getItem(key)}
  catch{return fallback.get(key)??null}
}
function write(key:string,value:string){
  try{localStorage.setItem(key,value);fallback.delete(key)}
  catch{fallback.set(key,value)}
}
export function saveSettings(keys:Keys,settings:Settings){
  const {joint,method,mode,speed,empty,...sensor}=settings
  write(keys.gaze,JSON.stringify({joint,method,mode,speed,empty}))
  write(keys.sensor,JSON.stringify(sensor))
}
export function settingsReader(){
  let lastSensor:string|null=null,lastGaze:string|null=null,cached:Settings|undefined
  return (keys:Keys)=>{
    const raw=read(keys.sensor)
    let gaze=read(keys.gaze)
    if(cached && raw===lastSensor && gaze===lastGaze)return cached
    const sensor=preferences(raw)
    if(!gaze && raw){
      // Import the first available legacy camera profile only once.
      gaze=JSON.stringify(gazeFields(sensor))
      write(keys.gaze,gaze)
    }
    lastSensor=raw
    lastGaze=gaze
    cached={...sensor,...gazeFields(preferences(gaze))}
    return cached
  }
}
