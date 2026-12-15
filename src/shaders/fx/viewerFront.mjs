// Keep the viewer's TypeScript store out of the standalone Node inspection path.
import { partRegistry, explodeState } from '../../app/partRegistry.ts'
import { getPartVisualDriver } from '../../app/partVisuals.ts'
import { drivetrainState } from '../../app/drivetrain.ts'
import { useShowroom } from '../../store/useShowroom.ts'
import { suspensionState } from '../../app/kinematics.ts'
import { viewerFront } from './frontEnd.mjs'

async function loadRig(module) {
  const response = await fetch(`${import.meta.env.BASE_URL}assets/models/${module}.rig.json`)
  if (!response.ok) throw Error(`HTTP ${response.status}`)
  return response.json()
}

export function connectFrontEnd() {
  const motion = viewerFront(
    { partRegistry, explodeState },
    { useShowroom },
    { suspensionState, drivetrainState },
  )
  const interactions = getPartVisualDriver().connect?.(partRegistry, explodeState, loadRig)
  return {
    get isolated() {
      const state = useShowroom.getState()
      return state.viewMode === 'isolate' && !!state.selectedId
    },
    update(dt, speed) {
      motion.update(dt, speed)
      interactions?.update(useShowroom.getState())
    },
    dispose() {
      interactions?.dispose()
      motion.dispose()
    },
  }
}
