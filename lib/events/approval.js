// Both the RSVP screen and the registration form have a "Require approval" switch; either one turns it on.
export function requiresApproval(event) {
  return !!(event?.rsvp?.requireApproval || event?.regSettings?.requireApproval);
}
