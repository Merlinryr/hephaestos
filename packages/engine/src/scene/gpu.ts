import type { Gpu } from '../gpu/device'
import type { Scene } from './scene'
import { GrowBuffer } from '../gpu/resources'
import { InstanceGpuLayout } from '../wasm/layout.gen'

/** The scene's InstanceGpu table on the GPU, as one storage buffer. The engine restores it and syncs it once per frame. */
export function createSceneGpu(scene: Scene) {
  let grow: GrowBuffer | undefined
  return {
    scene,
    /** Replaced on growth and device loss: passes rebuild bind groups when it changes. */
    get buffer(): GPUBuffer {
      if (!grow)
        throw new Error('scene gpu: not restored')
      return grow.buffer
    },
    restore(gpu: Gpu): void {
      grow = new GrowBuffer(gpu, 'scene/instances', scene.capacity * InstanceGpuLayout.size, GPUBufferUsage.STORAGE)
      // A new buffer: every slot goes up.
      for (let i = 0; i < scene.count; i++) scene.store.markGpu(i)
    },
    sync(gpu: Gpu): void {
      scene.update()
      grow!.reserve(scene.capacity * InstanceGpuLayout.size)
      scene.upload(gpu.device.queue, grow!.buffer)
    },
  }
}

export type SceneGpu = ReturnType<typeof createSceneGpu>
