import { parseInviteTarget } from '@/utils/invite-target';

describe('parseInviteTarget', () => {
  it('reads an email, lowercased', () => {
    expect(parseInviteTarget('  Dana@Example.com ')).toEqual({ kind: 'email', email: 'dana@example.com' });
  });

  it('rejects a broken email', () => {
    expect(parseInviteTarget('dana@')).toMatchObject({ kind: 'invalid' });
  });

  it('reads a code, ignoring case and spaces', () => {
    expect(parseInviteTarget(' ktrm 47 ')).toEqual({ kind: 'code', code: 'KTRM47' });
  });

  it('rejects codes with look-alike characters or the wrong shape', () => {
    expect(parseInviteTarget('KTRO47')).toMatchObject({ kind: 'invalid' }); // O
    expect(parseInviteTarget('KTRM10')).toMatchObject({ kind: 'invalid' }); // 1, 0
    expect(parseInviteTarget('KTR47')).toMatchObject({ kind: 'invalid' });
  });

  it('asks for input when empty', () => {
    expect(parseInviteTarget('   ')).toMatchObject({ kind: 'invalid' });
  });
});
