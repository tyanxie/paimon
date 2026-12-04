import { useImperativeHandle, useRef, type ComponentPropsWithRef } from "react";
import { usePress } from "react-aria/usePress";

export interface PressButtonProps extends Omit<
  ComponentPropsWithRef<"button">,
  "onClick"
> {
  onClick?: Parameters<typeof usePress>[0]["onClick"];
  onAction?: () => void;
}

/** 列表按钮使用可取消的按下状态，滚动仍由浏览器处理 */
export function PressButton({
  onAction,
  onClick,
  disabled,
  type = "button",
  ref: forwardedRef,
  ...props
}: PressButtonProps) {
  const ref = useRef<HTMLButtonElement>(null);
  useImperativeHandle(forwardedRef, () => ref.current!);
  const { pressProps, isPressed } = usePress({
    ...props,
    ref,
    isDisabled: disabled,
    shouldCancelOnPointerExit: true,
    onPress: () => onAction?.(),
    onClick,
  });
  return (
    <button
      {...props}
      {...pressProps}
      ref={ref}
      type={type}
      disabled={disabled}
      data-pressed={isPressed || undefined}
    />
  );
}
