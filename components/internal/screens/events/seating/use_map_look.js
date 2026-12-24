"use client";

import { useCallback, useMemo } from "react";
import { useTheme } from "next-themes";

import { isStanding } from "@/lib/seating/zones";

import { noteInLabel } from "../seat_words";
import { CHOSEN, PARTLY_CHOSEN, fade, neutralsFor } from "./colors";
import { STATUS_WORDS, isFree, mainLevel, personOf } from "./seat_state";
import { seatName } from "./selection";

// A chosen seat glows, which slows the canvas and blurs together once there are more than this many.
const GLOW_LIMIT = 60;

const OFFICE_COLOR = { sold: "#30a890", given: "#8546e8", checkout: "#d48140" };

// How the map is coloured and labelled in each mode, and the key that goes with it. `lit` is the set of seats drawn as chosen.
export function useMapLook({ mode, index, facts, lit, ticketNames }) {
  const { resolvedTheme } = useTheme();
  const neutral = useMemo(() => neutralsFor(resolvedTheme === "light"), [resolvedTheme]);

  const litBySection = useMemo(() => {
    const counts = new Map();
    for (const id of lit) {
      const sectionId = index.seatById.get(id)?.sectionId;
      if (sectionId) counts.set(sectionId, (counts.get(sectionId) || 0) + 1);
    }
    return counts;
  }, [lit, index]);

  const chosenState = lit.size > GLOW_LIMIT ? "chosen" : "selected";
  const stateOf = useCallback((seat) => (lit.has(seat.id) ? chosenState : facts.statusOf(seat)), [lit, chosenState, facts]);

  const colorOf = useCallback(
    (seat, state) => {
      if (state === "selected" || state === "chosen") return CHOSEN;
      const status = facts.statusOf(seat);
      if (mode === "levels") {
        const color = facts.levelOf(seat)?.color || (facts.ticketIdsOf(seat).length ? neutral.open : neutral.faint);
        return isFree(status) || color === neutral.faint ? color : fade(color);
      }
      if (mode === "holds") {
        if (status === "held") return facts.holdOf(seat)?.color || neutral.hold;
        return isFree(status) ? neutral.open : neutral.faint;
      }
      return OFFICE_COLOR[status] || (status === "held" ? neutral.hold : neutral.open);
    },
    [mode, facts, neutral],
  );

  const sellsText = useCallback(
    (seat) => {
      const names = facts.ticketIdsOf(seat).map((id) => ticketNames.get(id)).join(", ");
      const level = facts.levelOf(seat);
      if (level) return `${level.name}: ${names || "no ticket"}`;
      return names ? `${names} (section ticket)` : "not for sale";
    },
    [facts, ticketNames],
  );

  const labelOf = useCallback(
    (seat) => {
      const status = facts.statusOf(seat);
      const hold = facts.holdOf(seat);
      const words = status === "held" && hold ? `held under ${hold.name}` : STATUS_WORDS[status];
      const parts = [seatName(index, seat)];
      if (mode === "levels") parts.push(sellsText(seat), isFree(status) ? "" : words);
      else parts.push(words, mode === "office" && (status === "sold" || status === "given") ? personOf(facts.assignmentOf(seat)) : "");
      return [...parts, noteInLabel(seat)].filter(Boolean).join(" · ");
    },
    [mode, facts, index, sellsText],
  );

  const sectionMeta = useCallback(
    (section) => {
      if (isStanding(section)) return { available: section.ticketPlacesLeft ?? section.capacity ?? 0, unit: "place" };
      const counts = facts.sectionCounts.get(section.id);
      if (!counts) return {};
      const notes = [];
      if (mode === "levels") {
        const spread = facts.sectionLevels.get(section.id);
        const names = facts.levels.filter((level) => spread.has(level.id)).map((level) => level.name);
        if (spread.has("")) names.push(ticketNames.get(facts.sectionTicket.get(section.id)) || "not for sale");
        notes.push(names.length > 3 ? `${names.slice(0, 3).join(", ")} and ${names.length - 3} more` : names.join(", "));
      }
      if (mode === "holds" && counts.held) notes.push(`${counts.held} held`);
      if (mode === "office" && counts.sold + counts.given) notes.push(`${counts.sold + counts.given} sold or given`);
      if (litBySection.has(section.id)) notes.push(`${litBySection.get(section.id)} chosen`);
      // The chart greys out a section with 0 left, which would hide that it's chosen; leaving the count out still reads as 0.
      return { available: counts.open || undefined, price: notes.join(" · ") };
    },
    [mode, facts, litBySection, ticketNames],
  );

  const colorBySectionId = useMemo(() => {
    const colors = {};
    for (const [sectionId, counts] of facts.sectionCounts) {
      const chosen = litBySection.get(sectionId) || 0;
      if (chosen) colors[sectionId] = { hex: chosen === counts.total ? CHOSEN : PARTLY_CHOSEN };
      else if (mode === "levels") colors[sectionId] = { hex: mainLevel(facts, sectionId)?.color || neutral.open };
      else colors[sectionId] = { hex: mode === "holds" && counts.held === counts.total ? neutral.hold : neutral.open };
    }
    return colors;
  }, [mode, facts, litBySection, neutral]);

  const legend = useMemo(() => {
    const chosen = { label: "Chosen", color: CHOSEN };
    if (mode === "levels")
      return [
        ...facts.levels.map((level) => ({ label: level.name, color: level.color, key: level.id })),
        { label: "No level, sells its section's ticket", color: neutral.open },
        { label: "Not for sale", color: neutral.faint },
        chosen,
      ];
    if (mode === "holds")
      return [
        ...facts.holds.map((hold) => ({ label: hold.name, color: hold.color, key: hold.id })),
        { label: "Plain hold", color: neutral.hold },
        { label: "Open", color: neutral.open },
        { label: "Sold, given or in a checkout", color: neutral.faint },
        chosen,
      ];
    return [
      { label: "Sold", color: OFFICE_COLOR.sold },
      { label: "Given away", color: OFFICE_COLOR.given },
      { label: "In a checkout", color: OFFICE_COLOR.checkout },
      { label: "Held", color: neutral.hold },
      { label: "Open", color: neutral.open },
      chosen,
    ];
  }, [mode, facts, neutral]);

  return { stateOf, colorOf, labelOf, sectionMeta, colorBySectionId, legend, sellsText, neutral };
}
