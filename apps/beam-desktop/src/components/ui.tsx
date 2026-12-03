import { useEffect } from "react";
import { motion, useSpring, useTransform } from "framer-motion";
import type { LinkPhase } from "../types";

/** A numeral that eases between values instead of snapping — telemetry, not a counter. */
export function AnimatedNumber({
  value,
  decimals = 0,
  className,
}: {
  value: number;
  decimals?: number;
  className?: string;
}) {
  const spring = useSpring(value, { stiffness: 110, damping: 22, mass: 0.5 });
  useEffect(() => {
    spring.set(Number.isFinite(value) ? value : 0);
  }, [spring, value]);
  const text = useTransform(spring, (latest) => latest.toFixed(decimals));
  return <motion.span className={className}>{text}</motion.span>;
}

const DOT_COLOR: Record<LinkPhase, string> = {
  online: "bg-live",
  dialing: "bg-signal",
  backoff: "bg-signal/60",
  paused: "bg-faint",
  idle: "bg-faint",
};

export function StatusDot({ phase, size = 6 }: { phase: LinkPhase; size?: number }) {
  const live = phase === "online";
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }}>
      {live && (
        <span
          className="absolute inset-0 rounded-full bg-live/60 beam-breathe"
          aria-hidden="true"
        />
      )}
      <span
        className={`relative rounded-full ${DOT_COLOR[phase]}`}
        style={{ width: size, height: size }}
      />
    </span>
  );
}

/** Compact phase chip used on the beam rail and in the header. */
export function PhaseChip({
  phase,
  children,
}: {
  phase: LinkPhase;
  children: React.ReactNode;
}) {
  const tone =
    phase === "online"
      ? "border-live/30 text-live"
      : phase === "dialing"
        ? "border-signal/40 text-signal"
        : "border-white/10 text-ash";
  return (
    <span
      className={`inline-flex items-center gap-2 rounded-full border bg-ink/90 px-2.5 py-1 font-mono text-[10px] tracking-[0.08em] uppercase ${tone}`}
    >
      <StatusDot phase={phase} size={5} />
      {children}
    </span>
  );
}

export function SectionLabel({
  children,
  aside,
}: {
  children: React.ReactNode;
  aside?: React.ReactNode;
}) {
  return (
    <div className="flex items-center justify-between">
      <span className="label">{children}</span>
      {aside}
    </div>
  );
}
