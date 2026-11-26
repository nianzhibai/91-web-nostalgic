import { clamp } from "./mediaBuffer";
import { formatClock } from "./shortsFormat";

type ShortsSlideProgressBarProps = {
  isActive: boolean;
  shouldLoad: boolean;
  isMarkedHidden: boolean;
  hasPlaybackFailure: boolean;
  scrubbing: boolean;
  scrubbingRef: React.MutableRefObject<boolean>;
  duration: number;
  durationRef: React.MutableRefObject<number>;
  currentTimeRef: React.MutableRefObject<number>;
  progressTrackRef: React.RefObject<HTMLDivElement | null>;
  progressTimeRef: React.RefObject<HTMLDivElement | null>;
  progressHoverTimeRef: React.RefObject<HTMLSpanElement | null>;
  onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => void;
  onPointerEnd: (event: React.PointerEvent<HTMLDivElement>) => void;
};

export function ShortsSlideProgressBar({
  isActive,
  shouldLoad,
  isMarkedHidden,
  hasPlaybackFailure,
  scrubbing,
  scrubbingRef,
  duration,
  durationRef,
  currentTimeRef,
  progressTrackRef,
  progressTimeRef,
  progressHoverTimeRef,
  onPointerDown,
  onPointerMove,
  onPointerEnd,
}: ShortsSlideProgressBarProps) {
  function hideProgressHoverTime() {
    if (progressHoverTimeRef.current) progressHoverTimeRef.current.hidden = true;
  }

  function handleProgressHover(event: React.PointerEvent<HTMLDivElement>) {
    const tooltip = progressHoverTimeRef.current;
    if (!tooltip) return;
    const knownDuration = durationRef.current;
    if (
      event.pointerType !== "mouse" ||
      event.buttons !== 0 ||
      scrubbingRef.current ||
      knownDuration <= 0
    ) {
      hideProgressHoverTime();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width <= 0) return;
    const offset = clamp(event.clientX - rect.left, 0, rect.width);
    const label = `${formatClock((offset / rect.width) * knownDuration)} / ${formatClock(knownDuration)}`;
    if (tooltip.textContent !== label) tooltip.textContent = label;
    tooltip.hidden = false;
    const halfWidth = Math.min(tooltip.offsetWidth, rect.width) / 2;
    tooltip.style.left = `${clamp(offset, halfWidth, rect.width - halfWidth)}px`;
  }

  if (!isActive || !shouldLoad || isMarkedHidden || hasPlaybackFailure) {
    return null;
  }

  return (
    <>
      {scrubbing && (
        <div
          ref={progressTimeRef}
          className="shorts-slide__progress-time"
          aria-live="polite"
        >
          {formatClock(currentTimeRef.current)} / {formatClock(duration)}
        </div>
      )}

      <div
        className={`shorts-slide__progress ${scrubbing ? "is-scrubbing" : ""}`}
        data-shorts-no-swipe=""
        onPointerEnter={handleProgressHover}
        onPointerLeave={hideProgressHoverTime}
        onPointerDown={(event) => {
          hideProgressHoverTime();
          onPointerDown(event);
        }}
        onPointerMove={(event) => {
          handleProgressHover(event);
          onPointerMove(event);
        }}
        onPointerUp={onPointerEnd}
        onPointerCancel={onPointerEnd}
        onLostPointerCapture={onPointerEnd}
        onClick={(e) => e.stopPropagation()}
      >
        <div ref={progressTrackRef} className="shorts-slide__progress-track">
          <div className="shorts-slide__progress-fill" />
        </div>
        <span
          ref={progressHoverTimeRef}
          className="shorts-slide__progress-hover-time"
          hidden
          aria-hidden="true"
        />
      </div>
    </>
  );
}
