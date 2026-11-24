export function packageDownload(body: unknown, filename: string) {
  const safe = filename.replace(/[\\/:*?"<>|\x00-\x1f\x7f]/g, '_').trim()
  const encoded = encodeURIComponent(safe).replace(/['()*]/g, ch => '%' + ch.charCodeAt(0).toString(16))
  const fallback = safe.endsWith('.luma-save.json') ? 'luma-save.luma-save.json' : 'luma-project.luma.json'
  return Response.json(body, { headers: {
    'Content-Disposition': `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`,
    'Cache-Control': 'no-store',
  } })
}
