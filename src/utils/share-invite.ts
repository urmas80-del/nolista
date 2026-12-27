import { Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { ANDROID_TEST_URL, WEB_URL } from '@/constants/links';
import { showAlert } from '@/utils/dialog';
import { inviteMessage } from '@/utils/invite-message';

export async function copyInviteCode(code: string) {
  await Clipboard.setStringAsync(code);
  showAlert('Copied', `Your code ${code} is on the clipboard.`);
}

/** Opens the share sheet on phones; copies the message on web. */
export async function sendInviteMessage(code: string) {
  const message = inviteMessage(code, { web: WEB_URL, android: ANDROID_TEST_URL });
  if (Platform.OS === 'web') {
    await Clipboard.setStringAsync(message);
    showAlert('Message copied', 'Paste it into WhatsApp, SMS or email.');
    return;
  }
  try {
    await Share.share({ message });
  } catch {
    // Closing the share sheet isn't an error worth showing.
  }
}
