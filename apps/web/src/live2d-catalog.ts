import { parseLive2DCatalog, type Live2DCatalog } from '@galgame/shared'

export async function readLive2DCatalog(modelUrl: string, signal?: AbortSignal): Promise<Live2DCatalog> {
  const response = await fetch(modelUrl, { signal })
  if (!response.ok) throw new Error(`模型入口返回 HTTP ${response.status}`)
  return parseLive2DCatalog(await response.json())
}
