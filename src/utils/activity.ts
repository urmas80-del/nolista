// Bell notifications: items other people added to boards you share.
// "Read" is remembered on this device: opening the bell sets one time for
// everything, opening a board sets that board's last visit (the same one
// the new-item glow uses). Anything added after both is unread.

export type ActivityItem = {
  id: string;
  title: string;
  sheet_id: string;
  created_by: string | null;
  created_at: string;
};

export type ActivityGroup = {
  key: string;
  boardId: string;
  boardName: string;
  author: string;
  titles: string[];
  latest: string;
};

function later(a: string | null | undefined, b: string | null | undefined): number {
  return Math.max(a ? Date.parse(a) || 0 : 0, b ? Date.parse(b) || 0 : 0);
}

/** Items someone else added after you last opened the bell or that board. */
export function unreadActivity(
  items: readonly ActivityItem[],
  seen: { myId: string | null; bellSeen: string | null; boardSeen: Record<string, string | null> }
): ActivityItem[] {
  if (!seen.myId) return [];
  return items.filter(
    (item) =>
      !!item.created_by &&
      item.created_by !== seen.myId &&
      Date.parse(item.created_at) > later(seen.bellSeen, seen.boardSeen[item.sheet_id])
  );
}

/** One entry per person and board, newest first; titles in the order added. */
export function groupActivity(
  items: readonly ActivityItem[],
  names: Record<string, string>,
  boardNames: Record<string, string>
): ActivityGroup[] {
  const groups = new Map<string, ActivityGroup>();
  const sorted = [...items].sort((a, b) => Date.parse(a.created_at) - Date.parse(b.created_at));
  for (const item of sorted) {
    const key = `${item.sheet_id}|${item.created_by}`;
    const group = groups.get(key) ?? {
      key,
      boardId: item.sheet_id,
      boardName: boardNames[item.sheet_id] ?? 'a board',
      author: (item.created_by && names[item.created_by]) || 'Someone',
      titles: [],
      latest: item.created_at,
    };
    group.titles.push(item.title);
    group.latest = item.created_at;
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => Date.parse(b.latest) - Date.parse(a.latest));
}

/** "Milk", "Milk, Eggs", "Milk, Eggs +3". */
export function titlesLabel(titles: readonly string[], shown = 2): string {
  const head = titles.slice(0, shown).join(', ');
  const rest = titles.length - shown;
  return rest > 0 ? `${head} +${rest}` : head;
}
