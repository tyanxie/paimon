// 通用 Popover 浮层组件：Portal 到 body，glass-popover 样式

import {
  useState,
  useRef,
  useEffect,
  useCallback,
  useId,
  useLayoutEffect,
  type CSSProperties,
  type ReactNode,
} from "react";
import { AnimatePresence } from "motion/react";
import { FloatingSurface } from "./FloatingSurface";
import { useFloatingViewport } from "./useFloatingViewport";
import { createPortal } from "react-dom";

/** 弹出方向 */
type PopoverPlacement = "top" | "bottom";
/** 水平对齐 */
type PopoverAlign = "left" | "right";

interface PopoverProps {
  onOpenChange?: (open: boolean) => void;
  /** 渲染触发按钮，接收 open 状态 */
  trigger: (props: { open: boolean; id: string }) => ReactNode;
  role?: "dialog" | "menu";
  /** 弹层的可访问名称 */
  label?: string;
  /** 面板宽度（px） */
  width?: number;
  /** 面板高度上限（px），同时受可用视口空间限制。 */
  maxHeight?: number;
  /** 面板内容，接收 close 回调 */
  children: (close: () => void) => ReactNode;
  /** 禁用弹出 */
  disabled?: boolean;
  /** 弹出方向：top（向上，默认）或 bottom（向下） */
  placement?: PopoverPlacement;
  /** 水平对齐：left（左对齐锚点）或 right（右对齐锚点，默认） */
  align?: PopoverAlign;
  closeOnScroll?: boolean;
}

export function Popover({
  trigger,
  label,
  role = label ? "dialog" : undefined,
  width = 200,
  maxHeight = Infinity,
  children,
  disabled = false,
  placement = "top",
  align = "right",
  onOpenChange,
  closeOnScroll = false,
}: PopoverProps) {
  const [open, setOpen] = useState(false);
  const onOpenChangeRef = useRef(onOpenChange);
  onOpenChangeRef.current = onOpenChange;
  useLayoutEffect(() => {
    onOpenChangeRef.current?.(open);
  }, [open]);
  const [position, setPosition] = useState<CSSProperties | null>(null);
  const bounds = useFloatingViewport(open);
  const containerRef = useRef<HTMLDivElement>(null);
  const popoverRef = useRef<HTMLDivElement>(null);
  const popoverId = useId();
  const close = useCallback(() => {
    setOpen(false);
    containerRef.current
      ?.querySelector("button")
      ?.focus({ preventScroll: true });
  }, []);

  useLayoutEffect(() => {
    if (!open) return;
    const rect = containerRef.current?.getBoundingClientRect();
    if (!rect) return;
    const panelWidth = Math.min(width, Math.max(0, bounds.width - 24));
    const anchorTop = Math.max(
      bounds.top + 12,
      Math.min(rect.top, bounds.top + bounds.height - 12),
    );
    const anchorBottom = Math.max(
      anchorTop,
      Math.min(rect.bottom, bounds.top + bounds.height - 12),
    );
    const availableAbove = Math.max(0, anchorTop - bounds.top - 20);
    const availableBelow = Math.max(
      0,
      bounds.top + bounds.height - anchorBottom - 20,
    );
    const below =
      placement === "bottom"
        ? availableBelow >= 160 || availableBelow >= availableAbove
        : availableAbove < 160 && availableBelow > availableAbove;
    const left = Math.max(
      bounds.left + 12,
      Math.min(
        align === "left" ? rect.left : rect.right - panelWidth,
        bounds.left + bounds.width - panelWidth - 12,
      ),
    );
    const compactViewport = Math.max(availableAbove, availableBelow) < 160;
    setPosition({
      left,
      transformOrigin:
        role === "menu" ? `${align} ${below ? "top" : "bottom"}` : undefined,
      ...(compactViewport
        ? { top: bounds.top + 12 }
        : below
          ? { top: Math.max(bounds.top + 12, anchorBottom + 8) }
          : { bottom: Math.max(12, window.innerHeight - anchorTop + 8) }),
      maxHeight: Math.min(
        maxHeight,
        compactViewport
          ? Math.max(0, bounds.height - 24)
          : below
            ? availableBelow
            : availableAbove,
      ),
    });
  }, [open, bounds, width, maxHeight, placement, align, role]);

  useEffect(() => {
    if (disabled) setOpen(false);
  }, [disabled]);

  useEffect(() => {
    if (!open) return;
    const panel = popoverRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      (
        panel.querySelector<HTMLElement>("input, button:not([disabled])") ??
        panel
      ).focus({ preventScroll: true });
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        close();
      }
    };
    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, !!position, close]);

  // 触发器自己负责切换；在捕获阶段识别浮层外的触摸、鼠标和键盘点击
  useEffect(() => {
    if (!open) return;
    function dismissOutside(e: Event) {
      const path = e.composedPath();
      const anchor = containerRef.current;
      const panel = popoverRef.current;
      if (
        !(anchor && path.includes(anchor)) &&
        !(panel && path.includes(panel))
      ) {
        setOpen(false);
      }
    }
    document.addEventListener("pointerdown", dismissOutside, true);
    document.addEventListener("click", dismissOutside, true);
    document.addEventListener("contextmenu", dismissOutside, true);
    if (role === "menu")
      document.addEventListener("focusin", dismissOutside, true);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside, true);
      document.removeEventListener("click", dismissOutside, true);
      document.removeEventListener("contextmenu", dismissOutside, true);
      document.removeEventListener("focusin", dismissOutside, true);
    };
  }, [open, role]);

  useEffect(() => {
    if (!open || !closeOnScroll) return;
    const handleScroll = (event: Event) => {
      // 只在锚点的滚动容器移动时关闭，避免右侧对话自动滚动打断侧栏操作
      const anchor = containerRef.current;
      if (
        anchor &&
        event.target instanceof Node &&
        event.target.contains(anchor)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("scroll", handleScroll, true);
    return () => document.removeEventListener("scroll", handleScroll, true);
  }, [open, closeOnScroll]);

  // 视口尺寸变化时关闭，避免继续使用旧的锚点位置
  useEffect(() => {
    if (!open) return;
    const closeOnResize = () => setOpen(false);
    window.addEventListener("resize", closeOnResize);
    return () => {
      window.removeEventListener("resize", closeOnResize);
    };
  }, [open]);

  const toggle = () => {
    if (disabled) return;
    if (open) {
      setOpen(false);
      return;
    }
    setOpen(true);
  };

  const popoverPortal = position
    ? createPortal(
        <AnimatePresence>
          {open && position && (
            <FloatingSurface
              key="popover"
              ref={popoverRef}
              id={popoverId}
              role={role}
              aria-label={label}
              tabIndex={-1}
              className="z-50"
              style={{
                position: "fixed",
                ...position,
                width: `${Math.min(width, Math.max(0, bounds.width - 24))}px`,
                maxWidth: "calc(100vw - 24px)",
              }}
            >
              {children(close)}
            </FloatingSurface>
          )}
        </AnimatePresence>,
        document.body,
      )
    : null;

  return (
    <>
      {/* 触发区域：包裹一层 div 用于绑定点击和定位 */}
      <div className="relative min-w-0" ref={containerRef} onClick={toggle}>
        {trigger({ open, id: popoverId })}
      </div>
      {popoverPortal}
    </>
  );
}
