interface ObservedAnimation {
  intersecting: boolean;
  setRunning: (running: boolean) => void;
}

const animations = new Map<Element, ObservedAnimation>();
let observer: IntersectionObserver | null = null;
let reducedMotion: MediaQueryList | null = null;

function updateAnimation(animation: ObservedAnimation) {
  animation.setRunning(
    animation.intersecting && document.visibilityState === "visible" && !reducedMotion?.matches,
  );
}

function updateAnimations() {
  for (const animation of animations.values()) updateAnimation(animation);
}

function observe(element: Element, setRunning: ObservedAnimation["setRunning"]) {
  setRunning(false);
  if (typeof IntersectionObserver === "undefined") return;

  if (observer === null) {
    reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    reducedMotion.addEventListener("change", updateAnimations);
    document.addEventListener("visibilitychange", updateAnimations);
    observer = new IntersectionObserver((entries, source) => {
      if (source !== observer) return;
      for (const entry of entries) {
        const animation = animations.get(entry.target);
        if (!animation) continue;
        animation.intersecting = entry.isIntersecting;
        updateAnimation(animation);
      }
    });
  }

  const animation = { intersecting: false, setRunning };
  animations.set(element, animation);
  observer.observe(element);

  return () => {
    if (animations.get(element) !== animation) return;
    animations.delete(element);
    observer?.unobserve(element);
    setRunning(false);
    if (animations.size === 0) {
      observer?.disconnect();
      observer = null;
      reducedMotion?.removeEventListener("change", updateAnimations);
      reducedMotion = null;
      document.removeEventListener("visibilitychange", updateAnimations);
    }
  };
}

export function observeVisibleAnimation(element: HTMLElement | SVGElement | null) {
  if (element === null) return;
  return observe(element, (running) => {
    element.style.setProperty("--visible-animation-state", running ? "running" : "paused");
    element.style.setProperty("--visible-animation-will-change", running ? "transform" : "auto");
  });
}

type TimerDraw = (now: number) => void;

/** Marks that move together, on one timer that runs only while one of them shows. */
function drawEvery(tickMs: number) {
  const drawing = new Map<Element, TimerDraw>();
  let timer: number | undefined;
  const drawAll = () => {
    const now = performance.now();
    for (const draw of drawing.values()) draw(now);
  };
  return (element: Element, draw: TimerDraw) =>
    observe(element, (running) => {
      if (running) drawing.set(element, draw);
      else drawing.delete(element);
      if (drawing.size > 0) timer ??= window.setInterval(drawAll, tickMs);
      else {
        window.clearInterval(timer);
        timer = undefined;
      }
    });
}

/**
 * Moves a mark that stays up while an agent works. Every move costs a frame, so marks move in few
 * steps. An endless CSS animation, even a stepped one, wakes the compositor on every display refresh.
 */
export const drawOnTimer = drawEvery(200);
const stepOnTimer = drawEvery(400);

/** Turns a mark by one of its parts at a time. */
export function turnInSteps(element: HTMLElement | SVGElement | null, stepDegrees = 45) {
  if (element === null) return;
  let angle = 0;
  return stepOnTimer(element, () => {
    angle = (angle + stepDegrees) % 360;
    element.style.transform = `rotate(${angle}deg)`;
  });
}
