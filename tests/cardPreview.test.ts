import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { act, fireEvent, render } from "./helpers/dom";
import { MemoryRouter, useNavigate } from "react-router";
import { useCardPreview } from "../src/lib/useCardPreview.ts";
import { previewController } from "../src/lib/previewController.ts";
import { PreviewVideo } from "../src/components/PreviewVideo";

function previewHarness() {
  const cards = new Map<string, ReturnType<typeof useCardPreview>>();
  const media = new Map<string, ReturnType<typeof fakeMedia>>();
  let navigate!: ReturnType<typeof useNavigate>;
  let firstActive = true;
  let firstInView = true;

  function fakeMedia() {
    return {
      paused: false,
      src: "/preview.mp4",
      pause() { this.paused = true; },
      removeAttribute() { this.src = ""; },
      load() {},
    };
  }

  function Card({ id }: { id: string }) {
    const preview = useCardPreview({
      id,
      src: id === "first" ? "/first.mp4" : "/second.mp4",
      active: id === "first" ? firstActive : true,
      inView: id === "first" ? firstInView : true,
    });
    cards.set(id, preview);
    if (!media.has(id)) media.set(id, fakeMedia());
    preview.videoRef.current = media.get(id) as unknown as HTMLVideoElement;
    return null;
  }

  function Harness() {
    navigate = useNavigate();
    return createElement("div", null,
      createElement(Card, { id: "first" }), createElement(Card, { id: "second" }));
  }

  const tree = () => createElement(MemoryRouter, { initialEntries: ["/video/current"] }, createElement(Harness));
  let renderer!: ReturnType<typeof render>;
  act(() => { renderer = render(tree()); });
  return {
    card: (id: string) => cards.get(id)!,
    media: (id: string) => media.get(id)!,
    startBoth() {
      act(() => {
        cards.get("first")!.startPreview();
        cards.get("second")!.startPreview();
      });
    },
    updateFirst(options: { active?: boolean; inView?: boolean }) {
      firstActive = options.active ?? firstActive;
      firstInView = options.inView ?? firstInView;
      act(() => { renderer.rerender(tree()); });
    },
    navigate: (path: string) => act(() => navigate(path)),
    close: () => act(() => renderer.unmount()),
  };
}

test("card previews are independent and the global switch releases every card", () => {
  previewController.setEnabled(true);
  const harness = previewHarness();
  try {
    harness.startBoth();
    assert.equal(harness.card("first").shouldRenderPreview, true);
    assert.equal(harness.card("second").shouldRenderPreview, true);
    act(() => harness.card("first").stopPreview());
    assert.equal(harness.card("first").shouldRenderPreview, false);
    assert.equal(harness.card("second").shouldRenderPreview, true);
    assert.equal(harness.media("first").src, "");
    act(() => harness.card("first").startPreview());
    act(() => previewController.setEnabled(false));
    for (const id of ["first", "second"]) {
      assert.equal(harness.card(id).shouldRenderPreview, false);
      assert.equal(harness.card(id).showPreviewLoader, false);
      assert.equal(harness.media(id).paused, true);
      assert.equal(harness.media(id).src, "");
    }
    harness.startBoth();
    assert.equal(harness.card("first").shouldRenderPreview, false);
    assert.equal(harness.card("second").shouldRenderPreview, false);
  } finally { harness.close(); previewController.setEnabled(false); }
});

test("hidden panels, offscreen cards and retained navigation release their previews", () => {
  previewController.setEnabled(true);
  const harness = previewHarness();
  try {
    harness.startBoth();
    harness.updateFirst({ active: false });
    assert.equal(harness.card("first").shouldRenderPreview, false);
    assert.equal(harness.card("second").shouldRenderPreview, true);
    act(() => harness.card("first").startPreview());
    assert.equal(harness.card("first").shouldRenderPreview, false);
    harness.updateFirst({ active: true });
    harness.startBoth();
    harness.updateFirst({ inView: false });
    assert.equal(harness.card("first").shouldRenderPreview, false);
    assert.equal(harness.card("second").shouldRenderPreview, true);
    harness.updateFirst({ inView: true });
    harness.startBoth();
    harness.navigate("/video/next");
    assert.equal(harness.card("first").shouldRenderPreview, false);
    assert.equal(harness.card("second").shouldRenderPreview, false);
  } finally { harness.close(); previewController.setEnabled(false); }
});

test("hidden tabs stop active previews and ignore new requests until visible", () => {
  previewController.setEnabled(true);
  const harness = previewHarness();
  try {
    harness.startBoth();
    assert.equal(harness.card("first").shouldRenderPreview, true);
    assert.equal(harness.card("second").shouldRenderPreview, true);
    document.visibilityState = "hidden";
    act(() => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    assert.equal(harness.card("first").shouldRenderPreview, false);
    assert.equal(harness.card("second").shouldRenderPreview, false);
    assert.equal(harness.media("first").src, "");
    harness.startBoth();
    assert.equal(harness.card("first").shouldRenderPreview, false);
    document.visibilityState = "visible";
    harness.startBoth();
    assert.equal(harness.card("first").shouldRenderPreview, true);
  } finally {
    document.visibilityState = "visible";
    harness.close();
    previewController.setEnabled(false);
  }
});

test("PreviewVideo reveals on playing frames and recovers when autoplay is rejected", async () => {
  const originalPlay = HTMLMediaElement.prototype.play;
  const originalPause = HTMLMediaElement.prototype.pause;
  const originalLoad = HTMLMediaElement.prototype.load;
  let rejectPlay!: (reason?: unknown) => void;
  HTMLMediaElement.prototype.play = () => new Promise<void>((_, reject) => {
    rejectPlay = reject;
  });
  HTMLMediaElement.prototype.pause = () => {};
  HTMLMediaElement.prototype.load = () => {};

  let plays = 0;
  let errors = 0;
  let view!: ReturnType<typeof render>;
  try {
    act(() => {
      view = render(
        createElement(PreviewVideo, {
          src: "/preview.mp4",
          state: "loading",
          onPlay: () => { plays++; },
          onEnded: () => {},
          onError: () => { errors++; },
        })
      );
    });
    const video = view.container.querySelector("video")!;
    fireEvent.play(video);
    assert.equal(plays, 0);
    fireEvent.playing(video);
    assert.equal(plays, 1);

    await act(async () => {
      rejectPlay(new Error("NotAllowedError"));
      await Promise.resolve();
    });
    assert.equal(errors, 1);

    // Rejections after unmount must not trigger onError.
    act(() => {
      view.rerender(
        createElement(PreviewVideo, {
          src: "/preview-2.mp4",
          state: "loading",
          onPlay: () => {},
          onEnded: () => {},
          onError: () => { errors++; },
        })
      );
    });
    const staleReject = rejectPlay;
    act(() => view.unmount());
    await act(async () => {
      staleReject(new Error("AbortError"));
      await Promise.resolve();
    });
    assert.equal(errors, 1);
  } finally {
    HTMLMediaElement.prototype.play = originalPlay;
    HTMLMediaElement.prototype.pause = originalPause;
    HTMLMediaElement.prototype.load = originalLoad;
  }
});
