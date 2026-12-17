import type { Gpu } from '../gpu/device'
import type { Scene } from './scene'
import { GrowBuffer } from '../gpu/resources'
import { createMeshArena } from '../render/geometry/arena'
import { InstanceGpuLayout } from '../wasm/layout.gen'

/** The scene's InstanceGpu table on the GPU, as one storage buffer, and the meshes it draws. The engine restores both and syncs them once per frame. */
export function createSceneGpu(scene: Scene) {
  let grow: GrowBuffer | undefined
  const meshes = createMeshArena()
  return {
    scene,
    meshes,
    /** Replaced on growth and device loss: passes rebuild bind groups when it changes. */
    get buffer(): GPUBuffer {
      if (!grow)
        throw new Error('scene gpu: not restored')
      return grow.buffer
    },
    restore(gpu: Gpu): void {
      meshes.restore(gpu)
      grow = new GrowBuffer(gpu, 'scene/instances', scene.capacity * InstanceGpuLayout.size, GPUBufferUsage.STORAGE)
      // A new buffer: every slot goes up.
      for (let i = 0; i < scene.count; i++) scene.store.markGpu(i)
    },
    sync(gpu: Gpu): void {
      scene.update()
      grow!.reserve(scene.capacity * InstanceGpuLayout.size)
      scene.upload(gpu.device.queue, grow!.buffer)
      meshes.sync(gpu)
    },
  }
}

export type SceneGpu = ReturnType<typeof createSceneGpu>
