/** Presence state as Supabase returns it: one key per user, a list of their open tabs/devices. */
export type PresenceState = Record<string, { name?: string }[]>;

/** Names of the other people looking at the board now, each once, sorted. */
export function othersHere(state: PresenceState, myId: string | null): string[] {
  return Object.entries(state)
    .filter(([key, metas]) => key !== myId && metas.length > 0)
    .map(([, metas]) => metas.find((m) => m.name)?.name || 'Someone')
    .sort((a, b) => a.localeCompare(b));
}

export function hereLabel(names: readonly string[]): string | null {
  if (names.length === 0) return null;
  if (names.length === 1) return `${names[0]} is here now`;
  if (names.length === 2) return `${names[0]} and ${names[1]} are here now`;
  return `${names[0]} and ${names.length - 1} others are here now`;
}
