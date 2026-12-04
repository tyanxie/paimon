import { PressButton, type PressButtonProps } from "./PressButton";

interface MenuItemProps extends PressButtonProps {
  selected?: boolean;
  danger?: boolean;
}

export function MenuItem({
  selected = false,
  danger = false,
  className = "",
  type = "button",
  ...props
}: MenuItemProps) {
  return (
    <PressButton
      {...props}
      type={type}
      data-selected={selected || undefined}
      data-danger={danger || undefined}
      className={`ui-menu-item ${className}`}
    />
  );
}
