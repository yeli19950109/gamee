export interface Character {
  id: string
  name: string
  description: string
  personality: string
  firstMessage: string
  scenario?: string
  dialogueExample?: string
  portraitPrompt: string
  portraitUrl: string
  portraitType?: 'image' | 'gif' | 'live2d'
  gifUrl?: string
  live2dModelUrl?: string
  source?: Record<string, unknown>
}

export interface LoreEntry {
  id: string
  title: string
  keys: string[]
  content: string
  enabled: boolean
  source?: Record<string, unknown>
}

export interface Dialogue {
  characterId?: string
  speaker: string
  text: string
}

export interface Choice {
  text: string
  targetSceneId?: string
}

export type GamePhase = 'dawn' | 'day' | 'dusk' | 'night'

export interface Scene {
  id: string
  title: string
  location: string
  summary: string
  backgroundPrompt: string
  backgroundUrl: string
  phaseBackgrounds?: Partial<Record<GamePhase, string>>
  visualMode?: 'cg' | 'layered'
  cgUrl?: string
  phaseCgs?: Partial<Record<GamePhase, string>>
  castIds?: string[]
  castMode?: 'together' | 'speaking'
  portraitCharacterId?: string
  dialogue: Dialogue[]
  choices: Choice[]
}

export interface TimeSettings {
  startMinutes: number
  minutesPerTurn: number
}

export interface Turn {
  sceneId: string
  title: string
  location: string
  dialogue: Dialogue[]
  input: string
  timeMinutes?: number
}

export interface StageMessage {
  role: 'user' | 'assistant'
  text: string
}

export interface PlayState {
  sceneId: string
  history: Turn[]
  directorChat?: StageMessage[]
  choices: Choice[]
}

export interface ProjectSummary {
  id: string
  title: string
  updatedAt: string
}

export interface Project extends ProjectSummary {
  synopsis: string
  timeSettings?: TimeSettings
  worldview: string
  characters: Character[]
  lore: LoreEntry[]
  scenes: Scene[]
  play: PlayState | null
}

export type Provider = 'demo' | 'openai' | 'anthropic' | 'google' | 'compatible'
export interface Settings {
  provider: Provider
  model: string
  baseURL: string
  imageEndpoint: string
  hasApiKey: boolean
}
export type ItemKind = 'characters' | 'lore' | 'scenes'
export type AIKind = 'character' | 'lore' | 'scene' | 'dialogue' | 'portrait' | 'background' | 'plot' | 'worldview'
export interface AIRequest {
  kind: AIKind
  itemId?: string
  instruction: string
}
export interface AgentStep {
  tool: string
  label: string
  changed: boolean
}
export interface AgentResult {
  project: Project
  summary: string
  steps: AgentStep[]
}
export type StagePortrait = Pick<Character, 'id' | 'name' | 'portraitUrl' | 'portraitType' | 'gifUrl' | 'live2dModelUrl'>

export interface StagePreview {
  projectTitle: string
  scene: Scene
  turn: Turn
  choices: Choice[]
  portrait?: Pick<Character, 'id' | 'name' | 'portraitUrl'>
  cast?: StagePortrait[]
}

export type StageChatEvent =
  | { type: 'step'; step: AgentStep; preview?: StagePreview }
  | { type: 'done'; result: AgentResult }
  | { type: 'error'; message: string }

export { getSceneCastIds, getSceneCast, getSpeakingCharacterId } from './cast'
export { DEFAULT_TIME_SETTINGS, getGameTime, getCurrentMinutes, getNextMinutes, restoreGameTime } from './time'
export { createDemoProject, createEmptyProject } from './seed'
