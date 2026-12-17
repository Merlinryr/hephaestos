// Architecture §3. Code reads these; never repeat the literals.
export const DEPTH_FORMAT = 'depth32float' satisfies GPUTextureFormat
export const DEPTH_CLEAR = 0
export const DEPTH_COMPARE = 'greater' satisfies GPUCompareFunction
export const HDR_FORMAT = 'rgba16float' satisfies GPUTextureFormat
// M07 R1, frozen before M06: graph resources `gbuffer.<key>`, attachments in key order. Changes go through the lead.
export const GBUFFER = {
  albedo: 'rgba8unorm', // rgb albedo, a baked AO
  normal: 'rgba16uint', // xy octahedral normal, z roughness, w material id
  velocity: 'rg16float',
} as const satisfies Record<string, GPUTextureFormat>
// shortcut: formats the engine uses so far; extend when a pass declares another (unknown formats count 0 bytes).
export const TEXEL_BYTES: Partial<Record<GPUTextureFormat, number>> = {
  'r8unorm': 1,
  'rg8unorm': 2,
  'rgba8unorm': 4,
  'rgba8unorm-srgb': 4,
  'bgra8unorm': 4,
  'r16float': 2,
  'rg16float': 4,
  'rgba16float': 8,
  'rgba16uint': 8,
  'r32float': 4,
  'r32uint': 4,
  'rg32float': 8,
  'rgba32float': 16,
  'rg11b10ufloat': 4,
  'rgb10a2unorm': 4,
  'depth32float': 4,
}
export const BIND_GROUP = {
  frame: 0,
  pass: 1,
  material: 2,
  draw: 3,
} as const
export const SIM_STEP = 1 / 120

export const label = (pass: string, resource: string): string => `${pass}/${resource}`
