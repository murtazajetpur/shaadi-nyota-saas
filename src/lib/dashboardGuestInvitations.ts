export function getGuestRsvpProgress(statuses: string[]) {
  if (!statuses.length) return 'No events invited';
  const answered = statuses.filter((status) => status !== 'pending').length;
  if (!answered) return 'No RSVP yet';
  return answered === statuses.length ? 'RSVP received' : 'Some events answered';
}
