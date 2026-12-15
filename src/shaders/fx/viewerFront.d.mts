export function connectFrontEnd(): {
  readonly isolated: boolean
  /** Step the rig in seconds. Explicit speed multiplies 0.85 m/s, including independent coast-down. */
  update(deltaSeconds: number, speed?: number): void
  dispose(): void
}
