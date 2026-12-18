import type { Gpu } from '../gpu/device'
import type { Scene } from './scene'
import { GrowBuffer } from '../gpu/resources'
import { createMeshArena } from '../render/geometry/arena'
import { InstanceGpuLayout } from '../wasm/layout.gen'

/** The scene's InstanceGpu table on the GPU, as one storage buffer, and the meshes it draws. The engine restores both and syncs them once per frame. */
export function createSceneGpu(scene: Scene) {
  let grow: GrowBuffer | undefined
  let prior: GrowBuffer | undefined
  let dirty: number[] = []
  let motion = false
  const meshes = createMeshArena()
  return {
    scene,
    meshes,
    enableMotion() { motion = true },
    get motion() { return motion },
    get edited() { return dirty.length > 0 },
    get previous() { return prior?.buffer },
    finishMotion(encoder: GPUCommandEncoder) {
      if (!prior)
        return
      const size = InstanceGpuLayout.size
      for (let k = 0; k < dirty.length; k += 2) {
        const offset = dirty[k]! * size
        encoder.copyBufferToBuffer(grow!.buffer, offset, prior.buffer, offset, dirty[k + 1]! * size)
      }
    },
    /** Replaced on growth and device loss: passes rebuild bind groups when it changes. */
    get buffer(): GPUBuffer {
      if (!grow)
        throw new Error('scene gpu: not restored')
      return grow.buffer
    },
    restore(gpu: Gpu): void {
      prior = undefined
      meshes.restore(gpu)
      grow = new GrowBuffer(gpu, 'scene/instances', scene.capacity * InstanceGpuLayout.size, GPUBufferUsage.STORAGE)
      // A new buffer: every slot goes up.
      for (let i = 0; i < scene.count; i++) scene.store.markGpu(i)
    },
    sync(gpu: Gpu): void {
      scene.update()
      grow!.reserve(scene.capacity * InstanceGpuLayout.size)
      if (motion) {
        prior ??= new GrowBuffer(gpu, 'scene/previous', grow!.buffer.size, GPUBufferUsage.STORAGE)
        prior.reserve(grow!.buffer.size)
      }
      dirty = scene.upload(gpu.device.queue, grow!.buffer)
      meshes.sync(gpu)
    },
  }
}

export type SceneGpu = ReturnType<typeof createSceneGpu>
