// Architecture §3. Code reads these; never repeat the literals.
export const DEPTH_FORMAT = 'depth32float' satisfies GPUTextureFormat
export const DEPTH_CLEAR = 0
export const DEPTH_COMPARE = 'greater' satisfies GPUCompareFunction
export const HDR_FORMAT = 'rgba16float' satisfies GPUTextureFormat
export const BIND_GROUP = {
  frame: 0,
  pass: 1,
  material: 2,
  draw: 3,
} as const
export const SIM_STEP = 1 / 120

export const label = (pass: string, resource: string): string => `${pass}/${resource}`
