import { useCallback, useEffect, useState } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { PhoneThreadResult, Project, ProjectSummary, Settings as ModelSettings } from '@galgame/shared'
import { api } from './api'
import Player from './Player'
import Settings from './Settings'

export default function PlayPage({ projectId }: { projectId?: string }) {
  const [project, setProject] = useState<Project | null>(null)
  const [settings, setSettings] = useState<ModelSettings | null>(null)
  const [openSettings, setOpenSettings] = useState(false)
  const [error, setError] = useState('')
  const updatePhoneChat = useCallback(({ characterId, messages }: PhoneThreadResult, sessionId?: string) => {
    setProject(current => {
      if (!current?.play || current.play.sessionId !== sessionId) return current
      const phoneChats = { ...current.play.phoneChats, [characterId]: messages }
      return { ...current, play: { ...current.play, phoneChats } }
    })
  }, [])
  useEffect(() => {
    const controller = new AbortController()
    const load = async () => {
      let id = projectId
      if (!id) {
        const list = await api<ProjectSummary[]>('/projects', 'GET', undefined, controller.signal)
        id = (list.find(item => item.id === localStorage.getItem('luma-project')) ?? list[0])?.id
        if (!id) throw new Error('请先在工作台创建作品。')
      }
      const [doc, config] = await Promise.all([
        api<Project>('/projects/' + encodeURIComponent(id), 'GET', undefined, controller.signal),
        api<ModelSettings>('/settings', 'GET', undefined, controller.signal),
      ])
      localStorage.setItem('luma-project', id)
      if (!projectId) window.history.replaceState(null, '', '/play/' + encodeURIComponent(id))
      setProject(doc)
      setSettings(config)
    }
    load().catch(err => { if (!controller.signal.aborted) setError(err.message) })
    return () => controller.abort()
  }, [projectId])
  useEffect(() => {
    if (project) document.title = project.title + ' · 星幕'
  }, [project?.title])
  if (!project) return <main className="stage-loading">
    {error ? <><p role="alert">{error}</p><a className="button primary" href="/studio">打开工作台</a></> : <><LoaderCircle size={22} className="spin"/>正在打开舞台…</>}
  </main>
  return <>
    <Player project={project} onProject={setProject} onPhoneChat={updatePhoneChat} model={settings} onOpenSettings={() => setOpenSettings(true)}
      exitHref={'/studio/' + encodeURIComponent(project.id)}/>
    {openSettings && <Settings onClose={() => setOpenSettings(false)} onSaved={setSettings}/>}
  </>
}
