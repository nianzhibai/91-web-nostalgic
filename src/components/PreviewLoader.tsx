import type { PreviewState } from "@/types";

type Props = {
  state?: PreviewState;
  onFinish: () => void;
};

export function PreviewLoader({ state = "loading", onFinish }: Props) {
  const ready = state === "playing";
  return (
    <span
      className={`preview-loader ${ready ? "is-ready" : ""}`}
      aria-hidden="true"
      onAnimationEnd={(event) => {
        if (event.animationName === "preview-startup-fade") onFinish();
      }}
    />
  );
}
