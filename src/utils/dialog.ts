import { Alert, Platform } from 'react-native';

// Alert.alert does nothing in a browser (react-native-web), so on web the
// same call shows <DialogHost /> (mounted once in the root layout) instead.
// Phones keep their native dialogs.

export type DialogButton = {
  text: string;
  style?: 'default' | 'cancel' | 'destructive';
  onPress?: () => void;
};

export type Dialog = { id: number; title: string; message?: string; buttons: DialogButton[] };

type Listener = (dialogs: Dialog[]) => void;

let queue: Dialog[] = [];
let nextId = 1;
const listeners = new Set<Listener>();

function emit() {
  listeners.forEach((listener) => listener(queue));
}

/** Same arguments as Alert.alert. With no buttons, shows a single "OK". */
export function showAlert(title: string, message?: string, buttons?: DialogButton[]) {
  if (Platform.OS !== 'web') {
    Alert.alert(title, message, buttons);
    return;
  }
  queue = [...queue, { id: nextId++, title, message, buttons: buttons?.length ? buttons : [{ text: 'OK' }] }];
  emit();
}

/** Close a web dialog, then run the chosen button's action. */
export function closeDialog(id: number, button?: DialogButton) {
  queue = queue.filter((d) => d.id !== id);
  emit();
  button?.onPress?.();
}

export function subscribeDialogs(listener: Listener): () => void {
  listeners.add(listener);
  listener(queue);
  return () => {
    listeners.delete(listener);
  };
}
