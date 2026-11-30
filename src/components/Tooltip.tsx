import {
  cloneElement,
  createContext,
  useContext,
  useId,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
} from "react";
import { Tooltip as BaseTooltip } from "@base-ui/react/tooltip";
import "@/styles/tooltip.css";

const SharedTooltipContext = createContext(false);

function TooltipTiming({ children }: { children: ReactNode }) {
  return (
    <BaseTooltip.Provider delay={400} timeout={300}>
      {children}
    </BaseTooltip.Provider>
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
  // Base UI types the trigger as a button; with `render` it is the wrapped element.
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const popupId = useId();
  // Where the hint should be centred, measured from the trigger's start edge
  // along the axis the hint is aligned on. Null keeps the default alignment.
  const [anchorPoint, setAnchorPoint] = useState<number | null>(null);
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

  const shouldSuppress = () =>
    !hasLabel || isTouchOnlyDevice() || (overflowOnly && !isClipped(triggerRef.current));

  const isOpen = open && hasLabel;
  const childDescribedBy = (children.props as { "aria-describedby"?: string })["aria-describedby"];
  // Base UI leaves tooltips out of the accessibility tree and lets `render`
  // props overwrite trigger props, so merge `aria-describedby` onto the child.
  const triggerElement = isOpen
    ? cloneElement(children as ReactElement<{ "aria-describedby"?: string }>, {
      "aria-describedby": childDescribedBy ? `${childDescribedBy} ${popupId}` : popupId,
    })
    : children;

  const tooltip = (
    <BaseTooltip.Root
      open={isOpen}
      disableHoverablePopup
      onOpenChange={(next, details) => {
        if (next) {
          const nonKeyboardFocus =
            details.reason === "trigger-focus" && !isKeyboardFocus(details.event.target);
          if (shouldSuppress() || nonKeyboardFocus) {
            details.cancel();
            return;
          }
          const trigger = triggerRef.current;
          setAnchorPoint(anchor && trigger ? elementPointWithin(trigger, anchor, alongY) : null);
        }
        setOpen(next);
      }}
    >
      <BaseTooltip.Trigger
        ref={triggerRef}
        delay={delayDuration}
        render={triggerElement}
      />
      <BaseTooltip.Portal>
        <BaseTooltip.Positioner
          className="tooltip-positioner"
          side={side}
          align={anchorPoint === null ? align : "start"}
          // Offsetting from the start edge by half the hint's own size
          // centres it on the anchor point.
          alignOffset={
            anchorPoint === null
              ? 0
              : ({ positioner }) => anchorPoint - (alongY ? positioner.height : positioner.width) / 2
          }
          sideOffset={sideOffset}
          collisionPadding={8}
        >
          <BaseTooltip.Popup
            id={popupId}
            role="tooltip"
            className={className ? `tooltip-content ${className}` : "tooltip-content"}
          >
            {shortcut ? (
              <>
                <span>{label}</span>
                <kbd className="tooltip-content__shortcut">{shortcut}</kbd>
              </>
            ) : (
              label
            )}
          </BaseTooltip.Popup>
        </BaseTooltip.Positioner>
      </BaseTooltip.Portal>
    </BaseTooltip.Root>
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
