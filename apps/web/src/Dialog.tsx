import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export default function Dialog({ title, children, close, closeDisabled = false }: { title: string; children: ReactNode; close: () => void; closeDisabled?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="luma-dialog" aria-labelledby={id} closedby={closeDisabled ? 'none' : 'closerequest'} onCancel={event => {
    event.preventDefault()
    if (!closeDisabled) close()
  }} onClick={event => {
    if (!closeDisabled && event.target === ref.current) {
      const box = ref.current!.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close()
    }
  }}>
    <div className="dialog-heading"><h2 id={id}>{title}</h2><button className="icon-control" aria-label="关闭" onClick={close} disabled={closeDisabled}><X size={18}/></button></div>
    {children}
  </dialog>
}
