const id = process.env.ACTIVE_MODULE || '01_chassis_frame'
const body = id === '05_bodywork_ergonomics'
const powertrain = id === '02_powertrain_tr400'
const front = id === '03_front_end_steering'
const wheels = id === '04_wheels_brakes_rear'
if (!body && !wheels && !front && !powertrain && id !== '01_chassis_frame')
  throw Error('Unknown module ' + id)
module.exports = {
  id,
  powertrain,
  front,
  wheels,
  body,
  work: 'pipeline/dist/' + (powertrain || front || wheels || body ? id + '/' : ''),
  model: 'public/assets/models/' + id + '.glb',
  textures: 'public/assets/textures/' + id + '/',
}
