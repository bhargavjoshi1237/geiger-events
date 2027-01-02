"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Download, MessageSquareText } from "lucide-react";
import { toast } from "sonner";
import { LoadingArea } from "@geiger/ui";
import { Button } from "@geiger/ui/button";

import { EditorHeader } from "@/components/internal/shared/editor_shell";
import { LoadError, SectionEmpty, StatusPill, useLoadRetry } from "@/components/internal/shared/screen_kit";
import { MainScreenWrapper } from "@/components/internal/shared/screen_wrappers";
import { SearchableList } from "@/components/internal/shared/searchable_list";
import { useProject } from "@/context/project-context";
import { answersLine, answerTable } from "@/lib/registrations/answers";
import { listGuestAnswers } from "@/lib/supabase/guest_answers";

import { Answers } from "../orders/order_extras";
import { REGISTRATION_STATUS_MAP, formatDateTime } from "./constants";
import { downloadCsv } from "./csv";

const textOf = (person) => `${person.name} ${person.email} ${answersLine(person)}`;

// What everyone at one event answered: the event's own questions, its form, and the questions on their tickets.
export function EventAnswers({ event, onBack }) {
  const { projectId } = useProject();
  const [people, setPeople] = useState([]);
  const [loading, setLoading] = useState(true);
  const { attempt, loadFailed, setLoadFailed, retryLoad } = useLoadRetry(setLoading);

  useEffect(() => {
    let alive = true;
    listGuestAnswers({ projectId, eventId: event.id }).then((res) => {
      if (!alive) return;
      setPeople(res ?? []);
      setLoadFailed(!res);
      setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [projectId, event.id, attempt, setLoadFailed]);

  const ticketNames = useMemo(() => new Map((event.tickets || []).map((t) => [String(t.id), t.name || ""])), [event.tickets]);
  const ticketName = useCallback((id) => ticketNames.get(String(id)) || "", [ticketNames]);

  const handleExport = () => {
    const { questions, rows } = answerTable(people);
    downloadCsv(
      [
        { header: "Name", value: (r) => r.name },
        { header: "Email", value: (r) => r.email },
        { header: "Status", value: (r) => r.status },
        { header: "Registered", value: (r) => formatDateTime(r.createdAt) },
        { header: "Ticket", value: (r) => ticketName(r.ticketRef) },
        { header: "Attendee", value: (r) => r.attendee },
        ...questions.map((question) => ({ header: question, value: (r) => r.cells[question] || "" })),
      ],
      rows,
      `${event.name.replace(/\s+/g, "-").toLowerCase()}-answers.csv`,
    );
    toast.success(`Exported answers from ${people.length.toLocaleString("en-US")} ${people.length === 1 ? "person" : "people"}.`);
  };

  return (
    <MainScreenWrapper>
      <EditorHeader
        back={{ label: "Registrations", onClick: onBack }}
        title="Answers"
        meta={`What guests answered when they registered or bought a ticket for ${event.name}.`}
        actions={
          <Button variant="outline" disabled={!people.length} onClick={handleExport}>
            <Download className="h-4 w-4" /> Download CSV
          </Button>
        }
      />

      {loadFailed ? (
        <LoadError what="the answers" onRetry={retryLoad} />
      ) : loading ? (
        <LoadingArea panel label="Loading answers" />
      ) : people.length ? (
        <SearchableList items={people} itemLabel="people" textOf={textOf}>
          {(person) => (
            <div key={person.id} className="grid gap-4 rounded-xl border border-border bg-surface-subtle p-4 sm:grid-cols-[15rem_1fr] sm:gap-6">
              <div className="min-w-0 space-y-1">
                <p className="truncate text-sm font-medium text-foreground">{person.name || "Unnamed"}</p>
                <p className="truncate text-xs text-text-secondary">{person.email || "No email"}</p>
                <p className="text-xs text-text-tertiary">{formatDateTime(person.createdAt)}</p>
                {person.status ? (
                  <div className="pt-1">
                    <StatusPill status={person.status} map={REGISTRATION_STATUS_MAP} />
                  </div>
                ) : null}
              </div>
              <Answers form={person.form} attendees={person.attendees} nameOf={ticketName} />
            </div>
          )}
        </SearchableList>
      ) : (
        <SectionEmpty
          icon={MessageSquareText}
          title="No answers yet"
          description="Answers to this event's questions, its registration form and the questions on its tickets show up here."
        />
      )}
    </MainScreenWrapper>
  );
}

export default EventAnswers;
