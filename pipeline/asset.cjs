const id = process.env.ACTIVE_MODULE || '01_chassis_frame'
const powertrain = id === '02_powertrain_tr400'
const front = id === '03_front_end_steering'
if (!front && !powertrain && id !== '01_chassis_frame') throw Error('Unknown module ' + id)
module.exports = {
  id,
  powertrain,
  front,
  work: 'pipeline/dist/' + (powertrain || front ? id + '/' : ''),
  model: 'public/assets/models/' + id + '.glb',
  textures: 'public/assets/textures/' + id + '/',
}
