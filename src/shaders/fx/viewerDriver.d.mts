import type { Color, Material, MeshStandardMaterial, Object3D } from 'three'

interface VisualRecord {
  material: MeshStandardMaterial
  color: Color
  emissive: Color
  opacity: number
  transparent: boolean
  depthWrite: boolean
  rimColor: { value: Color }
  rim: { value: number }
}

interface ViewerPart {
  part: {
    id: string
    subsystem: string
    interacts_with: readonly { target_id: string; relationship: string }[]
  }
  object: Object3D
  compiled: boolean
  pickable: boolean
  materials: VisualRecord[]
}

type Rig = Record<string, { vertices: number; release: [number, number, number][] }>

export function createViewerDriver(now?: () => number): {
  capture(material: Material): VisualRecord | null
  apply(record: VisualRecord, glow: number, ghost: number, accent: Color): void
  restore(record: VisualRecord): void
  connect(
    registry: ReadonlyMap<string, ViewerPart>,
    explode: { amount: number },
    loadRig: (module: string) => Promise<Rig>,
  ): {
    update(state: { selectedId: string | null; photoMode: boolean }): void
    dispose(): void
  }
}
