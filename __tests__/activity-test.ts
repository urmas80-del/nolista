import { groupActivity, titlesLabel, unreadActivity, type ActivityItem } from '@/utils/activity';

const item = (id: string, sheet_id: string, created_by: string | null, created_at: string): ActivityItem => ({
  id,
  title: id,
  sheet_id,
  created_by,
  created_at,
});

describe('unreadActivity', () => {
  const items = [
    item('Milk', 'market', 'dana', '2026-12-27T10:00:00Z'),
    item('Eggs', 'market', 'dana', '2026-12-27T12:00:00Z'),
    item('Mine', 'market', 'me', '2026-12-27T12:00:00Z'),
    item('Sink', 'together', 'dana', '2026-12-27T09:00:00Z'),
  ];

  it('keeps items by others after both the bell and the board were last seen', () => {
    const unread = unreadActivity(items, {
      myId: 'me',
      bellSeen: '2026-12-27T08:00:00Z',
      boardSeen: { market: '2026-12-27T11:00:00Z' },
    });
    expect(unread.map((i) => i.id)).toEqual(['Eggs', 'Sink']);
  });

  it('opening the bell clears everything before it', () => {
    expect(
      unreadActivity(items, { myId: 'me', bellSeen: '2026-12-27T13:00:00Z', boardSeen: {} })
    ).toEqual([]);
  });
});

describe('groupActivity', () => {
  it('groups per person and board, newest group first', () => {
    const groups = groupActivity(
      [
        item('Milk', 'market', 'dana', '2026-12-27T10:00:00Z'),
        item('Sink', 'together', 'dana', '2026-12-27T11:00:00Z'),
        item('Eggs', 'market', 'dana', '2026-12-27T12:00:00Z'),
      ],
      { dana: 'Dana' },
      { market: 'Market', together: 'Together' }
    );
    expect(groups.map((g) => [g.boardName, g.author, g.titles])).toEqual([
      ['Market', 'Dana', ['Milk', 'Eggs']],
      ['Together', 'Dana', ['Sink']],
    ]);
  });
});

describe('titlesLabel', () => {
  it('shows two titles and counts the rest', () => {
    expect(titlesLabel(['Milk'])).toBe('Milk');
    expect(titlesLabel(['Milk', 'Eggs', 'Bread', 'Jam'])).toBe('Milk, Eggs +2');
  });
});
