import type { GamePhase, Project, TimeSettings } from './index'

export const DEFAULT_TIME_SETTINGS: Readonly<TimeSettings> = { startMinutes: 17 * 60 + 30, minutesPerTurn: 30 }

const periods = [
  { start: 5, end: 8, phase: 'dawn', label: '清晨' },
  { start: 8, end: 17, phase: 'day', label: '白昼' },
  { start: 17, end: 19, phase: 'dusk', label: '黄昏' },
] as const

export function getGameTime(minutes: number): { day: number; clock: string; phase: GamePhase; label: string } {
  const day = Math.floor(minutes / 1440) + 1
  const hour = Math.floor(minutes / 60) % 24
  const clock = String(hour).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0')
  const period = periods.find(({ start, end }) => hour >= start && hour < end)
  return { day, clock, phase: period?.phase ?? 'night', label: period?.label ?? '夜晚' }
}

export function getCurrentMinutes(project: Project) {
  const { startMinutes, minutesPerTurn } = project.timeSettings ?? DEFAULT_TIME_SETTINGS
  const history = project.play?.history ?? []
  for (let index = history.length - 1; index >= 0; index--) {
    const time = history[index]!.timeMinutes
    if (time !== undefined) return time + (history.length - 1 - index) * minutesPerTurn
  }
  return startMinutes + Math.max(0, history.length - 1) * minutesPerTurn
}

export function getNextMinutes(project: Project) {
  return getCurrentMinutes(project) + (project.timeSettings ?? DEFAULT_TIME_SETTINGS).minutesPerTurn
}

/** Materialize timestamps on legacy turns before editing the settings or jumping the clock. */
export function restoreGameTime(project: Project) {
  project.timeSettings ??= { ...DEFAULT_TIME_SETTINGS }
  let next = project.timeSettings.startMinutes
  for (const turn of project.play?.history ?? []) {
    turn.timeMinutes ??= next
    next = turn.timeMinutes + project.timeSettings.minutesPerTurn
  }
}
