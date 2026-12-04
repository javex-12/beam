import { useState } from "react";
import { Check, Copy } from "lucide-react";

/** The only toggle in the app: dark track with a lime knob, or orange track with a dark knob. */
export function Switch({
  checked,
  onChange,
  tone = "orange",
  label,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  tone?: "orange" | "lime";
  label: string;
}) {
  const track = checked
    ? tone === "lime"
      ? "bg-[#141414]"
      : "bg-beam"
    : "bg-[#2b2b2b]";
  const knob = checked
    ? tone === "lime"
      ? "bg-lime"
      : "bg-[#141414]"
    : "bg-[#7a766e]";

  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className={`relative h-8 w-[54px] shrink-0 rounded-full p-1 transition-colors duration-200 ${track}`}
    >
      <span
        className={`block h-6 w-6 rounded-full transition-transform duration-200 ${knob}`}
        style={{ transform: checked ? "translateX(22px)" : "translateX(0)" }}
      />
    </button>
  );
}

/** Copy-to-clipboard square used next to the IDs, the public key and the stream URL. */
export function CopyButton({ value, label }: { value: string; label?: string }) {
  const [copied, setCopied] = useState(false);

  const copy = async () => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
    } catch {
      return;
    }
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={label ?? "Copy"}
      className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-card-2 text-ash transition-colors active:bg-[#2a2a2a]"
    >
      {copied ? (
        <Check className="h-4 w-4 text-lime" strokeWidth={2.6} />
      ) : (
        <Copy className="h-4 w-4" strokeWidth={1.9} />
      )}
    </button>
  );
}

/** Header pill: "Not connected" until a link is live. */
export function StatusPill({ online, label }: { online: boolean; label: string }) {
  return (
    <span className="flex h-8 shrink-0 items-center gap-2 rounded-full bg-card px-3.5 text-[12.5px] font-medium text-ash">
      <span
        className={`h-2 w-2 rounded-full ${online ? "bg-lime" : "bg-[#8a867e]"}`}
        aria-hidden="true"
      />
      {label}
    </span>
  );
}
