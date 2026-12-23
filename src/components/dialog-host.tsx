import { useEffect, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { Brand } from '@/constants/brand';
import { makeStyles, useColors } from '@/theme';
import { closeDialog, subscribeDialogs, type Dialog } from '@/utils/dialog';

/** Web only: shows dialogs from showAlert() one at a time, styled by the skin. */
export default function DialogHost() {
  const colors = useColors();
  const styles = useStyles();
  const [dialogs, setDialogs] = useState<Dialog[]>([]);

  useEffect(() => subscribeDialogs(setDialogs), []);

  const dialog = dialogs[0];
  if (!dialog) return null;

  const cancel = dialog.buttons.find((b) => b.style === 'cancel');

  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => closeDialog(dialog.id, cancel)}>
      <Pressable style={styles.backdrop} onPress={() => closeDialog(dialog.id, cancel)}>
        <Pressable style={styles.box} onPress={() => {}} accessibilityRole="alert">
          <Text style={styles.title}>{dialog.title}</Text>
          {dialog.message ? <Text style={styles.message}>{dialog.message}</Text> : null}
          <View style={styles.buttons}>
            {dialog.buttons.map((button) => (
              <Pressable
                key={button.text}
                onPress={() => closeDialog(dialog.id, button)}
                style={styles.button}
                accessibilityRole="button"
              >
                <Text
                  style={[
                    styles.buttonText,
                    button.style === 'cancel' && { color: colors.muted },
                    button.style === 'destructive' && { color: colors.danger },
                  ]}
                >
                  {button.text}
                </Text>
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  box: { width: '100%', maxWidth: 400, backgroundColor: colors.card, borderRadius: 18, padding: 22 },
  title: { fontFamily: Brand.fonts.display, fontSize: 19, color: colors.ink, marginBottom: 8 },
  message: { fontFamily: Brand.fonts.body, fontSize: 14.5, lineHeight: 21, color: colors.ink, marginBottom: 8 },
  buttons: { flexDirection: 'row', justifyContent: 'flex-end', flexWrap: 'wrap', gap: 6, marginTop: 10 },
  button: { paddingVertical: 8, paddingHorizontal: 12 },
  buttonText: { fontFamily: Brand.fonts.bodyBold, fontSize: 15, color: colors.sprout },
}));
