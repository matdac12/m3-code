import { cn } from "~/lib/utils";
import { drawOnTimer, turnOnTimer } from "~/lib/visibleAnimation";
import type { WorkEntryIconName } from "./TimelineToolActivityIcon";

export type ActivityMarkKind = "work" | "think" | "look" | "command" | "edit";

export function activityMarkKind(icon: WorkEntryIconName): ActivityMarkKind {
  switch (icon) {
    case "brain":
      return "think";
    case "eye":
    case "search":
    case "globe":
    case "browser":
      return "look";
    case "terminal":
    case "code":
      return "command";
    case "square-pen":
      return "edit";
    default:
      return "work";
  }
}

type Draw = (parts: HTMLCollection, elapsedMs: number) => void;

/** Eases 0 to 1 and back once per cycle. */
const wave = (turns: number) => (1 - Math.cos(turns * 2 * Math.PI)) / 2;
const ramp = (value: number) => Math.min(1, Math.max(0, value));
const ease = (value: number) => wave(ramp(value) / 2);

// Each cycle starts from the mark's still drawing, so a new step never starts mid-move.
const marks: Record<Exclude<ActivityMarkKind, "work">, { draw: Draw; still: React.ReactNode }> = {
  think: {
    draw: (dots, elapsedMs) => {
      for (let index = 0; index < dots.length; index += 1) {
        const lit = wave(0.5 + elapsedMs / 1500 - index * 0.18);
        dots[index]!.setAttribute("opacity", (0.25 + 0.75 * lit).toFixed(2));
      }
    },
    still: [3.25, 8, 12.75].map((cx, index) => (
      <circle
        key={cx}
        cx={cx}
        cy="8"
        r="1.5"
        fill="currentColor"
        stroke="none"
        opacity={1 - index * 0.25}
      />
    )),
  },
  look: {
    draw: ([lens], elapsedMs) => {
      const angle = (elapsedMs / 2400) * 2 * Math.PI;
      const x = 1.25 * Math.sin(angle);
      const y = 1.25 * (1 - Math.cos(angle));
      lens!.setAttribute("transform", `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    },
    still: <path d="M11 6.25a4 4 0 1 1-8 0a4 4 0 0 1 8 0M9.9 9.15l3 3" />,
  },
  command: {
    draw: ([, cursor], elapsedMs) => {
      const at = (elapsedMs % 1200) / 1200;
      const hidden = ease((at - 0.45) / 0.1) - ease((at - 0.9) / 0.1);
      cursor!.setAttribute("opacity", (1 - 0.85 * hidden).toFixed(2));
    },
    still: (
      <>
        <path d="M3 4.25L6.75 8L3 11.75" />
        <path d="M8.75 11.75h4.5" />
      </>
    ),
  },
  edit: {
    draw: ([, line, pencil], elapsedMs) => {
      const at = (elapsedMs % 2000) / 2000;
      const written = 5 * ease(at / 0.6);
      const back = ease((at - 0.7) / 0.3);
      line!.setAttribute("d", `M3 13.5h${written.toFixed(2)}`);
      line!.setAttribute("opacity", (1 - back).toFixed(2));
      const x = written * (1 - back);
      pencil!.setAttribute("transform", `translate(${x.toFixed(2)} 0)`);
    },
    still: (
      <>
        <path d="M3 13.5h10" opacity="0.3" />
        <path d="M3 13.5h0" />
        <path d="M3 10.75l.5-2.25l5-5l1.75 1.75l-5 5z" />
      </>
    ),
  },
};

const trackMark = (svg: SVGSVGElement | null) => {
  if (!svg) return;
  const { draw } = marks[svg.dataset.mark as keyof typeof marks];
  const start = performance.now();
  return drawOnTimer(svg, (now) => draw(svg.children, now - start));
};

const turnMark = (svg: SVGSVGElement | null) => turnOnTimer(svg, 3200);
// Lit ahead, faint behind, so the turning shows at 12 pixels too.
const RING = [0.45, 0.45, 0.45, 0.6, 0.75, 0.9, 1, 1];

/** The ring for work in general. The sidebar's working rows and the bubble share it. */
export function WorkingMark({ radius = 7.25, className }: { className?: string; radius?: number }) {
  return (
    <svg
      ref={turnMark}
      aria-hidden
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.25"
      // oxlint-disable-next-line shadcn/no-unknown-classes -- themes color the working symbol by its icon name
      className={cn("lucide-circle-dashed will-change-transform", className)}
    >
      {RING.map((opacity, index) => (
        <circle
          // oxlint-disable-next-line react/no-array-index-key -- the dashes never move
          key={index}
          cx="8"
          cy="8"
          r={radius}
          pathLength={RING.length}
          strokeDasharray={`0.6 ${RING.length}`}
          strokeDashoffset={-index}
          opacity={opacity}
        />
      ))}
    </svg>
  );
}

/** Says what kind of step the agent is on. Every kind has the same box and stroke. */
export function ActivityMark({ kind }: { kind: ActivityMarkKind }) {
  return (
    <span aria-hidden data-activity="mark">
      {kind === "work" ? (
        <WorkingMark radius={5.5} />
      ) : (
        <svg
          key={kind}
          ref={trackMark}
          data-mark={kind}
          viewBox="0 0 16 16"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.25"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {marks[kind].still}
        </svg>
      )}
    </span>
  );
}
