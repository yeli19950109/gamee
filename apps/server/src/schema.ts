import { t } from 'elysia'

const string = t.String()
const source = t.Optional(t.Record(t.String(), t.Unknown()))
const value = t.String({ minLength: 1 })

const portraitType = t.Union([t.Literal('image'), t.Literal('gif'), t.Literal('live2d')])
const motion = t.Object({ group: string, index: t.Integer({ minimum: 0 }) })
const media = {
  portraitUrl: string, gifUrl: t.Optional(string), live2dModelUrl: t.Optional(string),
  imageExpressions: t.Optional(t.Array(t.Object({ id: value, name: value, url: value }))),
  live2dCatalog: t.Optional(t.Object({ motions: t.Array(motion), expressions: t.Array(value) })),
}
export const character = t.Object({
  ...media, portraitType: t.Optional(portraitType),
  looks: t.Optional(t.Array(t.Object({ ...media, id: value, name: value, portraitType }))),
  id: value, name: value, description: string, personality: string, firstMessage: string,
  scenario: t.Optional(string), dialogueExample: t.Optional(string), portraitPrompt: string, source,
})
const placement = {
  visible: t.Optional(t.Boolean()), x: t.Optional(t.Number({ minimum: 0, maximum: 100 })), y: t.Optional(t.Number({ minimum: 0, maximum: 100 })),
  scale: t.Optional(t.Number({ minimum: 0.1, maximum: 3 })), zIndex: t.Optional(t.Integer({ minimum: -20, maximum: 20 })),
}
const performance = t.Optional(t.Array(t.Object({
  ...placement,
  characterId: value, lookId: t.Optional(string), expressionId: t.Optional(string), motion: t.Optional(motion),
})))
export const lore = t.Object({ id: value, title: value, keys: t.Array(string), content: string, enabled: t.Boolean(), source })
const phaseImages = t.Object({ dawn: t.Optional(string), day: t.Optional(string), dusk: t.Optional(string), night: t.Optional(string) })
export const lineSchema = t.Object({ speaker: string, text: string, characterId: t.Optional(string), performance })
export const storyValueSchema = t.Union([t.Boolean(), t.Number()])
export const storyVariableSchema = t.Object({
  id: value, name: value, type: t.Union([t.Literal('number'), t.Literal('boolean')]), initialValue: storyValueSchema,
})
const condition = t.Object({
  variableId: value, operator: t.Union([t.Literal('eq'), t.Literal('ne'), t.Literal('gt'), t.Literal('gte'), t.Literal('lt'), t.Literal('lte')]), value: storyValueSchema,
})
const effect = t.Object({ variableId: value, operation: t.Union([t.Literal('set'), t.Literal('add')]), value: storyValueSchema })
export const choiceSchema = t.Object({
  hideWhenLocked: t.Optional(t.Boolean()),
  text: value, targetSceneId: t.Optional(string), conditions: t.Optional(t.Array(condition)), effects: t.Optional(t.Array(effect)),
})
export const scene = t.Object({
  id: value, title: value, location: string, summary: string, ending: t.Optional(t.Object({ title: value })),
  backgroundPrompt: string, backgroundUrl: string, portraitCharacterId: t.Optional(string),
  phaseBackgrounds: t.Optional(phaseImages), phaseCgs: t.Optional(phaseImages), cgUrl: t.Optional(string),
  visualMode: t.Optional(t.Union([t.Literal('cg'), t.Literal('layered')])),
  castMode: t.Optional(t.Union([t.Literal('together'), t.Literal('speaking')])), castIds: t.Optional(t.Array(value)),
  initialStaging: t.Optional(t.Array(t.Object({ characterId: value, ...placement }))),
  dialogue: t.Array(lineSchema),
  choices: t.Array(choiceSchema),
})

export const itemParams = t.Object({
  id: value, kind: t.Union([t.Literal('characters'), t.Literal('lore'), t.Literal('scenes')]), itemId: value,
})
export const itemBody = t.Object({ item: t.Union([character, lore, scene]) })
export const aiBody = t.Object({
  kind: t.Union([
    t.Literal('character'), t.Literal('lore'), t.Literal('scene'), t.Literal('dialogue'),
    t.Literal('portrait'), t.Literal('background'), t.Literal('plot'), t.Literal('worldview'), t.Literal('dialogueBox'),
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
