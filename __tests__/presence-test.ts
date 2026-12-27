import { hereLabel, othersHere } from '@/utils/presence';

describe('othersHere', () => {
  it('leaves me out and lists each person once', () => {
    const state = {
      me: [{ name: 'Uri' }],
      d: [{ name: 'Dana' }, { name: 'Dana' }],
      a: [{}],
      gone: [],
    };
    expect(othersHere(state, 'me')).toEqual(['Dana', 'Someone']);
  });
});

describe('hereLabel', () => {
  it('reads naturally for one, two and more', () => {
    expect(hereLabel([])).toBeNull();
    expect(hereLabel(['Dana'])).toBe('Dana is here now');
    expect(hereLabel(['Dana', 'Ido'])).toBe('Dana and Ido are here now');
    expect(hereLabel(['Avi', 'Dana', 'Ido'])).toBe('Avi and 2 others are here now');
  });
});
