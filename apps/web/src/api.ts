export async function api<T>(path: string, method = 'GET', body?: unknown, signal?: AbortSignal): Promise<T> {
  const isForm = body instanceof FormData
  const response = await fetch('/api' + path, {
    method, signal,
    headers: body === undefined || isForm ? undefined : { 'Content-Type': 'application/json' },
    body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
  })
  if (!response.ok) {
    const error = await response.json().catch(() => ({}))
    throw new Error(error.error || error.message || `请求失败（${response.status}）`)
  }
  return response.json()
}
