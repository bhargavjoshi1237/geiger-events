// What a guest reads when an event won't take their booking. `code` is what events.booking_refusal() returns.
const refusal = (code, status, error) => ({ code, status, error });

export const REFUSALS = {
  missing: refusal("missing", 404, "This event isn't available."),
  password: refusal("password", 401, "Enter the event password to continue."),
  private: refusal("private", 403, "This event is private. Open it from your invitation, or sign in with the address that was invited."),
  signin: refusal("signin", 401, "Sign in to register for this event."),
  // Said plainly but without a reason: the organizer decides whether to explain.
  blocked: refusal("blocked", 403, "This email address can't be used to register. Contact the organizer."),
  // For somebody else on the same order; the buyer isn't told who.
  blocked_guest: refusal("blocked_guest", 403, "One of the people on this order can't be registered. Contact the organizer."),
  rsvp_off: refusal("rsvp_off", 409, "This event isn't taking RSVPs."),
  rsvp_closed: refusal("rsvp_closed", 409, "The deadline to RSVP has passed."),
  form_early: refusal("form_early", 409, "Registration hasn't opened yet."),
  form_late: refusal("form_late", 409, "Registration has closed."),
  members_only: refusal("members_only", 403, "Registration is for members only. Sign in with your member email address."),
  waitlisted: refusal("waitlisted", 409, "You're already on the waitlist for this event. We'll email you if a place opens."),
  ended: refusal("ended", 409, "This event has ended."),
  closed: refusal("closed", 409, "This event isn't taking registrations right now."),
};
