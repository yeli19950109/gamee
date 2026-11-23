import { Renderer } from '@pixi/core'
import { TextureCache } from '@pixi/utils'
import { Cubism4ModelSettings, Live2DFactory, Live2DModel } from 'pixi-live2d-display/cubism4'

interface Surface {
  canvas: HTMLCanvasElement
  context: CanvasRenderingContext2D
  model: Live2DModel
  onError: (error: unknown) => void
}

// Cubism 4 keeps shader state per WebGL context. Share one renderer across all
// portraits, then composite each transparent frame into its own DOM canvas.
const surfaces = new Set<Surface>()
const textureUsers = new Map<string, number>()
let renderer: Renderer | undefined
let frame = 0
let previousTime = 0

function sizeRenderer() {
  if (!renderer || !surfaces.size) return
  const width = Math.max(...Array.from(surfaces, item => item.canvas.width))
  const height = Math.max(...Array.from(surfaces, item => item.canvas.height))
  if (width !== renderer.width || height !== renderer.height) renderer.resize(width, height)
}

function draw(surface: Surface, dt: number) {
  const { canvas, context, model } = surface
  model.update(dt)
  renderer!.render(model)
  context.globalCompositeOperation = 'copy'
  context.drawImage(renderer!.view, 0, 0, canvas.width, canvas.height, 0, 0, canvas.width, canvas.height)
}

function tick(now: number) {
  const dt = Math.min(100, now - previousTime)
  previousTime = now
  for (const surface of surfaces) {
    try { draw(surface, dt) }
    catch (error) { surface.onError(error) }
  }
  frame = surfaces.size ? requestAnimationFrame(tick) : 0
}

function layout(surface: Surface) {
  const { canvas, model } = surface
  const ratio = Math.min(window.devicePixelRatio || 1, 2)
  canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio))
  canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio))
  model.scale.set(Math.min(canvas.width / model.internalModel.width, canvas.height / model.internalModel.height))
  model.position.set(canvas.width / 2, canvas.height)
  sizeRenderer()
}

export async function showPortrait(canvas: HTMLCanvasElement, src: string, signal: AbortSignal, onError: (error: unknown) => void) {
  const response = await fetch(src, { signal })
  if (!response.ok) throw new Error(`模型入口返回 HTTP ${response.status}`)
  const manifest: unknown = await response.json()
  if (!Cubism4ModelSettings.isValidJSON(manifest)) throw new Error('请选择有效的 Cubism .model3.json 文件')
  const settings = new Cubism4ModelSettings({ ...manifest, url: response.url })
  const textureURLs = settings.textures.map(path => settings.resolveURL(path))
  const context = canvas.getContext('2d')
  if (!context) throw new Error('浏览器无法创建舞台画布')
  const idleMotionGroup = Object.keys(settings.motions ?? {}).find(group => group.toLowerCase() === 'idle')
  const options = { autoUpdate: false, autoInteract: false, idleMotionGroup, crossOrigin: 'anonymous' }
  const model = new Live2DModel(options)
  const surface = { canvas, context, model, onError }
  let observer: ResizeObserver | undefined
  for (const url of textureURLs) textureUsers.set(url, (textureUsers.get(url) ?? 0) + 1)

  function release() {
    observer?.disconnect()
    surfaces.delete(surface)
    if (model.internalModel) model.destroy()
    // Pixi caches textures by URL; identical models may be active or still loading.
    for (const url of textureURLs) {
      const remaining = textureUsers.get(url)! - 1
      if (remaining) textureUsers.set(url, remaining)
      else { textureUsers.delete(url); TextureCache[url]?.destroy(true) }
    }
    if (!surfaces.size && renderer) {
      cancelAnimationFrame(frame)
      frame = 0
      renderer.destroy(true)
      renderer = undefined
    } else sizeRenderer()
  }

  try {
    await Live2DFactory.setupLive2DModel(model, settings, options)
    signal.throwIfAborted()
    renderer ??= new Renderer({ width: 1, height: 1, backgroundAlpha: 0, antialias: true })
    model.anchor.set(0.5, 1)
    surfaces.add(surface)
    layout(surface)
    draw(surface, 0)
    observer = new ResizeObserver(() => layout(surface))
    observer.observe(canvas)
    if (!frame) {
      previousTime = performance.now()
      frame = requestAnimationFrame(tick)
    }
    signal.addEventListener('abort', release, { once: true })
  } catch (error) {
    release()
    throw error
  }
}
