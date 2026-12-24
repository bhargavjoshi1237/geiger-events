"use client";

import React, { useEffect, useState } from "react";

import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, LogoLoading } from "@geiger/ui";
import { callJson } from "@/lib/messaging/post_json";
import { PersonalLinkPanel } from "../personal_link";
import { RecordFiles } from "../record_files";

function Exhibitor({ assignmentId }) {
  const [state, setState] = useState(null);
  useEffect(() => {
    let alive = true;
    callJson("/api/conference/exhibitors", { body: { assignmentId } }).then((res) => alive && setState(res));
    return () => {
      alive = false;
    };
  }, [assignmentId]);
  if (!state) return <div className="flex justify-center py-8"><LogoLoading size={40} label="Loading the exhibitor" /></div>;
  if (state.error) return <p className="text-sm text-text-secondary">{state.error}</p>;
  return (
    <div className="space-y-6">
      <PersonalLinkPanel kind="partner" record={state.exhibitor} email={state.exhibitor.config.contactEmail} />
      <div className="space-y-2"><p className="text-sm font-medium text-foreground">Files</p><RecordFiles record={state.exhibitor} who="The exhibitor" /></div>
    </div>
  );
}

// The page of whoever holds a booth: their link and their files.
export function ExhibitorDialog({ assignment, onOpenChange }) {
  return (
    <Dialog open={Boolean(assignment)} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{assignment?.exhibitorName || "Exhibitor"}</DialogTitle>
          <DialogDescription>A private page where they add their logo, text and links, and scan the badges of people who visit their stand.</DialogDescription>
        </DialogHeader>
        {assignment ? <Exhibitor key={assignment.id} assignmentId={assignment.id} /> : null}
      </DialogContent>
    </Dialog>
  );
}
