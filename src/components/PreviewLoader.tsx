import { useEffect, useState } from "react";
import type { PreviewState } from "@/types";

const SHOW_DELAY_MS = 150;

type Props = {
  state?: PreviewState;
  onFinish: () => void;
};

export function PreviewLoader({ state = "loading", onFinish }: Props) {
  const [visible, setVisible] = useState(false);
  const ready = state === "playing";

  // Delay only the indicator. A fast start skips both the bar and its exit.
  useEffect(() => {
    if (visible) return;
    if (ready) {
      onFinish();
      return;
    }
    const timer = setTimeout(() => setVisible(true), SHOW_DELAY_MS);
    return () => clearTimeout(timer);
  }, [visible, ready, onFinish]);

  if (ready && !visible) return null;

  return (
    <span
      className={`preview-loader${visible ? " is-visible" : ""}${ready ? " is-ready" : ""}`}
      aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.animationName === "preview-startup-fade") onFinish();
      }}
    />
  );
}
