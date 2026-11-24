import { generateText } from 'ai'
import { getCurrentMinutes, getGameTime, getPerformanceLines, getSceneCast, getSpeakingCharacterId, resolveStagePlacement, type Character, type PhoneMessage, type PhoneThreadResult, type Project } from '@galgame/shared'
import { languageModel } from './ai'
import { routeVariables } from './ai-story-rules'
import { HttpError } from './errors'
import { phoneSession } from './phone-store'
import type { ServerSettings } from './settings'
import type { StudioStore } from './store'

interface PhoneInput {
  text: string
  sceneId: string
  turnNumber: number
  lineIndex: number
  sessionId?: string
}

function contactThread(project: Project, id: string) {
  const play = project.play
  if (!play?.history.length) throw new HttpError(400, '请先开始试玩，再打开手机')
  const actor = project.characters.find(person => person.id === id)
  if (!actor) throw new HttpError(404, '找不到这位联系人')
  const thread = play.phoneChats?.[id]
  const messages: PhoneMessage[] = Array.isArray(thread) ? thread : []
  return { play, actor, messages }
}

export function readPhoneThread(project: Project, characterId: string): PhoneThreadResult {
  return { characterId, messages: contactThread(project, characterId).messages, updatedAt: project.updatedAt }
}

function phoneContext(project: Project, actor: Character, lineIndex: number) {
  const play = project.play!
  const turn = play.history.at(-1)!
  const scene = project.scenes.find(entry => entry.id === turn.sceneId)!
  const names = new Map<string, string | undefined>()
  for (const person of project.characters) {
    const name = person.name.trim()
    names.set(name, names.has(name) ? undefined : person.id)
  }
  const dialogue = turn.dialogue.slice(0, lineIndex + 1).map(({ speaker, text, characterId }) =>
    ({ speaker, text, characterId: characterId || names.get(speaker.trim()) }))
  const timeline = getPerformanceLines(play, turn, lineIndex)
  const cast = getSceneCast(scene, project.characters)
  const onStage = scene.visualMode !== 'cg' && cast.some(person => person.id === actor.id)
    && (scene.castMode !== 'speaking' || getSpeakingCharacterId(cast, turn.dialogue, lineIndex) === actor.id)
    && resolveStagePlacement(scene, actor.id, timeline.lines, timeline.index).visible
  return {
    contact: { id: actor.id, name: actor.name, description: actor.description, personality: actor.personality, dialogueExample: actor.dialogueExample },
    story: project.title, storyVariables: routeVariables(project),
    // An earlier turn may have been left before its last line was read. Only its arrival and player action are certain.
    journey: play.history.slice(0, -1).map(({ title, location, input }) => ({ title, location, input })),
    current: { title: turn.title, location: turn.location, action: turn.input, time: getGameTime(getCurrentMinutes(project)), dialogue, onStage },
  }
}

function localReply(context: ReturnType<typeof phoneContext>, input: string, messages: PhoneMessage[]) {
  const { contact, current } = context
  const spoken = current.dialogue.findLast(line => line.characterId === contact.id)
  const quiet = /寡言|内向|沉默|少言/.test(contact.personality)
  if (/几点|几时|现在.*时间/.test(input)) return `我这边是 ${current.time.clock}。你也在看时间吗？`
  if (/你在(哪|什么地方)|你的位置/.test(input)) {
    return (current.onStage || current.dialogue.at(-1)?.characterId === contact.id) && current.location ? `我在${current.location}。手机开着，你说。` : '我在手机这头。怎么，想找我聊聊？'
  }
  if (/晚安|再见|回头聊/.test(input)) return quiet ? '嗯。下次再聊。' : '好，下次见面再接着说。'
  if (/谢谢|多谢/.test(input)) return quiet ? '别客气，我看到了。' : '能帮上忙就好。'
  if (spoken && (!messages.length || /刚才|刚刚|你说/.test(input))) return `刚才我说「${spoken.text}」。你想聊的是这件事吗？`
  if (/你好|在吗|早安|早上好/.test(input)) return quiet ? '我在。有什么想说的，慢慢写。' : '在呢。刚看到你的消息，今天过得怎么样？'
  const last = messages.findLast(message => message.role === 'user')
  if (last && /上次|之前|刚问|还记得/.test(input)) return `记得，你上一条说的是「${last.text}」。`
  const subject = input.length > 30 ? input.slice(0, 30) + '…' : input
  return quiet ? `「${subject}」……嗯，我在听。你怎么想？` : `收到。关于「${subject}」，你最在意的是哪一点？`
}

export async function sendPhoneMessage(store: StudioStore, projectId: string, characterId: string, input: PhoneInput, settings: ServerSettings, signal: AbortSignal): Promise<PhoneThreadResult> {
  const text = input.text.trim()
  if (!text) throw new HttpError(400, '请先写一条消息')
  const project = store.read(projectId).project
  const { play, actor, messages } = contactThread(project, characterId)
  const session = phoneSession(play)
  const turn = play.history.at(-1)!
  if (turn.sceneId !== input.sceneId || play.history.length !== input.turnNumber || input.lineIndex > Math.max(0, turn.dialogue.length - 1)
    || (input.sessionId !== undefined && input.sessionId !== session)) throw new HttpError(409, '舞台进度已改变，请重新打开当前对话')
  const timeMinutes = getCurrentMinutes(project)
  const sent: PhoneMessage = { id: crypto.randomUUID(), role: 'user', text, timeMinutes, createdAt: new Date().toISOString() }
  const context = phoneContext(project, actor, input.lineIndex)
  const reply = settings.provider === 'demo' ? localReply(context, text, messages) : (await generateText({
    model: languageModel(settings), abortSignal: signal,
    system: `你是「${actor.name}」，正在通过手机与主角私聊。用角色的口吻写一至三句自然的短信，直接给出消息正文。只回应这条消息，保留彼此私聊的记忆。角色卡是扮演背景，台词示例仅供模仿语气，未在剧情公开的设定和秘密不向玩家透露。玩家已读的剧情用来核对时间与事件，你只知道自己经历过或对方告知的事。不透露秘密、预测后续剧情、替主角行动或推进舞台。\n${JSON.stringify(context)}`,
    messages: [...messages.map(message => ({ role: message.role, content: message.text })), { role: 'user', content: text }],
  })).text.trim()
  signal.throwIfAborted()
  if (!reply) throw new HttpError(502, '角色没有返回消息，请重试')
  const received: PhoneMessage = { id: crypto.randomUUID(), role: 'assistant', text: reply, timeMinutes, createdAt: new Date().toISOString() }

  return store.db.transaction(() => {
    const latest = store.read(projectId).project
    if (!latest.play || phoneSession(latest.play) !== session) throw new HttpError(409, '这条消息所属的试玩已结束')
    const thread = contactThread(latest, characterId).messages
    if (thread.at(-1)?.id !== messages.at(-1)?.id) throw new HttpError(409, '此联系人的对话已更新，请重新发送')
    const updated = [...thread, sent, received]
    store.db.query(`INSERT INTO phone_threads(project_id, session_id, character_id, messages) VALUES (?, ?, ?, ?)
      ON CONFLICT(project_id, session_id, character_id) DO UPDATE SET messages = excluded.messages`)
      .run(projectId, session, characterId, JSON.stringify(updated))
    return { characterId, messages: updated, updatedAt: latest.updatedAt }
  }).immediate()
}
