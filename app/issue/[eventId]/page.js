"use client";

import React from "react";
import { useParams } from "next/navigation";

import { AccessGate } from "@/components/checkin_routes/access_gate";
import { IssueDesk } from "@/components/checkin_routes/issue_desk";
import { StaffEvent } from "@/components/checkin_routes/staff_event";

export default function IssuePage() {
  const params = useParams();
  const eventId = Array.isArray(params?.eventId) ? params.eventId[0] : params?.eventId;

  return (
    <AccessGate
      eventId={eventId}
      title="Item issuing"
      subtitle="Enter the issuing access code to start handing out items."
      require="canIssue"
      codeType="issue"
    >
      {({ code, role, exit }) => (
        <StaffEvent eventId={eventId} code={code}>
          {(event) => <IssueDesk eventId={eventId} code={code} role={role} exit={exit} event={event} />}
        </StaffEvent>
      )}
    </AccessGate>
  );
}
