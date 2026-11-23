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
  speaker: string
  text: string
}

export interface Choice {
  text: string
  targetSceneId?: string
}

export interface Scene {
  id: string
  title: string
  location: string
  summary: string
  backgroundPrompt: string
  backgroundUrl: string
  portraitCharacterId?: string
  dialogue: Dialogue[]
  choices: Choice[]
}

export interface Turn {
  sceneId: string
  title: string
  location: string
  dialogue: Dialogue[]
  input: string
}

export interface PlayState {
  sceneId: string
  history: Turn[]
  choices: Choice[]
}

export interface ProjectSummary {
  id: string
  title: string
  updatedAt: string
}

export interface Project extends ProjectSummary {
  synopsis: string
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
export { createDemoProject, createEmptyProject } from './seed'
