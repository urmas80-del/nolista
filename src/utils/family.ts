import { personName } from '@/utils/names';

export type FamilySheet = { id: string; name: string; owner_id: string; type: string };
export type FamilyProfile = { id: string; email: string | null; display_name: string | null };
export type FamilyBoard = { id: string; name: string; mine: boolean };
export type FamilyPerson = {
  key: string;
  id: string | null;
  email: string | null;
  name: string;
  /** Boards you both use: yours (you can remove them) and theirs. */
  boards: FamilyBoard[];
  /** Invited by you but not on any board yet (pending or declined). */
  invitedOnly: boolean;
};

/**
 * Everyone you share with, in either direction: people on your boards, owners
 * and members of boards you were invited to, and people you invited who
 * haven't joined anything yet. Focus boards are private and never count.
 */
export function buildFamily(input: {
  myId: string;
  sheets: FamilySheet[];
  collaborators: { sheet_id: string; user_id: string }[];
  profiles: FamilyProfile[];
  knownEmails: string[];
}): FamilyPerson[] {
  const { myId } = input;
  const sheets = new Map(input.sheets.filter((s) => s.type !== 'focus').map((s) => [s.id, s]));
  const profiles = new Map(input.profiles.map((p) => [p.id, p]));
  const boardsByUser = new Map<string, FamilyBoard[]>();

  function link(userId: string, sheet: FamilySheet) {
    if (userId === myId) return;
    const list = boardsByUser.get(userId) ?? [];
    if (!list.some((b) => b.id === sheet.id)) {
      list.push({ id: sheet.id, name: sheet.name, mine: sheet.owner_id === myId });
    }
    boardsByUser.set(userId, list);
  }

  // Members of each sheet, its owner included.
  const members = new Map<string, Set<string>>();
  for (const s of sheets.values()) members.set(s.id, new Set([s.owner_id]));
  for (const c of input.collaborators) members.get(c.sheet_id)?.add(c.user_id);

  for (const [sheetId, ids] of members) {
    if (!ids.has(myId)) continue;
    const sheet = sheets.get(sheetId)!;
    for (const id of ids) link(id, sheet);
  }

  const people: FamilyPerson[] = [];
  const seenEmails = new Set<string>();
  for (const [id, boards] of boardsByUser) {
    const p = profiles.get(id);
    const email = p?.email ?? null;
    if (email) seenEmails.add(email.toLowerCase());
    people.push({
      key: id,
      id,
      email,
      name: p ? personName(p) : 'Someone',
      boards: boards.sort((a, b) => Number(b.mine) - Number(a.mine) || a.name.localeCompare(b.name)),
      invitedOnly: false,
    });
  }

  for (const email of input.knownEmails) {
    if (seenEmails.has(email.toLowerCase())) continue;
    seenEmails.add(email.toLowerCase());
    const p = input.profiles.find((x) => x.email?.toLowerCase() === email.toLowerCase());
    people.push({
      key: email,
      id: p?.id ?? null,
      email,
      name: p ? personName(p) : email,
      boards: [],
      invitedOnly: true,
    });
  }

  return people.sort(
    (a, b) => Number(a.invitedOnly) - Number(b.invitedOnly) || a.name.localeCompare(b.name)
  );
}
