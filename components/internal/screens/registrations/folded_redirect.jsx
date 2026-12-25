"use client";

import React from "react";
import { Info } from "lucide-react";

import { RegistrationsScreen } from "./registrations";
import { RegistrationFormsScreen } from "./registration_forms";
import { WaitlistScreen } from "./waitlist";

// Several Registrations sidebar sub-items are per-entity config or behaviours
// rather than standalone workspace surfaces (per the architecture rule:
// per-entity config isn't a top-level screen). Instead of duplicate tables,
// they resolve to their host screen with a short banner explaining where the
// feature actually lives — so every sidebar entry is real and reachable.

function FoldedBanner({ message }) {
  return (
    <div className="w-full px-2 pt-4 lg:px-0 lg:max-w-[85%] mx-auto">
      <div className="flex items-start gap-3 rounded-xl border border-border bg-surface-subtle px-4 py-3">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-text-tertiary" />
        <p className="text-sm text-text-secondary">{message}</p>
      </div>
    </div>
  );
}

// Build a screen that shows the banner above a host screen.
function folded(Host, message) {
  function FoldedScreen() {
    return (
      <>
        <FoldedBanner message={message} />
        <Host />
      </>
    );
  }
  return FoldedScreen;
}

// --- Folded onto RSVPs (RegistrationsScreen) ---------------------------------
export const RegisterOnBehalfScreen = folded(
  RegistrationsScreen,
  "Register someone on their behalf with “Add registrant” here on RSVPs — comps, VIPs, and phone signups are added as organizer entries.",
);

export const PlusOnesScreen = folded(
  RegistrationsScreen,
  "Turn plus-ones on for an event under RSVP Options. Open any registration here to see the guests they named; the party size shows in the table.",
);

// --- Folded onto Registration Forms ------------------------------------------
export const ConditionalQuestionsScreen = folded(
  RegistrationFormsScreen,
  "Conditional questions are built in the form builder — open a form’s Fields tab and add a “show when” rule to any question.",
);

export const GroupRegistrationScreen = folded(
  RegistrationFormsScreen,
  "Group registration is a form setting. Turn it on in a form’s Access tab, then attach the form to an event under Custom Questions.",
);

export const TokenGatedScreen = folded(
  RegistrationFormsScreen,
  "Checking a crypto wallet isn’t available. To limit who can register, use a registration code or members only in a form’s Access tab.",
);

export const MemberOnlyScreen = folded(
  RegistrationFormsScreen,
  "Members-only is a form rule. Turn it on in a form’s Access tab, and only people with an active membership can register.",
);

export const RegistrationDeadlinesScreen = folded(
  RegistrationFormsScreen,
  "Set opening and closing dates in a form’s Access tab. Each event also has its own RSVP deadline.",
);

export const AutofillReturningScreen = folded(
  RegistrationFormsScreen,
  "Autofill is a switch in a form’s Access tab. Guests who sign in with their email address get their last answers filled in.",
);

export const ConfirmationPageScreen = folded(
  RegistrationFormsScreen,
  "The post-registration confirmation page is edited on each form’s Confirmation tab — heading, message, calendar links, and sharing.",
);

// --- Folded onto Waitlist ----------------------------------------------------
export const WaitlistAutoPromotionScreen = folded(
  WaitlistScreen,
  "Auto-promotion is set per event. Open an event’s waitlist and use “Rules” to turn it on and set how long guests have to claim a place.",
);
