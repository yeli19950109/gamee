const localCore = '/live2d/live2dcubismcore.min.js'
const hostedCore = 'https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js'
let loading: Promise<void> | undefined

function hasCore() {
  return Boolean((window as Window & { Live2DCubismCore?: { Moc?: unknown } }).Live2DCubismCore?.Moc)
}

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script')
    script.src = src
    script.async = true
    script.onload = () => hasCore() ? resolve() : reject(new Error('Cubism Core 未能初始化'))
    script.onerror = () => { script.remove(); reject(new Error('无法加载 Cubism Core')) }
    document.head.append(script)
  })
}

export function loadCore(): Promise<void> {
  if (hasCore()) return Promise.resolve()
  return loading ??= (async () => {
    // In development Vite can return index.html for a missing public asset.
    const local = await fetch(localCore, { method: 'HEAD' }).catch(() => undefined)
    if (local?.ok && !local.headers.get('content-type')?.includes('text/html')) {
      await loadScript(localCore)
    } else {
      await loadScript(hostedCore)
    }
  })().catch(() => {
    loading = undefined
    throw new Error('无法加载 Cubism Core。可将官方 Core 放在 /live2d/live2dcubismcore.min.js 后重试。')
  })
}
