import { ArrowLeftRight, CirclePlay, SlidersHorizontal } from "lucide-react";
import type { NavSection } from "../types";

const ITEMS: Array<{ id: NavSection; label: string; icon: typeof CirclePlay }> = [
  { id: "runway", label: "Transfer", icon: ArrowLeftRight },
  { id: "media", label: "Media", icon: CirclePlay },
  { id: "settings", label: "Settings", icon: SlidersHorizontal },
];

/** Floating pill nav: the active tab widens into an orange capsule. */
export function BottomNav({
  activeNav,
  onSelectNav,
}: {
  activeNav: NavSection;
  onSelectNav: (nav: NavSection) => void;
}) {
  return (
    <nav className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-[max(env(safe-area-inset-bottom),14px)]">
      <div className="pointer-events-auto flex w-full max-w-[520px] items-center gap-1 rounded-full bg-[#141414] p-1.5 shadow-[0_20px_50px_-24px_rgba(0,0,0,0.95)] ring-1 ring-white/[0.06]">
        {ITEMS.map(({ id, label, icon: Icon }) => {
          const active = activeNav === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => onSelectNav(id)}
              aria-current={active ? "page" : undefined}
              className={
                active
                  ? "flex flex-1 items-center justify-center gap-2 rounded-full bg-beam py-3 text-[13px] font-bold text-[#141414]"
                  : "flex flex-1 flex-col items-center justify-center gap-1 py-1.5 text-[11px] font-medium text-ash transition-colors"
              }
            >
              <Icon
                className={active ? "h-[18px] w-[18px]" : "h-5 w-5"}
                strokeWidth={active ? 2.4 : 1.8}
              />
              <span>{label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
