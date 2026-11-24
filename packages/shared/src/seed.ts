import type { Character, Project, Scene } from './index'
import { DEFAULT_TIME_SETTINGS } from './time'

export function createEmptyProject(title: string): Project {
  return {
    id: crypto.randomUUID(), title, synopsis: '', worldview: '', updatedAt: new Date().toISOString(),
    timeSettings: { ...DEFAULT_TIME_SETTINGS }, characters: [], lore: [], scenes: [], play: null,
  }
}

export function createDemoProject(): Project {
  const mio: Character = {
    id: 'mio', name: '星野澪', description: '雾岛车站的守信人。每逢夏末，她都会回到这座早已停运的车站，等一封没有寄件人的信。',
    personality: '温柔寡言，记得每一趟列车的时刻，却总是避开关于去年的问题。',
    firstMessage: '你也在等那班不会来的列车吗？',
    scenario: '雾岛支线停运后，澪受托保管旧值班室里无人领取的信。',
    dialogueExample: '「你记得那天的车次？」澪把信翻过来：「车次我都记得。你问的是哪一天？」',
    portraitPrompt: '银紫色长发，浅紫眼睛，深蓝水手领外套，酒红色丝带。手中握着一封泛黄的信，夕照勾亮发梢。',
    portraitType: 'image', portraitUrl: '/art/mio-standing.webp',
    imageExpressions: [{ id: 'smile', name: '释然的微笑', url: '/art/mio-smile.webp' }],
    looks: [{
      id: 'raincoat', name: '雨后外套', portraitType: 'image', portraitUrl: '/art/mio-raincoat.webp',
      imageExpressions: [{ id: 'smile', name: '释然的微笑', url: '/art/mio-raincoat-smile.webp' }],
    }],
  }
  const keeper: Character = {
    id: 'kirishima-stationmaster', name: '桐生站长', description: '雾岛支线的末任站长，仍每天在交接簿上记下潮汐。',
    personality: '温和，讲起旧物总能记得来历。', firstMessage: '你们来得正好，桌上那盏灯还亮着。',
    portraitType: 'image', portraitUrl: '/art/keeper-standing.webp', portraitPrompt: '戴圆框眼镜的中年站长，深蓝铁路制服，双手捧着交接簿。',
  }
  const scenes: Scene[] = [
    {
      id: 'platform', title: '暮色中的站台', location: '雾岛车站 · 月台',
      summary: '阵雨刚停，空荡的月台上站着一位银发少女。她手里的信封，写着你的名字。',
      visualMode: 'cg', cgUrl: '/art/platform.webp', phaseCgs: { night: '/art/platform-night.webp' }, backgroundUrl: '', backgroundPrompt: '海边小站的黄昏，积水里映着晚霞，提灯初亮。银发少女握着信，回头望向来客。',
      dialogue: [{ speaker: mio.name, characterId: mio.id, text: mio.firstMessage }, { speaker: mio.name, characterId: mio.id, text: '这封信在这里等了整整一个夏天。我想，现在可以把它交给你了。' }],
      choices: [
        { text: '接过她手中的信', targetSceneId: 'archive', effects: [
          { variableId: 'hasLetter', operation: 'set', value: true },
          { variableId: 'mioTrust', operation: 'add', value: 1 },
        ] },
        { text: '问她在等什么人', targetSceneId: 'promise' },
        { text: '沿着铁轨望向海边', targetSceneId: 'coast' },
      ],
    },
    {
      id: 'archive', title: '迟到的邮戳', location: '雾岛车站 · 值班室',
      summary: '你们借值班室的灯拆开信。邮戳上盖着明天的日期，纸页里夹着一张返程车票。',
      visualMode: 'layered', castMode: 'together', castIds: [keeper.id, mio.id],
      initialStaging: [
        { characterId: keeper.id, visible: false, x: 15, y: 98, scale: 0.9, zIndex: 0 },
        { characterId: mio.id, x: 63, y: 100, scale: 0.97, zIndex: 1 },
      ],
      backgroundUrl: '/art/archive.webp', backgroundPrompt: '木制值班室，暮蓝海面映在敞开的窗框，桌上一盏暖黄台灯和一摞旧信。',
      dialogue: [
        { speaker: '旁白', text: '灯光透过薄薄的信纸。你认出那行歪斜的字，是小时候的自己写的。' },
        {
          speaker: keeper.name, characterId: keeper.id, text: '那天是我盖的邮戳。澪说，写信的人总有一天会回来取。',
          performance: [
            { characterId: keeper.id, visible: true, x: 39, y: 100, scale: 1.06, zIndex: 2 },
            { characterId: mio.id, expressionId: 'smile' },
          ],
        },
        {
          speaker: mio.name, characterId: mio.id, text: '你说过，如果有一天忘了这里，就请我替你保管回来的车票。',
          performance: [
            { characterId: keeper.id, visible: false, x: 17, scale: 0.9 },
            { characterId: mio.id, x: 50, scale: 1.04, zIndex: 3 },
          ],
        },
      ],
      choices: [
        { text: '带着车票去海边', targetSceneId: 'coast' },
        { text: '询问当年的约定', targetSceneId: 'promise' },
        { text: '请站长辨认邮戳', targetSceneId: 'postmark-ending', conditions: [
          { variableId: 'hasLetter', operator: 'eq', value: true },
          { variableId: 'mioTrust', operator: 'gte', value: 1 },
        ] },
      ],
    },
    {
      id: 'promise', title: '未说出口的约定', location: '雾岛车站 · 月台',
      summary: '澪将信封翻过来。背面是两个人画下的小灯塔，约好最后一班车开走也不会熄灯。',
      visualMode: 'cg', cgUrl: '/art/platform.webp', phaseCgs: { night: '/art/platform-night.webp' }, backgroundUrl: '', backgroundPrompt: '海边站台的最后一抹晚霞，银发少女低头看着信封背面。',
      dialogue: [{ speaker: mio.name, characterId: mio.id, text: '等一个说好会回来的人。以前他总说，只要灯塔还亮着，就不会找不到路。' }],
      choices: [{ text: '陪她去灯塔', targetSceneId: 'coast' }, { text: '一起拆开那封旧信', targetSceneId: 'archive' }],
    },
    {
      id: 'coast', title: '海风写下的回信', location: '雾岛海岸 · 灯塔',
      summary: '海堤尽头的灯塔亮了起来。潮声送走最后一片晚霞，你知道该从哪里开始写回信了。',
      visualMode: 'layered', castMode: 'speaking', castIds: [keeper.id, mio.id],
      backgroundUrl: '/art/coast.webp', backgroundPrompt: '沿着紫阳花盛开的海堤望向白色灯塔，深蓝海面反射暮色中的杏色霞光。',
      dialogue: [{ speaker: '旁白', performance: [{ characterId: mio.id, lookId: 'raincoat' }], text: '灯塔在最后一缕霞光里亮起来。车票背面空着，刚好够写下一句想说的话。' }, { speaker: keeper.name, characterId: keeper.id, text: '寄回车站就好。下一封信，我也替你们收着。' }, { speaker: mio.name, characterId: mio.id, performance: [{ characterId: mio.id, expressionId: 'smile' }], text: '这一次，换我们寄出一封信吧。' }],
      choices: [{ text: '回值班室写信', targetSceneId: 'archive' }, { text: '和澪走回月台', targetSceneId: 'platform' }],
    },
    {
      id: 'postmark-ending', title: '最后一枚邮戳', location: '雾岛车站 · 值班室',
      summary: '站长认出那枚调快了一天的邮戳。澪把印章递给你，等你为回信选一个日期。',
      visualMode: 'layered', castMode: 'together', castIds: [keeper.id, mio.id],
      backgroundUrl: '/art/archive.webp', backgroundPrompt: '夜里的值班室，旧日戳与回信放在亮着灯的木桌上。',
      dialogue: [
        { speaker: keeper.name, characterId: keeper.id, text: '那天停运，日戳已经调到了第二天。你们寄的这封，是它盖过的最后一封信。' },
        { speaker: mio.name, characterId: mio.id, text: '明天的那一格还空着。要不要把回信寄给明天的我们？',
          performance: [{ characterId: mio.id, expressionId: 'smile' }] },
        { speaker: '旁白', text: '你把日戳往前拨了一格。窗外的潮声里，两封信终于有了一来一回。' },
      ],
      choices: [], ending: { title: '寄往明天' },
    },
  ]
  const first = scenes[0]
  return {
    ...createEmptyProject('雾岛来信'), id: 'kirishima-letters',
    synopsis: '夏末，一封署着你名字的旧信把你带回雾岛。停运的车站、守信的少女，还有一段被潮声掩埋的约定。',
    worldview: '雾岛是一座靠支线铁路与外界往来的海岛。自从末班车停开，旧值班室仍会收到邮戳日期晚一天的信。岛上的人把无法当面说出口的话留在信里。',
    variables: [
      { id: 'hasLetter', name: '已收信', type: 'boolean', initialValue: false },
      { id: 'mioTrust', name: '澪的信任度', type: 'number', initialValue: 0 },
    ],
    characters: [mio, keeper], scenes,
    lore: [
      { id: 'station', title: '雾岛车站', keys: ['车站', '月台', '列车'], content: '雾岛支线在去年夏末停运。月台上的钟仍停在末班车离开的十七点四十六分。', enabled: true },
      { id: 'letters', title: '没有寄件人的信', keys: ['信封', '邮戳', '约定'], content: '旧值班室保存着一摞没有寄件人的信。每一封都夹着车票，邮戳比收到信的日子晚一天。', enabled: true },
    ],
    play: {
      sceneId: first.id, history: [{ sceneId: first.id, title: first.title, location: first.location, dialogue: first.dialogue, input: '', timeMinutes: DEFAULT_TIME_SETTINGS.startMinutes }],
      choices: first.choices, variables: { hasLetter: false, mioTrust: 0 },
    },
  }
}
