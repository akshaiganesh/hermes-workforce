import { useLayoutEffect, useRef, type RefObject } from 'react'

/** Opens the browser's own dialog for as long as it is drawn. It is closed before it leaves the page: only then does the browser give the focus back to where it was. */
export function useModal(/** Where the keyboard starts, if not on the first thing in it. */ first?: RefObject<HTMLElement | null>) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => { const d = dialog.current!; d.showModal(); first?.current?.focus(); return () => d.close() }, [])
  return dialog
}
