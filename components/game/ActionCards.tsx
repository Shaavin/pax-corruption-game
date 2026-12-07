"use client";

import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { useNotice } from "./notice";
import { usePeek, type PeekCard } from "./peek";
import { BoltIcon, CoinIcon, ColumnsIcon, CrownIcon, FlagIcon, ScrollIcon, SeatIcon } from "./action-icons";
import { NetworkIcon } from "./NetworkIcon";

export type ActionCardKind = "recruit" | "construct" | "propose" | "senate" | "fund" | "declare" | "free" | "network";

/** A special action shown as a card beside the hand (recruit, construct, free actions…). */
export type ActionCardSpec = {
  id: string;
  kind: ActionCardKind;
  title: string;
  /** One line on what it does; also the tooltip. */
  detail: string;
  /** Free actions show the card that grants them, and blow it up on hover or long-press. */
  art?: string;
  peek?: Omit<PeekCard, "anchorX">;
  /** Why it can't be used right now (the card stays visible, dimmed). */
  blockedReason?: string | null;
  /** Its mode is in progress (cards being chosen for it). */
  active?: boolean;
  onClick: () => void;
};

const KIND: Record<ActionCardKind, { tag: string | null; accent: string; icon: ReactNode }> = {
  recruit: { tag: null, accent: "#f0857a", icon: <FlagIcon /> },
  construct: { tag: null, accent: "#c6a56c", icon: <ColumnsIcon /> },
  propose: { tag: null, accent: "#8cc4ec", icon: <ScrollIcon /> },
  senate: { tag: null, accent: "#b9a6e8", icon: <SeatIcon /> },
  fund: { tag: null, accent: "#e0b45c", icon: <CoinIcon /> },
  declare: { tag: "Victory", accent: "#f5c76b", icon: <CrownIcon /> },
  free: { tag: "Free action", accent: "#6ee7a8", icon: <BoltIcon /> },
  network: { tag: "Free action", accent: "#6ee7a8", icon: <NetworkIcon className="aspect-square w-full" /> },
};

type ActionCardsProps = {
  cards: readonly ActionCardSpec[];
  /** "hand": beside the hand on wide screens; "strip": a compact row on phones. */
  variant: "hand" | "strip";
};

export function ActionCards({ cards, variant }: ActionCardsProps) {
  // Touch has no hover tooltips: tapping a dimmed card says why it can't be used.
  const notify = useNotice();

  if (cards.length === 0) return null;
  return (
    <div className="relative" data-tour="action-cards">
      <ul
        aria-label="Special actions"
        className={variant === "hand" ? "flex items-end gap-2" : "flex items-end gap-1.5 overflow-x-auto px-2 pt-1.5 pb-1 [scrollbar-width:none]"}
      >
        {cards.map((card) => (
          <li key={card.id} className="shrink-0">
            <ActionCard
              card={card}
              variant={variant}
              onBlocked={() => notify(`${card.title}: ${card.blockedReason}`)}
            />
          </li>
        ))}
      </ul>
    </div>
  );
}

function ActionCard({
  card,
  variant,
  onBlocked,
}: {
  card: ActionCardSpec;
  variant: ActionCardsProps["variant"];
  onBlocked: () => void;
}) {
  const kind = KIND[card.kind];
  const blocked = Boolean(card.blockedReason);
  const hint = blocked ? `${card.blockedReason}` : card.active ? `${card.detail} (tap again to cancel)` : card.detail;
  const width = variant === "hand" ? "w-[calc(var(--card-hand)*0.86)]" : "w-[3.6rem]";
  const { setPeek } = usePeek();
  const pressTimer = useRef<number | null>(null);
  const longPressed = useRef(false);
  const peek = card.peek;
  const showPeek = (element: HTMLElement) => {
    if (!peek) return;
    const box = element.getBoundingClientRect();
    setPeek({ ...peek, anchorX: box.left + box.width / 2 });
  };
  const clearPress = () => {
    if (pressTimer.current !== null) window.clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  useEffect(() => clearPress, []);

  return (
    <button
      type="button"
      title={peek ? undefined : hint}
      aria-label={`${card.title}: ${hint}`}
      aria-pressed={card.active ? true : undefined}
      aria-disabled={blocked || undefined}
      onClick={() => {
        if (longPressed.current) {
          // The long press showed the card; don't also use it.
          longPressed.current = false;
          return;
        }
        if (peek) setPeek(null);
        if (blocked) onBlocked();
        else card.onClick();
      }}
      onMouseEnter={peek ? (event) => showPeek(event.currentTarget) : undefined}
      onMouseLeave={peek ? () => setPeek(null) : undefined}
      onPointerDown={
        peek
          ? (event) => {
              longPressed.current = false;
              if (event.pointerType === "mouse") return;
              const target = event.currentTarget;
              clearPress();
              pressTimer.current = window.setTimeout(() => {
                longPressed.current = true;
                showPeek(target);
              }, 420);
            }
          : undefined
      }
      onPointerUp={peek ? clearPress : undefined}
      onPointerCancel={peek ? clearPress : undefined}
      onContextMenu={peek ? (event) => event.preventDefault() : undefined}
      style={{ "--accent": kind.accent } as CSSProperties}
      className={[
        "group relative block aspect-[825/1125] overflow-hidden rounded-[0.45em] text-left transition duration-150",
        width,
        "bg-[radial-gradient(120%_80%_at_50%_0%,#232b38_0%,#10141b_70%)]",
        "shadow-[0_0_0_2px_var(--accent),0_0_0_4px_#0b0e13,0_0_0_5px_color-mix(in_srgb,var(--accent)_45%,transparent),0_8px_18px_rgba(0,0,0,0.55)]",
        blocked
          ? "cursor-not-allowed opacity-45 saturate-50"
          : card.active
            ? "cursor-pointer -translate-y-3 shadow-[0_0_0_2px_var(--accent),0_0_0_4px_#0b0e13,0_0_0_5px_var(--accent),0_0_22px_color-mix(in_srgb,var(--accent)_70%,transparent)]"
            : "cursor-pointer hover:-translate-y-2 hover:shadow-[0_0_0_2px_var(--accent),0_0_0_4px_#0b0e13,0_0_0_5px_var(--accent),0_0_16px_color-mix(in_srgb,var(--accent)_55%,transparent)]",
      ].join(" ")}
    >
      {card.art ? (
        // eslint-disable-next-line @next/next/no-img-element -- small decorative crop of a card already on screen
        <img src={card.art} alt="" className="absolute inset-0 h-full w-full object-cover object-top opacity-55" />
      ) : null}
      <span aria-hidden className="absolute inset-0 bg-gradient-to-b from-black/10 via-black/30 to-black/85" />

      {/* Title first: on wide screens the bottom of the card sits below the edge, like the hand. */}
      <span className="relative flex h-full flex-col items-center gap-[6%] p-[7%] text-center">
        {kind.tag ? (
          <span
            className="w-full truncate rounded-sm py-px text-[0.42rem] leading-tight font-bold tracking-[0.1em] uppercase"
            style={{ color: kind.accent, background: "color-mix(in srgb, var(--accent) 16%, transparent)" }}
          >
            {kind.tag}
          </span>
        ) : null}
        <span
          className={[
            "w-full leading-[1.1] font-semibold text-stone-50 [text-shadow:0_1px_3px_#000]",
            variant === "hand" ? "text-[0.66rem]" : "text-[0.5rem]",
          ].join(" ")}
        >
          {card.title}
        </span>
        {card.art ? null : (
          <span aria-hidden className="mt-[4%] w-[44%] text-[var(--accent)] drop-shadow-[0_0_8px_var(--accent)]">
            {kind.icon}
          </span>
        )}
      </span>
    </button>
  );
}
