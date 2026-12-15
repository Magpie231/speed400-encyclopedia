// Types for the asset pipeline's untyped showroom module (src/shaders/ is read-only here).
declare module '*/shaders/showroom.mjs' {
  import type { Camera, MeshPhysicalMaterial, Object3D, Scene, Texture, WebGLRenderer } from 'three';

  export interface ShowroomController {
    /** Depth of field follows this object; `null` switches it off. */
    focus(part: Object3D | null): void;
    resize(width: number, height: number): void;
    render(deltaSeconds: number): void;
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

declare module '*/shaders/fx/viewerFront.mjs' {
  /** Front-end rig: DRL sweep, LCD fade, needle self-test and fork travel, driven from the store. */
  export function connectFrontEnd(): { update(deltaSeconds: number): void; dispose(): void };
}

declare module '*/shaders/fx/runningGear.mjs' {
  import type { Object3D, Vector3 } from 'three';

  export const driveId: string;
  /** Module 04's rig. `null` until every part it needs is present. */
  export function runningGear(find: (id: string) => Object3D | undefined): {
    /** `distance` rolled at the tyre in metres; `travel` is the suspension fraction 0..1. */
    update(distance: number, travel: number, stroke?: Vector3): void;
    dispose(): void;
  } | null;
}
