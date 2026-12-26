import { useLayoutEffect, useId, useRef, type ButtonHTMLAttributes, type ReactNode } from 'react'
import { X, type LucideIcon } from 'lucide-react'

export const digits = (n: number, places = 4) => String(n).padStart(places, '0')
export const format = (n: number) => n.toLocaleString('en-US')
export function message(error: unknown) { return error instanceof Error ? error.message : String(error) }

export function Sigil({ size = 42 }: { size?: number }) {
  return <svg width={size} height={size} aria-hidden="true" viewBox="0 0 50 50" className="brand-mark" fill="none" stroke="currentColor">
    <circle cx="25" cy="25" r="19" opacity=".52" strokeWidth=".85"/>
    <path d="M25 1.8 46.3 38.7H3.7Z" strokeWidth="1.5"/>
    <path d="M25 48 6 15.1H44Z" strokeWidth="1.1"/>
    <path d="M25 9.5 38 33.5H12Z" fill="currentColor" stroke="none"/>
    <path d="m25 17 5 8.7-5 8.7-5-8.7Z" stroke="none" fill="#101625"/>
    <path d="m25 19.6 1.7 4.3 4 1.8-4 1.7-1.7 4.3-1.7-4.3-4-1.7 4-1.8Z" fill="currentColor" stroke="none"/>
    <path d="M1 25h7m34 0h7M25 3v5m0 30.6v8" />
    <g stroke="none" fill="currentColor">{[[25,2],[46.3,38.7],[3.7,38.7],[6,15.1],[44,15.1],[25,48]].map(([x,y]) =>
      <circle key={x + '-' + y} cx={x} cy={y} r="1.6"/>)}</g>
  </svg>
}

type IconProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  icon: LucideIcon
  label: string
  size?: number
  shortcut?: string
}
export function IconButton({ icon: Icon, label, size = 17, shortcut, className = '', ...props }: IconProps) {
  const title = label + (shortcut ? '  ' + shortcut : '')
  return <button type="button" className={'icon-btn ' + className} aria-label={label} title={title} {...props}>
    <Icon size={size} strokeWidth={1.7} aria-hidden="true" />
  </button>
}

export function Modal({ title, icon: Icon, onClose, onDismiss, tools, children, className = '' }: {
  title: string; icon: LucideIcon; onClose(): void; onDismiss?(): void; tools?: ReactNode; children: ReactNode; className?: string
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const id = useId()
  useLayoutEffect(() => {
    const d = dialog.current!
    d.showModal()
    return () => d.close()
  }, [])
  return <dialog className={'modal ' + className} ref={dialog} aria-labelledby={id}
    onCancel={event => { event.preventDefault(); (onDismiss ?? onClose)() }}
    onClick={event => { if (event.target === dialog.current) onClose() }}>
    <div className="modal-inner">
      <header><h2 id={id}><Icon size={21}/>{title}</h2>{tools}<IconButton icon={X} label="关闭" onClick={onClose}/></header>
      {children}
    </div>
  </dialog>
}
