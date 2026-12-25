import { useId, useLayoutEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, X } from "lucide";
import { Icon } from "./notebook/Icon";
import "./modal.css";

interface Props {
  title: string;
  className?: string;
  page?: number;
  progress?: ReactNode;
  children: ReactNode;
  footer?: ReactNode;
  busy?: boolean;
  onBack?: () => void;
  onClose: () => void;
}

export function Modal({ title, className = "", page = 0, progress, children, footer, busy, onBack, onClose }: Props) {
  const id = useId();
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const previous = useRef(page);

  useLayoutEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useLayoutEffect(() => {
    heading.current!.focus({ preventScroll: true });
    const direction = Math.sign(page - previous.current);
    previous.current = page;
    if (!direction || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const body = heading.current!.parentElement!;
    const animation = body.animate([
      { transform: "translateX(" + direction * 3 + "rem)", opacity: .4 },
      { transform: "translateX(0)", opacity: 1 },
    ], { duration: 210, easing: "cubic-bezier(.2,.75,.25,1)" });
    return () => animation.cancel();
  }, [page]);

  return <dialog ref={dialog} className={"models-modal " + className} aria-labelledby={id}
    closedby={busy ? "none" : "any"} onCancel={event => {
      event.preventDefault();
      if (!busy) onClose();
    }}>
    <header className="modal-nav">
      {onBack && <button type="button" aria-label="Back" disabled={busy} onClick={onBack}><Icon shape={ChevronLeft} /></button>}
      {progress}
      <button type="button" aria-label="Close" disabled={busy} onClick={onClose}><Icon shape={X} /></button>
    </header>
    <div className="modal-body" key={page}>
      <h2 ref={heading} tabIndex={-1} id={id}>{title}</h2>
      {children}
    </div>
    {footer && <footer>{footer}</footer>}
  </dialog>;
}
