import { firstName, greeting, todayLabel } from '@/utils/greeting';

const at = (h: number) => new Date(2026, 11, 27, h, 0);

describe('greeting', () => {
  it('follows the time of day', () => {
    expect(greeting(at(4))).toBe('Good evening');
    expect(greeting(at(5))).toBe('Good morning');
    expect(greeting(at(12))).toBe('Good afternoon');
    expect(greeting(at(17))).toBe('Good evening');
  });
});

describe('firstName', () => {
  it('takes the first word', () => {
    expect(firstName('  Uri Roitman ')).toBe('Uri');
    expect(firstName('')).toBeNull();
    expect(firstName(null)).toBeNull();
  });
});

describe('todayLabel', () => {
  it('names the day and month', () => {
    expect(todayLabel(at(9))).toBe('Sunday, 27 December');
  });
});
