import { t } from 'elysia'

const string = t.String()
const source = t.Optional(t.Record(t.String(), t.Unknown()))
const value = t.String({ minLength: 1 })

const character = t.Object({
  id: value, name: value, description: string, personality: string, firstMessage: string,
  scenario: t.Optional(string), dialogueExample: t.Optional(string), portraitPrompt: string, portraitUrl: string, source,
})
const lore = t.Object({ id: value, title: value, keys: t.Array(string), content: string, enabled: t.Boolean(), source })
const scene = t.Object({
  id: value, title: value, location: string, summary: string,
  backgroundPrompt: string, backgroundUrl: string, portraitCharacterId: t.Optional(string),
  phaseBackgrounds: t.Optional(t.Object({ dawn: t.Optional(string), day: t.Optional(string), dusk: t.Optional(string), night: t.Optional(string) })),
  dialogue: t.Array(t.Object({ speaker: string, text: string })),
  choices: t.Array(t.Object({ text: value, targetSceneId: t.Optional(string) })),
})

export const itemParams = t.Object({
  id: value, kind: t.Union([t.Literal('characters'), t.Literal('lore'), t.Literal('scenes')]), itemId: value,
})
export const itemBody = t.Object({ item: t.Union([character, lore, scene]) })
export const aiBody = t.Object({
  kind: t.Union([
    t.Literal('character'), t.Literal('lore'), t.Literal('scene'), t.Literal('dialogue'),
    t.Literal('portrait'), t.Literal('background'), t.Literal('plot'), t.Literal('worldview'),
  ]), itemId: t.Optional(string), instruction: value,
})
export const settingsBody = t.Object({
  provider: t.Union([
    t.Literal('demo'), t.Literal('openai'), t.Literal('anthropic'),
    t.Literal('google'), t.Literal('compatible'),
  ]),
  model: string, baseURL: string, imageEndpoint: string, apiKey: t.Optional(string),
  hasApiKey: t.Optional(t.Boolean()),
})
