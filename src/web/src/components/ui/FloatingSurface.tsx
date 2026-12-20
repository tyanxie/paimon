import { useContext } from "react";
import {
  LazyMotion,
  domAnimation,
  MotionConfigContext,
  useIsPresent,
  useReducedMotion,
  type HTMLMotionProps,
} from "motion/react";
import * as m from "motion/react-m";

export function FloatingSurface(props: HTMLMotionProps<"div">) {
  return (
    <LazyMotion features={domAnimation} strict>
      <SurfaceContent {...props} />
    </LazyMotion>
  );
}

function SurfaceContent({
  className = "",
  children,
  ...props
}: HTMLMotionProps<"div">) {
  const present = useIsPresent();
  const policy = useContext(MotionConfigContext).reducedMotion;
  const reducedMotion = useReducedMotion() || policy === "always";
  const menu = props.role === "menu";
  const offset = menu && props.style?.top !== undefined ? -5 : 4;
  const collapsed = {
    y: reducedMotion ? 0 : offset,
    scale: reducedMotion ? 1 : menu ? 0.95 : 0.98,
  };
  return (
    <m.div
      {...props}
      className={`glass-popover ui-floating ${className}`}
      inert={!present}
      aria-hidden={!present || undefined}
      initial={{ opacity: reducedMotion ? 1 : 0, ...collapsed }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, ...collapsed }}
      transition={
        reducedMotion
          ? { duration: 0 }
          : menu
            ? {
                duration: present ? 0.16 : 0.12,
                ease: present ? "easeOut" : "easeIn",
                opacity: { duration: 0.1 },
              }
            : { duration: 0.12 }
      }
    >
      {children}
    </m.div>
  );
}
