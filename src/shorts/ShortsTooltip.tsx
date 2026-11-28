import { type ReactElement } from "react";
import { Tooltip } from "@/components/Tooltip";

type Props = {
  label: string;
  shortcut?: string;
  placement?: "top" | "bottom" | "left";
  align?: "center" | "end";
  disabled?: boolean;
  /** Point at the trigger's icon rather than its whole box, e.g. icon-over-label actions. */
  anchorIcon?: boolean;
  children: ReactElement;
};

/**
 * 播放器的悬停提示：共用 Tooltip 的行为，外观是压在视频上的深色样式。
 * 悬停即出现；触屏点按不会弹出，所以不需要按布局开关。
 */
export function ShortsTooltip({
  label, shortcut, placement = "top", align = "center", disabled = false, anchorIcon = false, children,
}: Props) {
  return (
    <Tooltip
      label={disabled ? undefined : label}
      shortcut={shortcut}
      side={placement}
      align={align}
      sideOffset={placement === "left" ? 8 : 5}
      delayDuration={0}
      anchor={anchorIcon ? "svg" : undefined}
      className="shorts-tooltip"
    >
      {children}
    </Tooltip>
  );
}
