// Keep the viewer's TypeScript store out of the standalone Node inspection path.
import { partRegistry, explodeState } from '../../app/partRegistry.ts'
import { useShowroom } from '../../store/useShowroom.ts'
import { suspensionState } from '../../app/kinematics.ts'
import { viewerFront } from './frontEnd.mjs'

export function connectFrontEnd() {
  return viewerFront({ partRegistry, explodeState }, { useShowroom }, { suspensionState })
}
