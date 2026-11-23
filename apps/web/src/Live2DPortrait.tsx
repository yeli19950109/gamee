import { useEffect, useRef, useState } from 'react'
import type { Live2DMotion } from '@galgame/shared'
import type { PortraitControls } from './live2d-renderer'
import { loadCore } from './live2d-core'
import './live2d-portrait.css'

interface Props {
  src: string
  name: string
  fallbackUrl?: string
  motion?: Live2DMotion
  expression?: string
  cueKey?: string
}

export default function Live2DPortrait({ src, name, fallbackUrl, motion, expression, cueKey }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [state, setState] = useState<'loading' | 'ready' | 'error'>('loading')
  const [message, setMessage] = useState('')
  const [attempt, setAttempt] = useState(0)
  const [controls, setControls] = useState<PortraitControls | null>(null)
  const [motionError, setMotionError] = useState('')
  const [expressionError, setExpressionError] = useState('')
  useEffect(() => {
    const controller = new AbortController()
    const view = canvas.current!
    setState('loading')
    setControls(null)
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
      const loaded = await showPortrait(view, src, controller.signal, fail)
      if (!controller.signal.aborted) { setControls(loaded); setState('ready') }
    }
    void load().catch(fail)
    return () => controller.abort()
  }, [src, attempt])

  const group = motion?.group
  const index = motion?.index
  useEffect(() => {
    let current = true
    setMotionError('')
    void controls?.playMotion(group !== undefined && index !== undefined ? { group, index } : undefined)
      .catch(error => { if (current) setMotionError(error instanceof Error ? error.message : '动作加载失败') })
    return () => { current = false }
  }, [controls, group, index, cueKey])

  useEffect(() => {
    let current = true
    setExpressionError('')
    void controls?.setExpression(expression)
      .catch(error => { if (current) setExpressionError(error instanceof Error ? error.message : '表情加载失败') })
    return () => { current = false }
  }, [controls, expression])

  return <div className="live2d-portrait" data-state={state} aria-busy={state === 'loading'}>
    {fallbackUrl && state !== 'ready' && <img className="live2d-fallback" src={fallbackUrl} alt={name}/>}
    <canvas ref={canvas} aria-label={`${name}的 Live2D 立绘`} role="img" hidden={state === 'error'}/>
    {state === 'loading' && <span className="live2d-status" role="status">正在加载 Live2D…</span>}
    {state === 'ready' && (motionError || expressionError) &&
      <span className="live2d-status" role="status">{[motionError, expressionError].filter(Boolean).join(' · ')}</span>}
    {state === 'error' && <div className="live2d-status" role="status">Live2D 加载失败 · {message}
      <button type="button" onClick={() => setAttempt(n => n + 1)}>重试</button>
    </div>}
  </div>
}
