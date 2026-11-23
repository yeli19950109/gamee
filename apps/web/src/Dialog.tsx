import { useEffect, useId, useRef, type ReactNode } from 'react'
import { X } from 'lucide-react'

export default function Dialog({ title, children, close }: { title: string; children: ReactNode; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  useEffect(() => {
    const dialog = ref.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  return <dialog ref={ref} className="luma-dialog" aria-labelledby={id} onCancel={close} onClick={event => {
    if (event.target === ref.current) {
      const box = ref.current!.getBoundingClientRect()
      if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) close()
    }
  }}>
    <div className="dialog-heading"><h2 id={id}>{title}</h2><button className="icon-control" aria-label="关闭" onClick={close}><X size={18}/></button></div>
    {children}
  </dialog>
}
