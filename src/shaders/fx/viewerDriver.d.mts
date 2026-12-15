import type { Color, Material, MeshStandardMaterial } from 'three'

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

export function createViewerDriver(now?: () => number): {
  capture(material: Material): VisualRecord | null
  apply(record: VisualRecord, glow: number, ghost: number, accent: Color): void
  restore(record: VisualRecord): void
}
