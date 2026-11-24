import type { StoryCondition, StoryEffect, StoryEnding, StoryValue, StoryVariable } from './story-rules'
export type { StoryCondition, StoryEffect, StoryEnding, StoryValue, StoryVariable } from './story-rules'
export { getStoryValues, getChoiceLockReason, applyStoryEffects, getProtectedSceneIds, getPlayEnding } from './story-rules'
import type { DialogueBoxSettings, DialogueBoxStyle } from './dialogue-box'
export type { DialogueBoxBackground, DialogueBoxSettings, DialogueBoxStyle } from './dialogue-box'
export { resolveDialogueBoxStyle, validateDialogueBoxBackground } from './dialogue-box'

export interface PortraitExpression { id: string; name: string; url: string }
export interface Live2DMotion { group: string; index: number }
export interface Live2DCatalog { motions: Live2DMotion[]; expressions: string[] }
export interface PortraitMedia {
  portraitUrl: string
  portraitType?: 'image' | 'gif' | 'live2d'
  gifUrl?: string
  live2dModelUrl?: string
  imageExpressions?: PortraitExpression[]
  live2dCatalog?: Live2DCatalog
}
export interface PortraitLook extends PortraitMedia {
  id: string
  name: string
  portraitType: 'image' | 'gif' | 'live2d'
}
export interface StagePlacement {
  visible?: boolean
  x?: number
  y?: number
  scale?: number
  zIndex?: number
}
export interface StageActorPlacement extends StagePlacement {
  characterId: string
}
export interface PerformanceCue extends StageActorPlacement {
  lookId?: string
  expressionId?: string
  motion?: Live2DMotion
}

export interface Character extends PortraitMedia {
  id: string
  name: string
  description: string
  personality: string
  firstMessage: string
  scenario?: string
  dialogueExample?: string
  portraitPrompt: string
  looks?: PortraitLook[]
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
  performance?: PerformanceCue[]
  characterId?: string
  speaker: string
  text: string
}

export interface Choice {
  hideWhenLocked?: boolean
  conditions?: StoryCondition[]
  effects?: StoryEffect[]
  text: string
  targetSceneId?: string
}

export type GamePhase = 'dawn' | 'day' | 'dusk' | 'night'

export interface Scene {
  ending?: StoryEnding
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
  initialStaging?: StageActorPlacement[]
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
  choiceIndex?: number
  timeMinutes?: number
}

export interface StageMessage {
  role: 'user' | 'assistant'
  text: string
}

export interface SeenCg {
  sceneId: string
  title: string
  location: string
  url: string
  timeMinutes: number
}

export interface PhoneMessage {
  id: string
  role: 'user' | 'assistant'
  text: string
  timeMinutes: number
  createdAt: string
}

export interface PhoneThreadResult {
  characterId: string
  messages: PhoneMessage[]
  updatedAt: string
}

export interface PlayState {
  variables?: Record<string, StoryValue>
  ending?: StoryEnding & { sceneId: string }
  routeAnchorId?: string
  sessionId?: string
  phoneChats?: Record<string, PhoneMessage[]>
  sceneId: string
  history: Turn[]
  directorChat?: StageMessage[]
  seenCgs?: SeenCg[]
  choices: Choice[]
}

export interface RouteNode {
  id: string
  parentId: string | null
  kind: 'decision' | 'manual' | 'tip'
  sceneId: string
  title: string
  location: string
  input: string
  choiceIndex?: number
  turnNumber: number
  lineIndex: number
  timeMinutes: number
  createdAt: string
}

export interface PlaySave {
  id: string
  name: string
  nodeId: string
  createdAt: string
}

export interface PlayArchive {
  nodes: RouteNode[]
  saves: PlaySave[]
  anchorId: string | null
}

export interface PlayRestore {
  project: Project
  lineIndex: number
}

export interface ProjectSummary {
  id: string
  title: string
  updatedAt: string
}

export interface Project extends ProjectSummary {
  variables?: StoryVariable[]
  originId?: string
  synopsis: string
  dialogueBox?: DialogueBoxSettings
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
export type AIKind = 'character' | 'lore' | 'scene' | 'dialogue' | 'portrait' | 'background' | 'plot' | 'worldview' | 'dialogueBox'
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
export type StagePortrait = PortraitMedia & Pick<Character, 'id' | 'name' | 'looks'>

export interface StagePreview {
  projectTitle: string
  ending?: PlayState['ending']
  dialogueBoxStyle?: DialogueBoxStyle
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

export { parseLive2DCatalog } from './live2d-catalog'
export { getSceneCg } from './scene-art'
export { getDefaultStagePlacement, resolveStagePlacement } from './stage-placement'
export { resolvePerformance, hasExpression, hasMotion } from './performance'
export { getSceneCastIds, getSceneCast, getSpeakingCharacterId } from './cast'
export { DEFAULT_TIME_SETTINGS, getGameTime, getCurrentMinutes, getNextMinutes, restoreGameTime } from './time'
export { createDemoProject, createEmptyProject } from './seed'

export { getPerformanceLines, hasPerformanceOptions } from './performance-history'

export type { PackageSnapshot, ProjectPackage, SavePackage } from './project-package'
