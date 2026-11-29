import {
  createContext,
  useCallback,
  useContext,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import * as RadixTooltip from "@radix-ui/react-tooltip";
import "@/styles/tooltip.css";

const SharedTooltipContext = createContext(false);

function TooltipTiming({ children }: { children: ReactNode }) {
  return (
    <RadixTooltip.Provider
      delayDuration={400}
      skipDelayDuration={300}
      disableHoverableContent
    >
      {children}
    </RadixTooltip.Provider>
  );
}

/**
 * Groups the tooltips below it: once one hint has shown, moving to a
 * neighbouring trigger shows its hint without waiting again.
 */
export function TooltipProvider({ children }: { children: ReactNode }) {
  const shared = useContext(SharedTooltipContext);
  if (shared) return <>{children}</>;
  return (
    <SharedTooltipContext.Provider value>
      <TooltipTiming>{children}</TooltipTiming>
    </SharedTooltipContext.Provider>
  );
}

type Side = "top" | "right" | "bottom" | "left";

type TooltipProps = {
  /** Nothing is shown when the label is empty. */
  label: ReactNode;
  /** A keyboard shortcut shown after the label. */
  shortcut?: string;
  side?: Side;
  align?: "start" | "center" | "end";
  sideOffset?: number;
  /** Overrides the provider's hover delay, e.g. 0 for player controls. */
  delayDuration?: number;
  /** Extra class for the hint surface, used for contextual appearances. */
  className?: string;
  /** Centre the hint on an element inside the trigger, such as its icon. */
  anchor?: string;
  /** Only show when the trigger, or text inside it, is clipped, e.g. truncated file names. */
  overflowOnly?: boolean;
  /** A single element that accepts a ref and DOM props. */
  children: ReactElement;
};

/**
 * A themed hover and keyboard-focus hint that replaces the native `title`
 * attribute. Touch input does not open it, matching native behavior.
 */
export function Tooltip({
  label,
  shortcut,
  side = "top",
  align = "center",
  sideOffset = 6,
  delayDuration,
  className,
  anchor,
  overflowOnly = false,
  children,
}: TooltipProps) {
  // Radix types the trigger as a button; with `asChild` it is the wrapped element.
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Where the hint should be centred, measured from the trigger's start edge
  // along the axis the hint is aligned on. Null keeps Radix's own alignment.
  const [anchorPoint, setAnchorPoint] = useState<number | null>(null);
  const [contentSize, setContentSize] = useState(0);
  // An empty label keeps the trigger mounted and simply never opens, so a
  // label that comes and goes does not remount the wrapped element.
  const hasLabel = label !== undefined && label !== null && label !== "";
  const shared = useContext(SharedTooltipContext);
  const alongY = side === "left" || side === "right";

  // Clearing the label closes the tooltip without firing onOpenChange; reset
  // local state so restoring the label later does not reopen it unprompted.
  if (!hasLabel && open) {
    setOpen(false);
  }

  // Radix can only offset from an edge, so centring on a point needs the
  // hint's own size. Measure on mount and whenever its content resizes.
  const measureContent = useCallback((node: HTMLDivElement | null) => {
    if (!node) return;
    const measure = () => setContentSize(alongY ? node.offsetHeight : node.offsetWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return () => observer.disconnect();
  }, [alongY]);

  const shouldSuppress = () =>
    !hasLabel || isTouchOnlyDevice() || (overflowOnly && !isClipped(triggerRef.current));

  const tooltip = (
    <RadixTooltip.Root
      open={open && hasLabel}
      delayDuration={delayDuration}
      onOpenChange={(next) => {
        const trigger = triggerRef.current;
        const show = next && !shouldSuppress();
        if (show && trigger) {
          setAnchorPoint(anchor ? elementPointWithin(trigger, anchor, alongY) : null);
        }
        setOpen(show);
      }}
    >
      <RadixTooltip.Trigger
        asChild
        ref={triggerRef}
        onPointerMove={(event) => {
          if (shouldSuppress()) event.preventDefault();
        }}
        onFocus={(event) => {
          if (shouldSuppress() || !isKeyboardFocus(event.target)) {
            event.preventDefault();
          }
        }}
      >
        {children}
      </RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content
          ref={measureContent}
          className={className ? `tooltip-content ${className}` : "tooltip-content"}
          side={side}
          align={anchorPoint === null ? align : "start"}
          alignOffset={anchorPoint === null ? 0 : anchorPoint - contentSize / 2}
          sideOffset={sideOffset}
          collisionPadding={8}
        >
          {shortcut ? (
            <>
              <span>{label}</span>
              <kbd className="tooltip-content__shortcut">{shortcut}</kbd>
            </>
          ) : (
            label
          )}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
  // Outside a TooltipProvider each tooltip keeps its own timing.
  return shared ? tooltip : <TooltipTiming>{tooltip}</TooltipTiming>;
}

function isTouchOnlyDevice() {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(hover: none) and (pointer: coarse)").matches
  );
}

function isKeyboardFocus(target: EventTarget | null) {
  return target instanceof Element && target.matches(":focus-visible");
}

function elementPointWithin(trigger: HTMLElement, selector: string, alongY: boolean) {
  const target = trigger.querySelector(selector);
  if (!target) return null;
  const rect = trigger.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  return alongY
    ? targetRect.top + targetRect.height / 2 - rect.top
    : targetRect.left + targetRect.width / 2 - rect.left;
}

function isClipped(root: HTMLElement | null) {
  if (!root) return false;
  return [root, ...root.querySelectorAll<HTMLElement>("*")].some((element) => {
    const style = getComputedStyle(element);
    const [shorthandX, shorthandY] = style.overflow.split(/\s+/);
    const overflowX = style.overflowX !== "visible" ? style.overflowX : shorthandX;
    const overflowY = style.overflowY !== "visible" ? style.overflowY : (shorthandY ?? shorthandX);
    return (
      (overflowX !== "visible" && element.scrollWidth - element.clientWidth > 1) ||
      (overflowY !== "visible" && element.scrollHeight - element.clientHeight > 1)
    );
  });
}
