import assert from "node:assert/strict";
import test from "node:test";
import {
  SHORTS_NO_SWIPE_ATTRIBUTE,
  SHORTS_PAGER_COMMIT_SETTLE_MS,
  SHORTS_PAGER_EDGE_LIMIT_RATIO,
  SHORTS_PAGER_SETTLE_FALLBACK_MS,
  createShortsSwipePager,
  parseTranslateY,
  type ShortsPagerGestureEnd,
} from "../src/shorts/useShortsSwipePager";
import { SHORTS_SYSTEM_GESTURE_TOP_PX } from "../src/shorts/gestureBoundary";

const SLIDE_HEIGHT = 900;
const PRIMARY_POINTER = 1;
const SECOND_POINTER = 2;

type Harness = ReturnType<typeof createHarness>;
type HarnessOptions = {
  usesDocumentScroll?: boolean;
  viewportTop?: number;
};

function createHarness(options?: HarnessOptions) {
  const slideCount = 6;
  const usesDocumentScroll = options?.usesDocumentScroll ?? false;
  let documentScrollTop = 0;
  let clock = 1_000;
  let nextFrameId = 1;
  let nextTimerId = 1;
  const frames = new Map<number, (now: number) => void>();
  const timers = new Map<number, { at: number; run: () => void }>();
  const rootListeners = new Map<string, (event: unknown) => void>();
  const windowListeners = new Map<string, (event: unknown) => void>();
  const documentListeners = new Map<string, (event: unknown) => void>();
  const trackListeners = new Map<string, Set<(event: unknown) => void>>();

  // During a transition the computed transform can differ from its inline target.
  let liveTranslateOverride: number | null = null;

  const trackStyle = {
    transform: "",
    set transition(value: string) {
      if (value === "" || value === "none") liveTranslateOverride = null;
    },
  };

  const inlineTranslate = () => parseTranslateY(trackStyle.transform);
  const visualTranslate = () => liveTranslateOverride ?? inlineTranslate();

  const track = {
    style: trackStyle,
    getBoundingClientRect: () => ({ top: -readScrollTop() + visualTranslate() }),
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      if (!trackListeners.has(type)) trackListeners.set(type, new Set());
      trackListeners.get(type)!.add(handler);
    },
    removeEventListener: (type: string, handler: (event: unknown) => void) => {
      trackListeners.get(type)?.delete(handler);
    },
  };

  const slides: Array<{
    dataset: { index: string };
    isConnected: boolean;
    getBoundingClientRect: () => { top: number };
  }> = [];
  for (let index = 0; index < slideCount; index += 1) {
    const slide = {
      dataset: { index: String(index) },
      isConnected: true,
      getBoundingClientRect: () => ({
        top:
          slides.indexOf(slide) * SLIDE_HEIGHT -
          readScrollTop() +
          visualTranslate(),
      }),
    };
    slides.push(slide);
  }

  const capturedPointers: number[] = [];
  const root = {
    scrollTop: 0,
    clientHeight: SLIDE_HEIGHT,
    setPointerCapture: (id: number) => { capturedPointers.push(id); },
    releasePointerCapture: () => undefined,
    scrollHeight: slideCount * SLIDE_HEIGHT,
    getBoundingClientRect: () => ({ top: 0 }),
    querySelectorAll: () => slides,
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      rootListeners.set(type, handler);
    },
    removeEventListener: (type: string) => {
      rootListeners.delete(type);
    },
  };

  const readScrollTop = () =>
    usesDocumentScroll ? documentScrollTop : root.scrollTop;

  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  const originalDocument = Object.getOwnPropertyDescriptor(globalThis, "document");
  const originalPerformance = Object.getOwnPropertyDescriptor(
    globalThis,
    "performance"
  );

  function define(name: string, value: unknown) {
    Object.defineProperty(globalThis, name, {
      value,
      configurable: true,
      writable: true,
    });
  }

  function restore(name: string, descriptor: PropertyDescriptor | undefined) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else delete (globalThis as Record<string, unknown>)[name];
  }

  const fakeWindow = {
    innerHeight: SLIDE_HEIGHT,
    visualViewport: { offsetTop: options?.viewportTop ?? 0 },
    get scrollY() {
      return documentScrollTop;
    },
    scrollTo: (_left: number, top: number) => {
      documentScrollTop = top;
    },
    getComputedStyle: () => ({
      transform:
        liveTranslateOverride !== null
          ? `matrix(1, 0, 0, 1, 0, ${liveTranslateOverride})`
          : trackStyle.transform || "none",
    }),
    requestAnimationFrame: (callback: (now: number) => void) => {
      const id = nextFrameId++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      frames.delete(id);
    },
    setTimeout: (run: () => void, delay: number) => {
      const id = nextTimerId++;
      timers.set(id, { at: clock + delay, run });
      return id;
    },
    clearTimeout: (id: number) => {
      timers.delete(id);
    },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      windowListeners.set(type, handler);
    },
    removeEventListener: (type: string) => {
      windowListeners.delete(type);
    },
  };

  define("window", fakeWindow);
  define("document", {
    documentElement: { scrollHeight: root.scrollHeight },
    addEventListener: (type: string, handler: (event: unknown) => void) => {
      documentListeners.set(type, handler);
    },
    removeEventListener: (type: string) => {
      documentListeners.delete(type);
    },
  });
  define("performance", { now: () => clock });

  let gestureActive = false;
  let gestureEndReason: ShortsPagerGestureEnd | undefined;
  const pager = createShortsSwipePager({
    root: root as unknown as HTMLElement,
    track: track as unknown as HTMLElement,
    usesDocumentScroll,
    onGestureActiveChange: (active, endReason) => {
      gestureActive = active;
      if (!active) gestureEndReason = endReason;
    },
    getAnchorSlide: () =>
      (slides[0] ?? null) as unknown as HTMLElement | null,
  });

  const prevented = { touchmove: 0, touchend: 0 };

  function fire(type: string, event: Record<string, unknown>) {
    const handler = rootListeners.get(type);
    assert.ok(handler, `${type} listener should be registered`);
    handler({
      cancelable: true,
      preventDefault: () => {
        if (type === "pointermove") prevented.touchmove += 1;
        if (type === "pointerup") prevented.touchend += 1;
      },
      ...event,
    });
  }

  function point(x: number, y: number) {
    return { clientX: x, clientY: y };
  }

  return {
    root,
    capturedPointers,
    prevented,
    get gestureActive() { return gestureActive; },
    get gestureEndReason() { return gestureEndReason; },
    get translate() {
      return inlineTranslate();
    },
    get transformStyle() {
      return trackStyle.transform;
    },
    get awaitingTransition() {
      return (trackListeners.get("transitionend")?.size ?? 0) > 0;
    },
    setLiveTranslate(px: number) {
      liveTranslateOverride = px;
    },
    endTransition(propertyName = "transform") {
      liveTranslateOverride = null;
      const handlers = [...(trackListeners.get("transitionend") ?? [])];
      for (const handler of handlers) handler({ target: track, propertyName });
    },
    fireForeignTransitionEnd(options: { fromChild?: boolean; property?: string }) {
      const handlers = [...(trackListeners.get("transitionend") ?? [])];
      for (const handler of handlers) {
        handler({
          target: options.fromChild ? slides[0] : track,
          propertyName: options.property ?? "transform",
        });
      }
    },
    trimLeading(count: number) {
      slides.splice(0, count);
      root.scrollHeight -= count * SLIDE_HEIGHT;
      root.scrollTop -= count * SLIDE_HEIGHT;
    },
    tick(ms: number) {
      clock += ms;
    },
    advance(ms: number) {
      clock += ms;
      const due = [...frames.entries()];
      frames.clear();
      for (const [, callback] of due) callback(clock);
      for (const [id, timer] of [...timers.entries()]) {
        if (timer.at <= clock) {
          timers.delete(id);
          timer.run();
        }
      }
    },
    clickGuardActive() {
      return rootListeners.has("click");
    },
    fireClick() {
      const handler = rootListeners.get("click");
      if (!handler) return false;
      let swallowed = false;
      handler({
        stopPropagation: () => {
          swallowed = true;
        },
        preventDefault: () => undefined,
      });
      return swallowed;
    },
    pointerDown(x: number, y: number, options?: { id?: number; target?: unknown }) {
      fire("pointerdown", {
        pointerId: options?.id ?? PRIMARY_POINTER,
        pointerType: "touch", button: 0, target: options?.target ?? null,
        ...point(x, y),
      });
    },
    pointerMove(x: number, y: number, id = PRIMARY_POINTER) {
      fire("pointermove", { pointerId: id, ...point(x, y) });
    },
    pointerUp(x: number, y: number, id = PRIMARY_POINTER) {
      fire("pointerup", { pointerId: id, ...point(x, y) });
    },
    pointerCancel(id = PRIMARY_POINTER) {
      fire("pointercancel", { pointerId: id });
    },
    scroll() {
      const listeners = usesDocumentScroll ? windowListeners : rootListeners;
      const handler = listeners.get("scroll");
      assert.ok(handler, "scroll listener should be registered");
      handler({});
    },
    get scrollTop() {
      return readScrollTop();
    },
    setExternalScrollTop(value: number) {
      if (usesDocumentScroll) documentScrollTop = value;
      else root.scrollTop = value;
    },
    wheel(deltaY: number, options?: { ctrlKey?: boolean; target?: unknown }) {
      fire("wheel", {
        deltaY,
        deltaX: 0,
        deltaMode: 0,
        ctrlKey: options?.ctrlKey ?? false,
        target: options?.target ?? null,
      });
    },
    resize() {
      const handler = windowListeners.get("resize");
      assert.ok(handler, "resize listener should be registered");
      handler({});
    },
    goTo(index: number) {
      return pager.goTo(slides[index] as unknown as HTMLElement);
    },
    blur() {
      const handler = windowListeners.get("blur");
      assert.ok(handler, "blur listener should be registered");
      handler({});
    },
    hasListeners() {
      return rootListeners.size > 0 || windowListeners.size > 0 || documentListeners.size > 0;
    },
    destroy() {
      pager.destroy();
      restore("window", originalWindow);
      restore("document", originalDocument);
      restore("performance", originalPerformance);
    },
  };
}

function withHarness(
  run: (harness: Harness) => void,
  options?: HarnessOptions
) {
  const harness = createHarness(options);
  try {
    run(harness);
  } finally {
    harness.destroy();
  }
}

function flickToNext(h: Harness, fromY = 700) {
  h.pointerDown(200, fromY);
  h.tick(16);
  h.pointerMove(200, fromY - 30);
  h.tick(16);
  h.pointerMove(200, fromY - 60);
  h.pointerUp(200, fromY - 60);
}

test("the feed follows the finger one to one once the direction is settled", () => {
  withHarness((h) => {
    h.pointerDown(200, 700);
    h.tick(16);
    h.pointerMove(200, 692);
    assert.equal(h.translate, 0);
    assert.equal(h.prevented.touchmove, 0);

    h.tick(16);
    h.pointerMove(200, 680);
    assert.equal(h.translate, 0);
    assert.equal(h.prevented.touchmove, 1);

    h.tick(16);
    h.pointerMove(200, 600);
    assert.equal(h.translate, -80);
    h.tick(16);
    h.pointerMove(200, 640);
    assert.equal(h.translate, -40);

    assert.equal(h.root.scrollTop, 0);
  });
});

test("the first video gives a damped pull instead of freezing solid", () => {
  withHarness((h) => {
    h.pointerDown(200, 100);
    h.tick(16);
    h.pointerMove(200, 120);
    h.tick(16);
    h.pointerMove(200, 5_000);
    assert.equal(h.translate, SLIDE_HEIGHT * SHORTS_PAGER_EDGE_LIMIT_RATIO);

    h.pointerUp(200, 5_000);
    h.endTransition();
    assert.equal(h.root.scrollTop, 0);
    assert.equal(h.translate, 0);
  });
});

test("a quick flick commits the position immediately, then animates into it", () => {
  withHarness((h) => {
    flickToNext(h);
    assert.equal(h.prevented.touchend, 1);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
    assert.ok(h.awaitingTransition);

    h.endTransition();
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
    assert.equal(h.transformStyle, "");
    assert.equal(h.awaitingTransition, false);
  });
});

test("a slow short drag bounces back to the current video", () => {
  withHarness((h) => {
    h.pointerDown(200, 700);
    h.tick(16);
    h.pointerMove(200, 680);
    h.tick(400);
    h.pointerMove(200, 660);
    assert.equal(h.translate, -20);
    h.pointerUp(200, 660);
    h.endTransition();
    assert.equal(h.root.scrollTop, 0);
    assert.equal(h.translate, 0);
  });
});

test("a lost transitionend cannot strand the feed between two videos", () => {
  withHarness((h) => {
    flickToNext(h);
    assert.ok(h.awaitingTransition);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
    h.advance(SHORTS_PAGER_COMMIT_SETTLE_MS + SHORTS_PAGER_SETTLE_FALLBACK_MS);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
    assert.equal(h.transformStyle, "");
    assert.equal(h.awaitingTransition, false);
  });
});

test("a transitionend from a child or another property is ignored", () => {
  withHarness((h) => {
    flickToNext(h);
    h.fireForeignTransitionEnd({ fromChild: true });
    assert.ok(h.awaitingTransition, "child bubble must not end the motion");
    h.fireForeignTransitionEnd({ property: "opacity" });
    assert.ok(h.awaitingTransition, "other properties must not end the motion");

    h.endTransition();
    assert.equal(h.awaitingTransition, false);
  });
});

test("horizontal seeking on the video keeps the feed completely still", () => {
  withHarness((h) => {
    h.pointerDown(200, 700);
    h.tick(16);
    h.pointerMove(260, 706);
    h.tick(16);
    h.pointerMove(400, 712);
    assert.equal(h.translate, 0);
    assert.equal(h.root.scrollTop, 0);
    assert.equal(h.prevented.touchmove, 0);
    h.pointerUp(400, 712);
    assert.equal(h.prevented.touchend, 0);
    assert.equal(h.awaitingTransition, false);
  });
});

const progress = {
  closest: (selector: string): object | null => selector === `[${SHORTS_NO_SWIPE_ATTRIBUTE}]` ? progress : null,
};

test("a drag that starts on the progress bar cannot page the feed", () => {
  withHarness(h => {
    h.pointerDown(200, 700, { target: progress });
    h.pointerMove(200, 600);
    h.pointerMove(200, 200);
    h.pointerUp(200, 200);
    assert.equal(h.root.scrollTop, 0);
    assert.equal(h.prevented.touchend, 0);
  });
});

test("a second finger hands the gesture back and snaps to the nearest video", () => {
  withHarness((h) => {
    h.pointerDown(200, 800);
    h.tick(16);
    h.pointerMove(200, 780);
    h.tick(16);
    h.pointerMove(200, 200);
    assert.equal(h.translate, -580);
    assert.equal(h.gestureActive, true);

    h.pointerDown(260, 400, { id: SECOND_POINTER });
    assert.equal(h.gestureActive, false);
    h.endTransition();
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);

    h.pointerMove(200, 100);
    assert.equal(h.translate, 0);
  });
});

test("a cancelled touch rolls back even after dragging past the neighbouring midpoint", () => {
  withHarness((h) => {
    h.pointerDown(200, 800);
    h.tick(16);
    h.pointerMove(200, 780);
    h.tick(16);
    h.pointerMove(200, 100);
    assert.equal(h.translate, -680);
    h.pointerCancel();
    assert.equal(h.gestureActive, false);
    assert.equal(h.gestureEndReason, "cancel");
    assert.equal(h.awaitingTransition, false);
    assert.equal(h.root.scrollTop, 0);
    h.endTransition();
    assert.equal(h.root.scrollTop, 0);
    assert.equal(h.translate, 0);
  });
});

test("cancellation after queue trimming restores the same starting video node", () => {
  withHarness(h => {
    h.root.scrollTop = SLIDE_HEIGHT * 4;
    h.pointerDown(200, 100);
    h.tick(16);
    h.pointerMove(200, 130);
    h.tick(16);
    h.pointerMove(200, 800);
    h.trimLeading(2);
    h.pointerCancel();
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 2);
    assert.equal(h.transformStyle, "");
    assert.equal(h.gestureEndReason, "cancel");
  });
});

test("touches starting at the visible top edge never become page swipes", () => {
  for (const viewportTop of [0, 40]) {
    for (const startY of [0, SHORTS_SYSTEM_GESTURE_TOP_PX]) {
      withHarness(h => {
        h.root.scrollTop = SLIDE_HEIGHT * 2;
        h.pointerDown(200, viewportTop + startY);
        h.tick(16);
        h.pointerMove(200, 100);
        h.tick(16);
        h.pointerMove(200, 700);
        h.pointerUp(200, 700);
        assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 2);
        assert.equal(h.gestureActive, false);
        assert.deepEqual(h.capturedPointers, []);
        assert.deepEqual(h.prevented, { touchmove: 0, touchend: 0 });
        assert.equal(h.clickGuardActive(), false);

        flickToNext(h);
        h.endTransition();
        assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 3);
      }, { viewportTop });
    }
  }
});

test("blur rolls back an unfinished swipe and clears pointers with missing end events", () => {
  withHarness(h => {
    h.pointerDown(200, 800);
    h.tick(16);
    h.pointerMove(200, 780);
    h.tick(16);
    h.pointerMove(200, 100);
    h.blur();
    h.pointerMove(200, 50);
    assert.equal(h.gestureActive, false);
    assert.equal(h.gestureEndReason, "cancel");
    assert.equal(h.awaitingTransition, false);
    h.endTransition();
    assert.equal(h.root.scrollTop, 0);
    assert.equal(h.translate, 0);

    h.pointerDown(200, 700, { id: SECOND_POINTER });
    h.tick(16);
    h.pointerMove(200, 670, SECOND_POINTER);
    h.tick(16);
    h.pointerMove(200, 620, SECOND_POINTER);
    h.pointerUp(200, 620, SECOND_POINTER);
    h.endTransition();
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
  });
});

test("grabbing a flying slide freezes it at the frame it is actually on", () => {
  withHarness((h) => {
    flickToNext(h, 800);
    h.setLiveTranslate(400);

    h.pointerDown(200, 500);
    assert.equal(h.translate, 400);
    assert.equal(h.awaitingTransition, false);

    h.tick(16);
    h.pointerMove(200, 470);
    h.tick(16);
    h.pointerMove(200, 440);
    h.pointerUp(200, 440);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 2);
    h.endTransition();
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 2);
    assert.equal(h.transformStyle, "");
  });
});

test("tapping to stop a flying slide still lands on a video", () => {
  withHarness((h) => {
    flickToNext(h, 800);
    h.setLiveTranslate(400);

    h.pointerDown(200, 500);
    h.tick(40);
    h.pointerUp(200, 500);
    assert.equal(h.prevented.touchend, 2);
    h.endTransition();
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
    assert.equal(h.transformStyle, "");
  });
});

test("a queue trim mid-flight lands on the same video, in new coordinates", () => {
  withHarness((h) => {
    h.root.scrollTop = SLIDE_HEIGHT * 3;
    flickToNext(h, 800);
    assert.ok(h.awaitingTransition);

    h.trimLeading(2);
    h.endTransition();

    assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 2);
    assert.equal(h.translate, 0);
  });
});

test("a queue trim mid-drag keeps the finger tracking continuous", () => {
  withHarness((h) => {
    h.root.scrollTop = SLIDE_HEIGHT * 3;
    h.pointerDown(200, 800);
    h.tick(16);
    h.pointerMove(200, 780);
    h.tick(16);
    h.pointerMove(200, 700);
    assert.equal(h.translate, -80);

    h.trimLeading(2);
    h.tick(16);
    h.pointerMove(200, 680);
    assert.equal(h.translate, -100);
  });
});

test("programmatic navigation uses the step animation and never retargets one in flight", () => {
  withHarness((h) => {
    assert.equal(h.goTo(1), true);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);

    h.setLiveTranslate(SLIDE_HEIGHT * 0.5);
    assert.equal(h.goTo(2), false);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);

    h.endTransition();
    assert.equal(h.goTo(2), true);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 2);
  });
});

test("a resize mid-flight drops the stale target and realigns", () => {
  withHarness((h) => {
    flickToNext(h, 800);
    h.setLiveTranslate(-400);
    h.resize();
    assert.equal(h.root.scrollTop, 0);
    assert.equal(h.translate, 0);
    assert.equal(h.awaitingTransition, false);
  });
});

test("the click a vertical swipe leaves behind never pauses the video", () => {
  withHarness((h) => {
    assert.equal(h.clickGuardActive(), false);
    flickToNext(h);
    assert.equal(h.clickGuardActive(), true);
    assert.equal(h.fireClick(), true);
    assert.equal(h.clickGuardActive(), false);
  });
});

test("a deliberate tap right after a swipe still reaches the video", () => {
  withHarness((h) => {
    flickToNext(h);
    assert.equal(h.clickGuardActive(), true);
    h.pointerDown(200, 500);
    assert.equal(h.clickGuardActive(), false);
    assert.equal(h.fireClick(), false);
  });
});

test("three successive trackpad swipes stop at the third video despite an uneven tail", () => {
  const tails = [
    [12, 12, 8, 4, 2],
    [32, 2, 24, 24, 16, 8, 2],
    [32, 2, 24, 28, 16, 8, 2],
  ];
  for (const tail of tails) {
    withHarness((h) => {
      for (let index = 1; index <= 3; index += 1) {
        for (const delta of [12, 18]) {
          h.advance(16);
          h.wheel(delta);
        }
        assert.equal(h.root.scrollTop, SLIDE_HEIGHT * index);

        for (const delta of [30, 24, 18, 12, 8, 5, 3, 2]) {
          h.advance(32);
          h.wheel(delta);
        }
        h.endTransition();
      }

      for (const delta of tail) {
        h.advance(16);
        h.wheel(delta);
      }
      h.advance(1_000);
      assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 3, "the last swipe must not advance twice");
      assert.equal(h.awaitingTransition, false);

      h.wheel(100);
      assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 4, "a fresh swipe must still work");
    });
  }
});

test("a deliberate reverse trackpad swipe is not swallowed by the previous tail", () => {
  withHarness((h) => {
    h.wheel(100);
    h.endTransition();
    for (const delta of [20, 12, 6]) {
      h.tick(100);
      h.wheel(delta);
    }
    h.tick(16);
    h.wheel(-12);
    h.tick(16);
    h.wheel(-14);
    assert.equal(h.root.scrollTop, 0);
  });
});

test("a lost wheel transitionend unlocks without replaying the inertia tail", () => {
  withHarness((h) => {
    h.wheel(100);
    for (let index = 0; index < 10; index += 1) {
      h.advance(50);
      h.wheel(6);
    }
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
    assert.equal(h.awaitingTransition, false);
    assert.equal(h.transformStyle, "");
    h.tick(400);
    h.wheel(100);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT * 2);
  });
});

test("pinch zoom keeps its own wheel, everything else is taken over", () => {
  withHarness((h) => {
    h.wheel(300, { ctrlKey: true });
    assert.equal(h.root.scrollTop, 0);

    h.tick(500);
    h.wheel(300, { target: progress });
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
  });
});

test("document scroll drift is observed and corrected on the viewport", () => {
  const harness = createHarness({ usesDocumentScroll: true });
  try {
    harness.setExternalScrollTop(SLIDE_HEIGHT + 137);
    harness.scroll();
    assert.equal(harness.scrollTop, SLIDE_HEIGHT + 137);

    harness.advance(200);
    assert.equal(harness.scrollTop, SLIDE_HEIGHT);
    harness.endTransition();
  } finally {
    harness.destroy();
  }
  assert.equal(harness.hasListeners(), false);
});

test("the guard never fights an animation or a finger", () => {
  withHarness((h) => {
    h.wheel(100);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);
    h.scroll();
    h.advance(200);
    assert.equal(h.root.scrollTop, SLIDE_HEIGHT);

    h.endTransition();
    h.tick(500);
    h.pointerDown(200, 800);
    h.tick(16);
    h.pointerMove(200, 780);
    h.tick(16);
    h.pointerMove(200, 600);
    const dragged = h.translate;
    h.scroll();
    h.advance(200);
    assert.equal(h.translate, dragged);
  });
});

test("the wheel is ignored while a finger is still down", () => {
  withHarness((h) => {
    h.pointerDown(200, 800);
    h.tick(16);
    h.pointerMove(200, 780);
    h.tick(16);
    h.pointerMove(200, 700);
    const dragged = h.translate;
    h.wheel(300);
    assert.equal(h.translate, dragged);
    assert.equal(h.root.scrollTop, 0);
  });
});
