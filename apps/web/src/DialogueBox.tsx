import { useMemo, useState, type CSSProperties, type ReactNode } from 'react'
import { validateDialogueBoxBackground, type DialogueBoxBackground, type DialogueBoxStyle } from '@galgame/shared'

type Props = {
  appearance: DialogueBoxStyle
  speaker: string
  text: string
  lineKey?: string
  headerTools?: ReactNode
  children?: ReactNode
}

const fonts = {
  serif: 'var(--vn-serif)',
  sans: 'Inter, "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
  mono: 'var(--vn-mono)',
}

function imageSource(background?: DialogueBoxBackground | null) {
  try {
    const value = validateDialogueBoxBackground(background)
    if (value && background?.type === 'svg') return 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(value)
    return value
  } catch { return undefined } // The studio preview also renders partially typed markup.
}

export default function DialogueBox({ appearance, speaker, text, lineKey, headerTools, children }: Props) {
  const source = useMemo(() => imageSource(appearance.background), [appearance.background])
  const [failedSource, setFailedSource] = useState<string>()
  const image = source !== failedSource ? source : undefined
  const variables = {
    '--box-bg': appearance.backgroundColor,
    '--box-text': appearance.textColor,
    '--box-name': appearance.nameColor,
    '--box-font': appearance.fontFamily && fonts[appearance.fontFamily],
    '--box-font-size': appearance.fontSize === undefined ? undefined : appearance.fontSize + 'px',
    borderColor: appearance.borderColor,
    borderRadius: appearance.borderRadius,
  } as CSSProperties
  return <div className="vn-textbox" style={variables} data-art={image ? 'custom' : undefined}>
    <div className="vn-textbox-surface" aria-hidden="true" style={{ opacity: appearance.opacity }}>
      {source && <img key={source} className="vn-textbox-art" src={source} alt=""
        style={{ display: image ? undefined : 'none', objectFit: appearance.imageFit === 'stretch' ? 'fill' : appearance.imageFit ?? 'cover' }}
        onLoad={() => setFailedSource(undefined)} onError={() => setFailedSource(source)}/>}
    </div>
    <header className="vn-textbox-header">
      <div className="vn-speaker"><span aria-hidden="true"/>{speaker || '旁白'}</div>
      {headerTools}
    </header>
    <p className="vn-dialogue" aria-live="polite" aria-atomic="true" key={lineKey}>{text}</p>
    {children && <footer className="vn-reader-tools">{children}</footer>}
  </div>
}
