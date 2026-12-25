"use client";

import { useState } from "react";
import { Clock, Loader2, UserPlus } from "lucide-react";

import {
  EmptyState,
  SectionCard,
  SettingsList,
} from "@/components/internal/shared/screen_kit";
import { Button } from "@geiger/ui/button";
import { Badge } from "@geiger/ui/badge";
import { Avatar, AvatarFallback } from "@geiger/ui/avatar";
import { formatRelativeTime, initialsOf } from "../constants";

export default function InvitationsTab({ invites, roleById, canInvite, onRevoke, onResend, onInvite }) {
  const [sending, setSending] = useState("");
  const resend = async (m) => {
    setSending(m.id);
    await onResend(m);
    setSending("");
  };
  if (!invites.length) {
    return (
      <SectionCard>
        <EmptyState
          icon={Clock}
          title="No pending invitations"
          description="Invited people who haven't joined yet appear here."
          action={
            canInvite ? (
              <Button onClick={onInvite} className="bg-primary text-primary-foreground">
                <UserPlus className="h-4 w-4" /> Invite people
              </Button>
            ) : null
          }
        />
      </SectionCard>
    );
  }
  return (
    <SectionCard bodyPadding={false} contentClassName="p-2">
      <SettingsList className="px-3">
        {invites.map((m) => {
          const role = roleById[m.roleId];
          return (
            <div key={m.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3.5">
              <div className="flex min-w-0 items-center gap-3">
                <Avatar className="h-8 w-8">
                  <AvatarFallback className="bg-surface-card text-xs text-text-secondary">
                    {initialsOf("", m.email)}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-foreground">{m.email}</p>
                  <p className="text-xs text-text-tertiary">
                    {m.emailSentAt ? `Emailed ${formatRelativeTime(m.emailSentAt)}` : `Added ${formatRelativeTime(m.invitedAt)}, not emailed`}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Badge variant="neutral">{role?.name || "No role"}</Badge>
                {canInvite ? (
                  <>
                    <Button variant="outline" size="sm" disabled={Boolean(sending)} onClick={() => resend(m)}>
                      {sending === m.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null} {m.emailSentAt ? "Send again" : "Send email"}
                    </Button>
                    <Button variant="outline" size="sm" onClick={() => onRevoke(m)}>
                      Revoke
                    </Button>
                  </>
                ) : null}
              </div>
            </div>
          );
        })}
      </SettingsList>
    </SectionCard>
  );
}
