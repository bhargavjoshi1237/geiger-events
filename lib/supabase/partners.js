"use client";

import { conferenceApi } from "./conference";
import { partnerFigures } from "./conference_links";

const NONE = { visits: 0, leads: 0 };

// The records API with what each sponsor, room or package really has beside it: measured visits and leads, and how many sponsors took a package.
export const partnersApi = {
  ...conferenceApi,
  async list(projectId, module) {
    const [rows, figures, sponsors] = await Promise.all([
      conferenceApi.list(projectId, module), module === "package" ? null : partnerFigures(projectId), module === "sponsor" ? null : conferenceApi.list(projectId, "sponsor"),
    ]);
    if (!rows) return rows;
    const byId = new Map((sponsors || []).map((s) => [s.id, s]));
    return rows.map((r) => ({
      ...r,
      _figures: (figures && (figures.get(module === "sponsor_room" && r.config?.sponsorId ? r.config.sponsorId : r.id) || NONE)) || null,
      _sponsor: byId.get(r.config?.sponsorId)?.name || "",
      _sold: (sponsors || []).filter((s) => s.config?.packageId === r.id).length,
    }));
  },
};
