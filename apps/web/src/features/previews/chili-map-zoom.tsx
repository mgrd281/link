"use client";

import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";

import styles from "./chili-map-zoom.module.css";

type Action = "expand" | "close" | "zoomIn" | "zoomOut";
interface Props {
  children: ReactNode;
  address: string;
  labels: Record<Action, string>;
  icons: Record<Action, ReactNode>;
}

/** Multiples of the full map fitted to the available space. Portrait opens on the walk in the middle. */
const levels = [1, 1.5, 2.1, 3, 4];

export function ChiliMapZoom({ children, address, labels, icons }: Props) {
  const title = useId();
  const expand = useRef<HTMLButtonElement>(null);
  const viewer = useRef<HTMLDialogElement>(null);
  const pane = useRef<HTMLDivElement>(null);
  const center = useRef({ x: 0.5, y: 0.5 });
  const drag = useRef({ x: 0, y: 0 });
  const [step, setStep] = useState(-1);
  const scale = levels[step] ?? 1;

  // Keep the spot the visitor panned to under the centre of the viewport when the scale changes.
  const zoom = (next: number) => {
    const box = pane.current;
    if (!box || !levels[next]) return;
    center.current = {
      x: (box.scrollLeft + box.clientWidth / 2) / box.scrollWidth,
      y: (box.scrollTop + box.clientHeight / 2) / box.scrollHeight,
    };
    setStep(next);
  };

  useLayoutEffect(() => {
    const dialog = viewer.current;
    const box = pane.current;
    if (!dialog || !box) return;
    if (!dialog.open) dialog.showModal();
    box.scrollLeft = box.scrollWidth * center.current.x - box.clientWidth / 2;
    box.scrollTop = box.scrollHeight * center.current.y - box.clientHeight / 2;
  }, [step]);

  return (
    <>
      <button
        ref={expand}
        type="button"
        data-map-expand
        aria-label={labels.expand}
        aria-haspopup="dialog"
        className={styles.control}
        onClick={() => {
          center.current = { x: 0.5, y: 0.5 };
          setStep(window.innerHeight > window.innerWidth ? 2 : 0);
        }}
      >
        {icons.expand}
      </button>
      {step >= 0 ? (
        <dialog
          ref={viewer}
          data-map-viewer
          className={styles.viewer}
          aria-labelledby={title}
          onClose={() => {
            setStep(-1);
            expand.current?.focus({ preventScroll: true });
          }}
        >
          <style>{"html:has(dialog[data-map-viewer][open]){overflow:hidden}"}</style>
          <div className={styles.bar}>
            <h3 id={title} dir="ltr">
              {address}
            </h3>
            <button
              type="button"
              className={styles.control}
              aria-label={labels.close}
              onClick={() => viewer.current?.close()}
            >
              {icons.close}
            </button>
          </div>
          {/* Map coordinates run left to right in all languages. Touch and keyboard use native scrolling. */}
          <div
            ref={pane}
            dir="ltr"
            className={styles.pane}
            role="region"
            aria-labelledby={title}
            tabIndex={0}
            onPointerDown={(event) => {
              if (event.pointerType !== "mouse" || event.button !== 0) return;
              const box = event.currentTarget;
              drag.current = { x: box.scrollLeft + event.clientX, y: box.scrollTop + event.clientY };
              box.setPointerCapture(event.pointerId);
            }}
            onPointerMove={(event) => {
              const box = event.currentTarget;
              if (event.pointerType !== "mouse" || !box.hasPointerCapture(event.pointerId)) return;
              box.scrollLeft = drag.current.x - event.clientX;
              box.scrollTop = drag.current.y - event.clientY;
            }}
          >
            <div className={styles.sheet} style={{ "--map-scale": scale } as CSSProperties}>
              {children}
            </div>
          </div>
          <div className={styles.controls}>
            <button
              type="button"
              className={styles.control}
              aria-label={labels.zoomOut}
              aria-disabled={step === 0}
              onClick={() => zoom(step - 1)}
            >
              {icons.zoomOut}
            </button>
            <output dir="ltr">{Math.round(scale * 100)}%</output>
            <button
              type="button"
              className={styles.control}
              aria-label={labels.zoomIn}
              aria-disabled={step === levels.length - 1}
              onClick={() => zoom(step + 1)}
            >
              {icons.zoomIn}
            </button>
          </div>
        </dialog>
      ) : null}
    </>
  );
}
