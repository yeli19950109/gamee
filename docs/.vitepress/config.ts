import { defineConfig } from 'vitepress'

export default defineConfig({
  lang: 'zh-CN',
  title: '星幕使用手册',
  description: '在星幕中创作与游玩 GalGame，编排角色、场景、AI 剧情和分支。',
  head: [['link', { rel: 'icon', type: 'image/svg+xml', href: '/luma.svg' }]],
  themeConfig: {
    logo: '/luma.svg',
    nav: [
      { text: '快速开始', link: '/guide/getting-started' },
      { text: '创作指南', link: '/guide/studio' },
      { text: '游玩指南', link: '/guide/play' },
      { text: '开发参考', link: '/guide/development' },
    ],
    sidebar: [
      { text: '入门', items: [{ text: '快速开始', link: '/guide/getting-started' }] },
      { text: '创作', items: [
        { text: '工作台与剧情分支', link: '/guide/studio' },
        { text: '剧情变量、条件分支与结局', link: '/guide/story-rules' },
        { text: '作者用的剧情路线图', link: '/guide/story-map' },
        { text: '舞台演出与对白框', link: '/guide/staging' },
        { text: '模型与生图服务', link: '/guide/models' },
      ] },
      { text: '游玩', items: [
        { text: '对白、行动与游戏时间', link: '/guide/play' },
        { text: '存档与分支回溯', link: '/guide/branches' },
        { text: '主角的手机', link: '/guide/phone' },
      ] },
      { text: '开发', items: [{ text: '运行、数据与备份', link: '/guide/development' }] },
    ],
    outline: { label: '本页目录', level: [2, 3] },
    docFooter: { prev: '上一页', next: '下一页' },
    sidebarMenuLabel: '目录',
    returnToTopLabel: '返回顶部',
    skipToContentLabel: '跳到正文',
    navMenuLabel: '主导航',
    mobileMenuLabel: '导航菜单',
    extraMenuLabel: '更多选项',
    darkModeSwitchLabel: '外观',
    lightModeSwitchTitle: '切换到浅色模式',
    darkModeSwitchTitle: '切换到深色模式',
    notFound: { title: '找不到这页手册', quote: '可以返回首页，或搜索要查找的功能。', linkText: '回到手册首页', linkLabel: '回到手册首页' },
    search: {
      provider: 'local',
      options: {
        translations: {
          button: { buttonText: '搜索手册', buttonAriaLabel: '搜索手册' },
          modal: {
            displayDetails: '显示段落摘要', resetButtonTitle: '清除搜索', backButtonTitle: '返回',
            noResultsText: '没有找到相关页面',
            footer: { selectText: '打开', selectKeyAriaLabel: '回车', navigateText: '切换结果',
              navigateUpKeyAriaLabel: '向上', navigateDownKeyAriaLabel: '向下', closeText: '关闭', closeKeyAriaLabel: '退出' },
          },
        },
      },
    },
  },
})
