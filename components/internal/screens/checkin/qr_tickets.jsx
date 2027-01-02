"use client";

import React, { useMemo, useState } from "react";
import { QrCode } from "lucide-react";

import {
  SectionCard,
  SettingsList,
  SettingRow,
  Field,
} from "@/components/internal/shared/screen_kit";
import { Input } from "@geiger/ui/input";
import { CheckinSettingsScreen, RowSelect } from "./checkin_kit";
import { QR_EC_OPTIONS } from "./constants";
import { colorProblem } from "@/lib/checkin/qr_color";
import { qrTicketSvg, logoEligible } from "@/lib/passes/qr_core";

const BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH || "";
const PREVIEW_PX = 160;
const SAMPLE_PAYLOAD = "b7e2c9a1-4f3d-4e6a-9b2c-1a2b3c4d5e6f";

// A real, scannable code with the settings a ticket's own code uses.
function QrPreview({ errorCorrection, showLogo, color }) {
  const svg = useMemo(
    () => qrTicketSvg({ payload: SAMPLE_PAYLOAD, errorCorrection, brandColor: color, showLogo, logoHref: `${BASE_PATH}/logo1.svg`, size: PREVIEW_PX }),
    [errorCorrection, showLogo, color],
  );
  return (
    <div className="flex flex-col items-center gap-3 py-2">
      <div className="rounded-lg border border-border bg-white p-2 [&>svg]:block" style={{ width: PREVIEW_PX + 18, height: PREVIEW_PX + 18 }} dangerouslySetInnerHTML={{ __html: svg }} />
      {showLogo && !logoEligible(errorCorrection) ? (
        <p className="max-w-[200px] text-center text-xs text-text-tertiary">The logo needs Quartile or High error correction to stay scannable, so it&apos;s left out at this level.</p>
      ) : null}
    </div>
  );
}

// Only a colour that scans reaches the settings, because a broken one would break the code on every ticket.
function CodeColor({ value, onChange }) {
  const [draft, setDraft] = useState(value || "");
  const problem = colorProblem(draft);
  return (
    <Field label="Code color" hint="A dark hex color. Leave blank for black." error={problem || undefined}>
      <Input
        value={draft}
        onChange={(e) => {
          const next = e.target.value.trim();
          setDraft(next);
          if (!colorProblem(next)) onChange(next);
        }}
        placeholder="#111111"
      />
    </Field>
  );
}

export function QrTicketsScreen() {
  return (
    <CheckinSettingsScreen
      title="QR Tickets"
      description="How the QR code looks on every ticket: in emails, in the attendee portal and on printed badges."
      icon={QrCode}
      feature="qrTickets"
    >
      {({ slice, set }) => (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-6 lg:col-span-2">
            <SectionCard title="Appearance" description="A change shows on tickets that were already sent, within an hour.">
              <SettingsList>
                <SettingRow
                  title="Error correction"
                  description="Higher levels stay scannable when a code is scuffed or partly covered."
                  control={<RowSelect value={slice.errorCorrection} onChange={(v) => set({ errorCorrection: v })} options={QR_EC_OPTIONS} />}
                />
                <SettingRow
                  title="Show logo in center"
                  description="Puts the Geiger mark in the middle of the code."
                  checked={slice.showLogo}
                  onCheckedChange={(v) => set({ showLogo: v })}
                />
              </SettingsList>
              <div className="mt-4">
                <CodeColor value={slice.brandColor} onChange={(brandColor) => set({ brandColor })} />
              </div>
            </SectionCard>

            <SectionCard title="How the code works">
              <p className="text-sm text-text-secondary">
                Every ticket has one code that stays the same until the ticket is passed on. If someone copies it, the first person to scan it gets in and the
                second is refused, unless you allow re-entry under Check-in App. To make copies useless, turn on Codes that refresh under an event&apos;s Check-in options.
              </p>
            </SectionCard>
          </div>

          <SectionCard title="Preview">
            <QrPreview errorCorrection={slice.errorCorrection} showLogo={slice.showLogo} color={slice.brandColor} />
          </SectionCard>
        </div>
      )}
    </CheckinSettingsScreen>
  );
}

export default QrTicketsScreen;
