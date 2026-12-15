const id = process.env.ACTIVE_MODULE || '01_chassis_frame'
const powertrain = id === '02_powertrain_tr400'
if (!powertrain && id !== '01_chassis_frame') throw Error('Unknown module ' + id)
module.exports = {
  id,
  powertrain,
  work: 'pipeline/dist/' + (powertrain ? id + '/' : ''),
  model: 'public/assets/models/' + id + '.glb',
  textures: 'public/assets/textures/' + id + '/',
}
