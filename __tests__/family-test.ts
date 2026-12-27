import { buildFamily } from '@/utils/family';

const me = 'me';
const profiles = [
  { id: 'dana', email: 'dana@x.com', display_name: 'Dana' },
  { id: 'ido', email: 'ido@x.com', display_name: null },
  { id: 'avi', email: 'avi@x.com', display_name: 'Avi' },
];

describe('buildFamily', () => {
  it('collects people from my boards and boards I was invited to', () => {
    const people = buildFamily({
      myId: me,
      sheets: [
        { id: 's1', name: 'Shopping', owner_id: me, type: 'shopping' },
        { id: 's2', name: 'Trip', owner_id: 'dana', type: 'custom' },
      ],
      collaborators: [
        { sheet_id: 's1', user_id: 'dana' },
        { sheet_id: 's2', user_id: me },
        { sheet_id: 's2', user_id: 'ido' },
      ],
      profiles,
      knownEmails: ['dana@x.com'],
    });
    expect(people.map((p) => p.name)).toEqual(['Dana', 'ido']);
    expect(people[0].boards).toEqual([
      { id: 's1', name: 'Shopping', mine: true },
      { id: 's2', name: 'Trip', mine: false },
    ]);
    expect(people[1].boards).toEqual([{ id: 's2', name: 'Trip', mine: false }]);
  });

  it('ignores focus boards and boards I am not on', () => {
    const people = buildFamily({
      myId: me,
      sheets: [
        { id: 'f', name: 'Focus', owner_id: me, type: 'focus' },
        { id: 's3', name: 'Other', owner_id: 'avi', type: 'custom' },
      ],
      collaborators: [{ sheet_id: 'f', user_id: 'dana' }],
      profiles,
      knownEmails: [],
    });
    expect(people).toEqual([]);
  });

  it('lists invited people who have not joined, last', () => {
    const people = buildFamily({
      myId: me,
      sheets: [{ id: 's1', name: 'Shopping', owner_id: me, type: 'shopping' }],
      collaborators: [{ sheet_id: 's1', user_id: 'avi' }],
      profiles,
      knownEmails: ['new@x.com', 'AVI@x.com'],
    });
    expect(people.map((p) => [p.name, p.invitedOnly])).toEqual([
      ['Avi', false],
      ['new@x.com', true],
    ]);
  });
});
