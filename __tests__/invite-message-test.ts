import { inviteMessage } from '@/utils/invite-message';

describe('inviteMessage', () => {
  it('includes the web link and code, and the Android link when set', () => {
    const text = inviteMessage('KTRM47', { web: 'https://nolista.expo.app', android: 'https://play.example/test' });
    expect(text).toContain('https://nolista.expo.app');
    expect(text).toContain('Android app: https://play.example/test');
    expect(text).toContain('KTRM47');
  });

  it('leaves out the Android line when there is no link', () => {
    expect(inviteMessage('KTRM47', { web: 'https://nolista.expo.app' })).not.toContain('Android');
  });
});
