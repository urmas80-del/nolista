import {
  moveItem,
  newSinceLastVisit,
  removeById,
  sortByPosition,
  toggleDone,
  upsertById,
} from '@/utils/task-list';

type Item = { id: string; title: string; is_done: boolean };

const milk: Item = { id: 'a', title: 'Milk', is_done: false };
const bread: Item = { id: 'b', title: 'Bread', is_done: false };

describe('upsertById', () => {
  it('appends a new item at the end', () => {
    expect(upsertById([milk], bread)).toEqual([milk, bread]);
  });

  it('replaces an existing item in place, keeping order', () => {
    const doneMilk = { ...milk, is_done: true };
    expect(upsertById([milk, bread], doneMilk)).toEqual([doneMilk, bread]);
  });

  it('is idempotent: a Realtime echo of our own insert does not duplicate it', () => {
    const once = upsertById([milk], bread);
    const twice = upsertById(once, bread);
    expect(twice).toEqual([milk, bread]);
  });

  it('does not mutate the input list', () => {
    const list = [milk];
    upsertById(list, bread);
    expect(list).toEqual([milk]);
  });
});

describe('removeById', () => {
  it('removes the matching item', () => {
    expect(removeById([milk, bread], 'a')).toEqual([bread]);
  });

  it('returns the same list for an unknown id (deletes from other boards)', () => {
    const list = [milk, bread];
    expect(removeById(list, 'not-on-this-board')).toBe(list);
  });

  it('is idempotent: removing twice is the same as once', () => {
    expect(removeById(removeById([milk, bread], 'a'), 'a')).toEqual([bread]);
  });
});

describe('ordering', () => {
  const list = [
    { id: 'a', position: 1024 },
    { id: 'b', position: 2048 },
    { id: 'c', position: 3072 },
  ];

  it('sorts by position, then id', () => {
    expect(sortByPosition([list[2], { id: 'x', position: 1024 }, list[0]]).map((t) => t.id)).toEqual([
      'a',
      'x',
      'c',
    ]);
  });

  it('moves down between neighbours, changing only that item', () => {
    const r = moveItem(list, 0, 1);
    expect(r.items.map((t) => t.id)).toEqual(['b', 'a', 'c']);
    expect(r.moved).toEqual({ id: 'a', position: 2560 });
    expect(r.renumber).toBe(false);
  });

  it('moves to the top and the bottom', () => {
    expect(moveItem(list, 2, 0).moved.position).toBe(0);
    expect(moveItem(list, 0, 2).moved.position).toBe(4096);
  });

  it('renumbers when there is no room left between neighbours', () => {
    const tight = [
      { id: 'a', position: 1 },
      { id: 'b', position: 1 + Number.EPSILON },
      { id: 'c', position: 5 },
    ];
    const r = moveItem(tight, 2, 1);
    expect(r.renumber).toBe(true);
    expect(r.items).toEqual([
      { id: 'a', position: 1024 },
      { id: 'c', position: 2048 },
      { id: 'b', position: 3072 },
    ]);
  });
});

describe('newSinceLastVisit', () => {
  const lastSeen = '2026-12-20T10:00:00.000Z';
  const row = (id: string, created_by: string | null, created_at: string, is_done = false) => ({
    id,
    is_done,
    created_by,
    created_at,
  });

  it('finds open items others added after the last visit', () => {
    const items = [
      row('new-by-wife', 'wife', '2026-12-20T11:00:00+00:00'),
      row('old-by-wife', 'wife', '2026-12-20T09:00:00+00:00'),
      row('new-by-me', 'me', '2026-12-20T11:00:00+00:00'),
      row('new-but-done', 'wife', '2026-12-20T11:00:00+00:00', true),
      row('no-author', null, '2026-12-20T11:00:00+00:00'),
    ];
    expect(newSinceLastVisit(items, 'me', lastSeen)).toEqual(['new-by-wife']);
  });

  it('marks nothing on the first visit', () => {
    expect(newSinceLastVisit([row('a', 'wife', '2026-12-20T11:00:00Z')], 'me', null)).toEqual([]);
  });
});

describe('toggleDone', () => {
  const t = (id: string, position: number, is_done = false) => ({ id, position, is_done });
  const order = (items: { id: string; position: number }[]) => sortByPosition(items).map((i) => i.id);

  it('moves a ticked item below the last open item, above older done ones', () => {
    const items = [t('a', 1024), t('b', 2048), t('c', 3072), t('old', 4096, true)];
    const { items: next, moved } = toggleDone(items, 'a');
    expect(moved.is_done).toBe(true);
    expect(order(next)).toEqual(['b', 'c', 'a', 'old']);
  });

  it('moves an unticked item to the end of the open items', () => {
    const items = [t('a', 1024), t('b', 2048), t('x', 3072, true), t('y', 4096, true)];
    const { items: next, moved } = toggleDone(items, 'y');
    expect(moved.is_done).toBe(false);
    expect(order(next)).toEqual(['a', 'b', 'y', 'x']);
  });

  it('keeps the position when the item is already in place', () => {
    const items = [t('a', 1024), t('b', 2048), t('x', 3072, true)];
    const { moved } = toggleDone(items, 'b');
    expect(moved).toEqual({ id: 'b', position: 2048, is_done: true });
  });

  it('works when every item is done or none are', () => {
    expect(order(toggleDone([t('a', 1024), t('b', 2048)], 'a').items)).toEqual(['b', 'a']);
    expect(order(toggleDone([t('a', 1024, true), t('b', 2048, true)], 'b').items)).toEqual(['b', 'a']);
  });
});
