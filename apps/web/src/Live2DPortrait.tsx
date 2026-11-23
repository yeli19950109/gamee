import { useEffect, useRef, useState } from 'react'
import { loadCore } from './live2d-core'
import './live2d-portrait.css'

interface Props {
  src: string
  name: string
  fallbackUrl?: string
}

export default function Live2DPortrait({ src, name, fallbackUrl }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    const controller = new AbortController()
    const view = canvas.current!
    setState('loading')
    function fail(error: unknown) {
      if (controller.signal.aborted) return
      controller.abort()
      setMessage(error instanceof Error ? error.message : '请检查模型入口及关联文件')
      setState('error')
    }
    async function load() {
      await loadCore()
      controller.signal.throwIfAborted()
      const { showPortrait } = await import('./live2d-renderer')
      controller.signal.throwIfAborted()
      await showPortrait(view, src, controller.signal, fail)
      if (!controller.signal.aborted) setState('ready')
    }
    void load().catch(fail)
    return () => controller.abort()
  }, [src, attempt])

  return <div className="live2d-portrait" data-state={state} aria-busy={state === 'loading'}>
    {fallbackUrl && state !== 'ready' && <img className="live2d-fallback" src={fallbackUrl} alt={name}/>}
    <canvas ref={canvas} aria-label={`${name}的 Live2D 立绘`} role="img" hidden={state === 'error'}/>
    {state === 'loading' && <span className="live2d-status" role="status">正在加载 Live2D…</span>}
    {state === 'error' && <div className="live2d-status" role="status">Live2D 加载失败 · {message}
      <button type="button" onClick={() => setAttempt(n => n + 1)}>重试</button>
    </div>}
  </div>
}
