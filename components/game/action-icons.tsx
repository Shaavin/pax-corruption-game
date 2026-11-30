/**
 * Line icons for kinds of move: the special-action cards beside the hand and the corner marks on
 * the log's tiles share them, so a move looks the same where you make it and where it's logged.
 */
import type { ReactNode } from "react";

function Icon({ children }: { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className="size-full"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      {children}
    </svg>
  );
}

/** Recruit. */
export function FlagIcon() {
  return (
    <Icon>
      <path d="M5 21V4" />
      <path d="M5 4h11l-2 4 2 4H5" fill="currentColor" fillOpacity="0.25" />
    </Icon>
  );
}

/** Construct a monument. */
export function ColumnsIcon() {
  return (
    <Icon>
      <path d="M3 9l9-5 9 5" fill="currentColor" fillOpacity="0.25" />
      <path d="M5 10v8M9.7 10v8M14.3 10v8M19 10v8M3 21h18" />
    </Icon>
  );
}

/** Propose a policy. */
export function ScrollIcon() {
  return (
    <Icon>
      <path d="M7 4h11v13a3 3 0 0 1-3 3H6a3 3 0 0 1-3-3v-1h11v1a3 3 0 0 0 3 3" fill="currentColor" fillOpacity="0.2" />
      <path d="M7 4a2 2 0 0 0-2 2v10M10 8h5M10 12h5" />
    </Icon>
  );
}

/** Seat a Senator. */
export function SeatIcon() {
  return (
    <Icon>
      <path d="M7 4h10v8H7z" fill="currentColor" fillOpacity="0.25" />
      <path d="M5 12h14v3H5zM7 15v5M17 15v5" />
    </Icon>
  );
}

/** Fund a monument. */
export function CoinIcon() {
  return (
    <Icon>
      <ellipse cx="12" cy="7" rx="7" ry="3" fill="currentColor" fillOpacity="0.25" />
      <path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5" />
    </Icon>
  );
}

/** Victory. */
export function CrownIcon() {
  return (
    <Icon>
      <path d="M3 8l4.5 4L12 5l4.5 7L21 8l-2 10H5L3 8z" fill="currentColor" fillOpacity="0.3" />
    </Icon>
  );
}

/** A card's ability (a free action, a swap, a retrieval…). */
export function BoltIcon() {
  return (
    <Icon>
      <path d="M13 2L4 14h7l-1 8 9-12h-7l1-8z" fill="currentColor" fillOpacity="0.3" />
    </Icon>
  );
}

/** A card played to a district. */
export function PlayIcon() {
  return (
    <Icon>
      <rect x="6.5" y="2.5" width="11" height="15" rx="2" fill="currentColor" fillOpacity="0.3" />
      <path d="M3 21h18M9.5 7.5h5" />
    </Icon>
  );
}

/** Taken or bought from the Market. */
export function BasketIcon() {
  return (
    <Icon>
      <path d="M3.5 10h17l-2.2 10H5.7z" fill="currentColor" fillOpacity="0.25" />
      <path d="M8 10l4-6 4 6M9.5 13.5v3M14.5 13.5v3" />
    </Icon>
  );
}

/** Discarded, or out of the game. */
export function DiscardIcon() {
  return (
    <Icon>
      <path d="M12 3v10M8 9.5l4 4 4-4" />
      <path d="M4 15v4.5h16V15" fill="currentColor" fillOpacity="0.2" />
    </Icon>
  );
}

/** A General Election. */
export function BallotIcon() {
  return (
    <Icon>
      <path d="M9 3.5h6v8H9z" />
      <path d="M4 11h16v9.5H4z" fill="currentColor" fillOpacity="0.25" />
      <path d="M8 11h8" />
    </Icon>
  );
}

/** A decree. */
export function SealIcon() {
  return (
    <Icon>
      <circle cx="12" cy="9.5" r="6" fill="currentColor" fillOpacity="0.25" />
      <path d="M8.8 14.6 7.5 21l3-1.6M15.2 14.6l1.3 6.4-3-1.6" />
    </Icon>
  );
}

/** A party leader. */
export function PersonIcon() {
  return (
    <Icon>
      <circle cx="12" cy="8" r="4" fill="currentColor" fillOpacity="0.25" />
      <path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" />
    </Icon>
  );
}

/** A world power's relations (Legacy & Diplomacy). */
export function GlobeIcon() {
  return (
    <Icon>
      <circle cx="12" cy="12" r="9" fill="currentColor" fillOpacity="0.2" />
      <ellipse cx="12" cy="12" rx="4" ry="9" />
      <path d="M3 12h18" />
    </Icon>
  );
}
