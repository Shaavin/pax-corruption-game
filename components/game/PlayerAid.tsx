"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { DISTRICT_LABEL, districtOverviewArt } from "./Lane";
import { EXPANSION_TERMS, TERMS } from "./terms";
import type { DistrictId } from "@/lib/cards/schema";
import { EXPANSION_RULEBOOK_URL, RULEBOOK_URL } from "@/lib/site";

/** The printed player aid (Actions and Victories sides) side by side, the four District Overviews, and the terms. */
export function PlayerAid({ onClose, expansion = false }: { onClose: () => void; expansion?: boolean }) {
  const base = expansion ? "/cards/expansion/aids" : "/cards/aids";
  const [tab, setTab] = useState<"aid" | "districts" | "terms">("aid");
  const terms = expansion ? [...TERMS, ...EXPANSION_TERMS] : TERMS;
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <div
      className="absolute inset-0 z-[60] flex items-center justify-center bg-black/80 p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Player aid"
        className="flex max-h-full w-full max-w-5xl flex-col items-center gap-3"
        onClick={(event) => event.stopPropagation()}
      >
        <div role="tablist" aria-label="Player aid" className="flex rounded-full bg-white/[0.08] p-1 ring-1 ring-white/10">
          {(
            [
              ["aid", "Player aid"],
              ["districts", "Districts"],
              ["terms", "Terms"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              onClick={() => setTab(id)}
              className={[
                "cursor-pointer rounded-full px-4 py-1.5 text-xs font-semibold",
                tab === id ? "bg-stone-100 text-stone-950" : "text-stone-300 hover:text-stone-100",
              ].join(" ")}
            >
              {label}
            </button>
          ))}
        </div>
        {tab === "terms" ? (
          <dl className="glass-strong grid max-h-[min(78dvh,40rem)] w-full max-w-3xl gap-x-6 gap-y-3 overflow-y-auto rounded-2xl p-5 text-sm sm:grid-cols-2">
            {terms.map((entry) => (
              <div key={entry.term}>
                <dt className="font-semibold text-stone-100">{entry.term}</dt>
                <dd className="mt-0.5 leading-snug text-stone-300">{entry.meaning}</dd>
              </div>
            ))}
          </dl>
        ) : tab === "districts" ? (
          // How many civil cards of each value every district has, to compare at a glance.
          <div className="grid max-h-[min(78dvh,40rem)] w-full grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-4">
            {(Object.keys(DISTRICT_LABEL) as DistrictId[]).map((district) => (
              <Image
                key={district}
                src={districtOverviewArt(district)}
                alt={`${DISTRICT_LABEL[district]} district overview`}
                width={825}
                height={1125}
                className="h-auto w-full rounded-xl shadow-2xl ring-1 ring-white/10"
              />
            ))}
          </div>
        ) : (
        // On a phone both sides sit in two columns, like the Districts tab; on wider screens they keep their full height.
        <div className="grid max-h-[min(78dvh,40rem)] w-full grid-cols-2 gap-3 overflow-y-auto sm:flex sm:max-h-none sm:items-start sm:justify-center sm:gap-4 sm:overflow-visible">
          {[
            { src: `${base}/actions.png`, alt: "Player aid: actions" },
            { src: `${base}/victories.png`, alt: "Player aid: victories" },
          ].map((side) => (
            <Image
              key={side.src}
              src={side.src}
              alt={side.alt}
              width={825}
              height={1125}
              className="h-auto w-full rounded-xl shadow-2xl ring-1 ring-white/10 sm:h-[min(78dvh,34rem)] sm:w-auto"
              priority
            />
          ))}
        </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-2">
          {/* The full rules, opened in a new tab. */}
          <a
            href={RULEBOOK_URL}
            target="_blank"
            rel="noopener"
            className="rounded-full px-4 py-2 text-sm text-stamp-blue ring-1 ring-stamp-blue/40 hover:bg-stamp-blue/10"
          >
            Rulebook (PDF) ↗
          </a>
          {expansion ? (
            <a
              href={EXPANSION_RULEBOOK_URL}
              target="_blank"
              rel="noopener"
              className="rounded-full px-4 py-2 text-sm text-stamp-blue ring-1 ring-stamp-blue/40 hover:bg-stamp-blue/10"
            >
              Legacy &amp; Diplomacy rules (PDF) ↗
            </a>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="cursor-pointer rounded-full px-5 py-2 text-sm font-semibold text-stone-200 ring-1 ring-white/20 hover:bg-white/8"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
