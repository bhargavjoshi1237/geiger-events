"use client";

import React, { useState } from "react";
import { Loader2, Minus, Plus } from "lucide-react";

import { Button } from "@geiger/ui/button";
import { Checkbox } from "@geiger/ui/checkbox";
import { Input } from "@geiger/ui/input";
import { DIETARY_ANSWER_PREFIX } from "@/lib/events/registration_answers";
import { ATTENDANCE, asksAttendance, asksGuestNames, attendanceLeft, guestLimit, questionsToAsk, readAnswer, rsvpSettings } from "@/lib/events/rsvp/rules";
import { postRegistration } from "@/lib/supabase/registrations";
import { cn } from "@/lib/utils";

import { DietaryInquiry } from "../checkout/question_fields";
import { QuestionList } from "./question_list";

const CHOICES = [["yes", "Going"], ["maybe", "Maybe"], ["no", "Can't go"]];

function ChoiceRow({ label, choices, value, onChange, accent }) {
  return (
    <div role="radiogroup" aria-label={label} className={cn("grid gap-2", choices.length === 3 ? "grid-cols-3" : "grid-cols-2")}>
      {choices.map(([key, text, note]) => (
        <button
          key={key}
          type="button"
          role="radio"
          aria-checked={value === key}
          onClick={() => onChange(key)}
          className={cn("rounded-xl border px-2 py-3 text-sm font-medium transition-colors", value === key ? "border-foreground bg-surface-card text-foreground" : "border-border text-text-secondary hover:bg-surface-hover")}
          style={value === key && accent ? { borderColor: accent.color } : undefined}
        >
          {text}
          {note ? <span className="block text-xs font-normal text-text-tertiary">{note}</span> : null}
        </button>
      ))}
    </div>
  );
}

function submitLabel({ response, event, claiming, editing }) {
  if (response === "no") return editing ? "Give up my place" : "Send answer";
  if (response === "maybe") return "Send answer";
  if (claiming) return "Claim my place";
  if (event.rsvp?.requireApproval || event.regSettings?.requireApproval) return "Ask for a place";
  if (event.placesLeft === 0) return "Join the waitlist";
  return editing ? "Save changes" : "Confirm";
}

// One guest's answer. `token` is set when they came from their own link, and `initial` holds what they said before.
export function RsvpForm({ event, daConfig = null, initial = {}, token = "", claiming = false, live = true, accent, onDone }) {
  const settings = rsvpSettings(event);
  const [response, setResponse] = useState(initial.response || "yes");
  const [attending, setAttending] = useState(initial.attending || "");
  const [name, setName] = useState(initial.name || "");
  const [email, setEmail] = useState(initial.email || "");
  const [guests, setGuests] = useState(initial.plusOnes || []);
  const [answers, setAnswers] = useState(initial.answers || {});
  const [listed, setListed] = useState(Boolean(initial.listed));
  const [formCode, setFormCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const choices = CHOICES.filter(([key]) => key !== "maybe" || settings.allowMaybe);
  const limit = guestLimit(event);
  const group = Boolean(event.registrationForm?.group);
  const coming = response !== "no";
  const questions = coming ? questionsToAsk(event, answers) : [];
  const inquiry = coming && event.dietaryInquiry?.attach && Array.isArray(daConfig?.questions) ? daConfig.questions : [];
  const inquiryKey = (q) => `${DIETARY_ANSWER_PREFIX}${q.id}`;
  const setAnswer = (id) => (value) => setAnswers((a) => ({ ...a, [id]: value }));
  const setGuest = (index, patch) => setGuests((list) => list.map((g, i) => (i === index ? { ...g, ...patch } : g)));
  const buttonStyle = accent ? { backgroundColor: accent.color, color: accent.text } : undefined;

  const submit = async (e) => {
    e.preventDefault();
    const body = { response, attending, name, email, plusOnes: coming ? guests : [], answers, listed, formCode, ...(token ? { token } : {}) };
    const missing = inquiry.find((q) => q.required && !(Array.isArray(answers[inquiryKey(q)]) ? answers[inquiryKey(q)].length : answers[inquiryKey(q)]));
    const problem = readAnswer(event, body, { keepEmail: Boolean(token) }).problem || (missing ? `${missing.label} is required.` : "");
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError("");
    const res = live ? await postRegistration(event.id, body) : { ok: true, preview: true, status: { yes: "Confirmed", maybe: "Maybe", no: "Cancelled" }[response] };
    setBusy(false);
    if (res.ok) onDone({ ...res, response, name, email: email || initial.email });
    else setError(res.error);
  };

  return (
    <form onSubmit={submit} className="grid gap-5" noValidate>
      {claiming ? null : (
        <ChoiceRow label="Are you coming?" choices={choices} value={response} onChange={setResponse} accent={accent} />
      )}

      {coming && asksAttendance(event) ? (
        <div className="space-y-2">
          <p className="text-sm font-medium text-foreground">How will you join?</p>
          <ChoiceRow
            label="How will you join?"
            choices={ATTENDANCE.map(([mode, text]) => {
              const left = attendanceLeft(event, mode);
              return [mode, text, left === 0 && initial.attending !== mode ? "Full" : Number.isFinite(left) && left < 20 ? `${left} left` : ""];
            })}
            value={attending}
            onChange={setAttending}
            accent={accent}
          />
        </div>
      ) : null}

      {token && !coming ? null : (
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="rsvp-name" className="text-sm font-medium text-foreground">Your name</label>
            <Input id="rsvp-name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" maxLength={120} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="rsvp-email" className="text-sm font-medium text-foreground">Email</label>
            <Input id="rsvp-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={254} disabled={Boolean(token)} />
          </div>
        </div>
      )}

      {coming && limit > 0 ? (
        <div className="space-y-3 rounded-xl border border-border bg-surface-subtle p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium text-foreground">{group ? "People in your group" : "Bringing anyone?"}</p>
              <p className="text-xs text-text-secondary">Up to {limit} {limit === 1 ? "guest" : "guests"} besides you</p>
            </div>
            <div className="flex items-center gap-2">
              <Button type="button" variant="outline" size="icon-sm" aria-label="Remove a guest" disabled={!guests.length} onClick={() => setGuests((g) => g.slice(0, -1))}><Minus className="h-3.5 w-3.5" /></Button>
              <span className="w-5 text-center text-sm tabular-nums" aria-live="polite">{guests.length}</span>
              <Button type="button" variant="outline" size="icon-sm" aria-label="Add a guest" disabled={guests.length >= limit} onClick={() => setGuests((g) => [...g, { name: "", email: "" }])}><Plus className="h-3.5 w-3.5" /></Button>
            </div>
          </div>
          {asksGuestNames(event) ? guests.map((g, i) => (
            <div key={i} className={cn("grid gap-2", group && "sm:grid-cols-2")}>
              <Input value={g.name || ""} onChange={(e) => setGuest(i, { name: e.target.value })} placeholder={`Guest ${i + 1} name`} aria-label={`Guest ${i + 1} name`} maxLength={120} />
              {group ? <Input type="email" value={g.email || ""} onChange={(e) => setGuest(i, { email: e.target.value })} placeholder="Email (optional)" aria-label={`Guest ${i + 1} email`} maxLength={254} /> : null}
            </div>
          )) : null}
        </div>
      ) : null}

      <QuestionList questions={questions} answers={answers} setAnswer={setAnswer} />
      <DietaryInquiry
        questions={inquiry}
        daConfig={daConfig}
        answers={answers}
        inquiryKey={inquiryKey}
        setAnswer={setAnswer}
        toggleInquiryMulti={(q, label) => setAnswers((a) => {
          const chosen = Array.isArray(a[inquiryKey(q)]) ? a[inquiryKey(q)] : [];
          return { ...a, [inquiryKey(q)]: chosen.includes(label) ? chosen.filter((x) => x !== label) : [...chosen, label] };
        })}
        accent={accent}
      />

      {event.registrationForm?.needsCode && !token ? (
        <div className="space-y-1.5">
          <label htmlFor="rsvp-code" className="text-sm font-medium text-foreground">Registration code</label>
          <Input id="rsvp-code" value={formCode} onChange={(e) => setFormCode(e.target.value)} autoComplete="off" maxLength={80} />
          <p className="text-xs text-text-secondary">The organizer gives this to people who can register.</p>
        </div>
      ) : null}

      {coming && settings.showGuestList === true ? (
        <label htmlFor="rsvp-listed" className="flex items-start gap-2.5 text-sm text-foreground">
          <Checkbox id="rsvp-listed" checked={listed} onCheckedChange={(v) => setListed(Boolean(v))} className="mt-0.5" />
          <span>Show my first name and initial on the guest list</span>
        </label>
      ) : null}

      {error ? <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p> : null}
      <Button type="submit" disabled={busy} style={buttonStyle} className="h-11 w-full hover:opacity-90">
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {submitLabel({ response, event, claiming, editing: Boolean(token) })}
      </Button>
    </form>
  );
}
