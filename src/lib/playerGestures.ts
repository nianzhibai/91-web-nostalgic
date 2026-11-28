export type PlayerGestureFrame = {
  left: number;
  top: number;
  width: number;
  height: number;
  rotated: boolean;
};

export type PlayerGesturePoint = {
  x: number;
  y: number;
  width: number;
  height: number;
};

export const GESTURE_EDGE_GUARD_PX = 24;
export const GESTURE_SEEK_SPAN_PORTRAIT_SECONDS = 120;
export const GESTURE_SEEK_SPAN_LANDSCAPE_SECONDS = 180;
export const GESTURE_SEEK_LANDSCAPE_WIDTH_PX = 560;
export const GESTURE_SEEK_COMMIT_THRESHOLD_SECONDS = 1;

export function getPlayerGesturePoint(
  touch: { clientX: number; clientY: number },
  frame: PlayerGestureFrame
): PlayerGesturePoint {
  const x = touch.clientX - frame.left;
  const y = touch.clientY - frame.top;
  // Web fullscreen rotates the player clockwise; touch coordinates do not rotate.
  return frame.rotated
    ? { x: y, y: frame.width - x, width: frame.height, height: frame.width }
    : { x, y, width: frame.width, height: frame.height };
}

/** Ignore touches starting in the OS edge-back swipe zone. */
export function isEdgeBackTouch(clientX: number, viewportWidth: number): boolean {
  if (!Number.isFinite(clientX) || !Number.isFinite(viewportWidth) || viewportWidth <= 0) {
    return false;
  }
  return clientX <= GESTURE_EDGE_GUARD_PX || clientX >= viewportWidth - GESTURE_EDGE_GUARD_PX;
}

/**
 * Cap full-width seek travel so long videos remain finely controllable instead
 * of jumping minutes per centimeter.
 */
export function calculateGestureSeekTarget({
  startTime,
  dx,
  width,
  duration,
}: {
  startTime: number;
  dx: number;
  width: number;
  duration: number;
}): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  const safeStart = Math.min(Math.max(Number.isFinite(startTime) ? startTime : 0, 0), duration);
  if (!Number.isFinite(dx) || dx === 0) return safeStart;
  const safeWidth = Math.max(1, Number.isFinite(width) ? width : 1);
  const maxSpan =
    safeWidth >= GESTURE_SEEK_LANDSCAPE_WIDTH_PX
      ? GESTURE_SEEK_SPAN_LANDSCAPE_SECONDS
      : GESTURE_SEEK_SPAN_PORTRAIT_SECONDS;
  const spanSeconds = Math.min(duration, maxSpan);
  const next = safeStart + (dx / safeWidth) * spanSeconds;
  return Math.min(Math.max(next, 0), duration);
}

/** Skip committing negligible seeks when the viewer drags back near the start. */
export function shouldCommitGestureSeek(startTime: number, targetTime: number): boolean {
  if (!Number.isFinite(startTime) || !Number.isFinite(targetTime)) return false;
  return Math.abs(targetTime - startTime) >= GESTURE_SEEK_COMMIT_THRESHOLD_SECONDS;
}

export function formatGestureSeekDelta(deltaSeconds: number): string {
  if (!Number.isFinite(deltaSeconds)) return "0s";
  const rounded = Math.round(deltaSeconds);
  if (rounded === 0) return "0s";
  const sign = rounded > 0 ? "+" : "-";
  const abs = Math.abs(rounded);
  if (abs < 60) return `${sign}${abs}s`;
  const minutes = Math.floor(abs / 60);
  const seconds = abs % 60;
  return `${sign}${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
