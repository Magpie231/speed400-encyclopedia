// Types for the asset pipeline's untyped showroom module (src/shaders/ is read-only here).
declare module '*/shaders/showroom.mjs' {
  import type { Camera, MeshPhysicalMaterial, Object3D, Scene, Texture, WebGLRenderer } from 'three';

  export interface ShowroomController {
    /** Depth of field follows this object; `null` switches it off. */
    focus(part: Object3D | null): void;
    resize(width: number, height: number): void;
    /** `speed` is the drivetrain's fraction of full spin (0..1); 1 is 0.85 m/s at the tyre. */
    render(deltaSeconds: number, speed?: number): void;
    dispose(): void;
  }

  export function showroom(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: Camera,
    url?: string,
  ): Promise<ShowroomController>;

  export function finish(kind: string, normalMap?: Texture | null): MeshPhysicalMaterial;
}
