import { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  ActivityIndicator,
  Switch,
  Platform,
  Linking,
} from 'react-native';
import { useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import * as Clipboard from 'expo-clipboard';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { toTimeString } from '@/utils/due-dates';
import { Brand } from '@/constants/brand';
import { makeStyles, useColors, useSkin } from '@/theme';
import { SKINS, type SkinId } from '@/constants/brand';
import { boardAccent, sortBoards } from '@/constants/boards';
import { friendlyError } from '@/utils/errors';
import NameModal from '@/components/name-modal';
import { showAlert } from '@/utils/dialog';
import {
  askForPermission,
  getReminderSettings,
  saveReminderSettings,
  type ReminderSettings,
} from '@/utils/reminders';
import { supabase } from '../../../lib/supabase';

/** Today at the given time, for the time pickers. */
function atTime(hour: number, minute: number): Date {
  const d = new Date();
  d.setHours(hour, minute, 0, 0);
  return d;
}

type Board = {
  id: string;
  name: string;
  type: string;
  owner_id: string;
  collaborator_count: number;
};

export default function Settings() {
  const colors = useColors();
  const { skin, setSkin, dark } = useSkin();
  const styles = useStyles();
  const [boards, setBoards] = useState<Board[]>([]);
  const [myId, setMyId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [myName, setMyName] = useState<string | null>(null);
  const [myCode, setMyCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [nameOpen, setNameOpen] = useState(false);
  const [reminders, setReminders] = useState<ReminderSettings | null>(null);

  // First display (the focus event can be missed on a cold start)...
  useEffect(() => {
    loadBoards();
    getReminderSettings().then(setReminders);
  }, []);

  // ...and every return to the tab, so it stays current.
  useFocusEffect(
    useCallback(() => {
      loadBoards();
      getReminderSettings().then(setReminders);
    }, [])
  );

  async function updateReminders(next: ReminderSettings) {
    setReminders(next);
    await saveReminderSettings(next);
    if (next.enabled && !(await askForPermission())) {
      showAlert(
        'Notifications are off',
        'Allow notifications for Nolista in your phone settings to get reminders.',
        [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open settings', onPress: () => Linking.openSettings() },
        ]
      );
    }
  }

  async function loadBoards() {
    const { data: userData } = await supabase.auth.getUser();
    setMyId(userData.user?.id ?? null);
    if (userData.user) {
      const { data: profile } = await supabase
        .from('profiles')
        .select('display_name, handle')
        .eq('id', userData.user.id)
        .maybeSingle();
      setMyName(profile?.display_name ?? null);
      setMyCode(profile?.handle ?? null);
    }

    const { data, error } = await supabase
      .from('board_summaries')
      .select('id, name, type, owner_id, collaborator_count')
      .order('created_at', { ascending: true });

    if (error) {
      showAlert('Could not load boards', friendlyError(error));
      return;
    }

    setBoards(data ?? []);
  }

  async function copyCode() {
    if (!myCode) return;
    await Clipboard.setStringAsync(myCode);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  async function clearHistory(board: Board) {
    const { error } = await supabase.from('board_item_cache').delete().eq('sheet_id', board.id);
    if (error) {
      showAlert('Could not clear history', friendlyError(error));
      return;
    }
    showAlert('Cleared', `${board.name}'s suggestion history has been cleared.`);
  }

  function confirmClear(board: Board) {
    showAlert(
      `Clear ${board.name}'s history?`,
      "This clears everything it remembers. Your current list stays exactly as it is.",
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: () => clearHistory(board) },
      ]
    );
  }

  function confirmDeleteBoard(board: Board) {
    showAlert(
      `Delete ${board.name}?`,
      'This permanently deletes the board, all its items, its suggestion history, and removes anyone it was shared with. This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Delete', style: 'destructive', onPress: () => deleteBoard(board) },
      ]
    );
  }

  async function deleteBoard(board: Board) {
    setBoards((current) => current.filter((b) => b.id !== board.id));
    const { error } = await supabase.from('task_sheets').delete().eq('id', board.id);
    if (error) {
      showAlert('Could not delete board', friendlyError(error));
      loadBoards();
    }
  }

  async function signOut() {
    const { error } = await supabase.auth.signOut();
    if (error) showAlert('Could not sign out', friendlyError(error));
  }

  function confirmDeleteAccount() {
    const sharedOwned = boards.filter((b) => b.owner_id === myId && b.collaborator_count > 0);
    const sharedNote =
      sharedOwned.length > 0
        ? `\n\nThese boards are shared with others and will be deleted for them too: ${sharedOwned
            .map((b) => b.name)
            .join(', ')}.`
        : '';

    showAlert(
      'Delete your account?',
      'This permanently deletes your account, your boards and everything in them, ' +
        'your suggestion history and your sharing circle. Items you added to other ' +
        "people's boards stay on their lists." +
        sharedNote,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () =>
            showAlert('This cannot be undone', 'Delete your Nolista account now?', [
              { text: 'Cancel', style: 'cancel' },
              { text: 'Delete account', style: 'destructive', onPress: deleteAccount },
            ]),
        },
      ]
    );
  }

  async function deleteAccount() {
    setDeleting(true);
    const { error } = await supabase.rpc('delete_my_account');
    if (error) {
      setDeleting(false);
      showAlert('Could not delete account', friendlyError(error));
      return;
    }
    // The user no longer exists on the server, so only clear the local
    // session. The root layout then shows the sign-in screen.
    await supabase.auth.signOut({ scope: 'local' });
  }

  const cacheableBoards = boards.filter((b) => b.type === 'market' || b.type === 'custom');

  return (
    <View style={styles.container}>
      <Text style={styles.title}>Settings</Text>

      {!pickerOpen ? (
        <ScrollView style={styles.list} contentContainerStyle={{ paddingBottom: 40 }}>
          <Text style={styles.sectionLabel}>Sharing & collaborators</Text>
          {myCode && (
            <Pressable style={styles.row} onPress={copyCode}>
              <Ionicons name="person-add-outline" size={16} color={colors.ink} style={{ marginRight: 12 }} />
              <View style={{ flex: 1 }}>
                <Text style={styles.rowLabel}>Your invite code</Text>
                <Text style={styles.rowMeta}>Give it to family so they can invite you</Text>
              </View>
              <Text style={styles.code}>{myCode}</Text>
              <Ionicons
                name={copied ? 'checkmark' : 'copy-outline'}
                size={16}
                color={copied ? colors.sprout : colors.muted}
                style={{ marginLeft: 8 }}
              />
            </Pressable>
          )}
          {copied && <Text style={styles.copiedText}>Copied</Text>}
          {sortBoards(boards, myId).map((board) => {
            const accent = boardAccent(board.type, colors);
            const isOwnedByMe = board.owner_id === myId;
            const isCustom = board.type === 'custom';
            return (
              <View key={board.id} style={styles.row}>
                <View style={[styles.dot, { backgroundColor: accent.text }]} />
                <Text style={styles.rowLabel}>{board.name}</Text>
                <Text style={styles.rowMeta}>
                  {board.type === 'focus' ? 'private' : `${board.collaborator_count + 1} people`}
                </Text>
                {isCustom && isOwnedByMe && (
                  <Pressable onPress={() => confirmDeleteBoard(board)} hitSlop={10} style={{ marginLeft: 10 }}>
                    <Ionicons name="trash-outline" size={16} color={colors.danger} />
                  </Pressable>
                )}
              </View>
            );
          })}

          <Pressable style={styles.row} onPress={() => setPickerOpen(true)}>
            <Ionicons name="trash-outline" size={16} color={colors.ink} style={{ marginRight: 12 }} />
            <Text style={styles.rowLabel}>Clear suggestion history</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </Pressable>

          {reminders && Platform.OS !== 'web' && (
            <>
              <Text style={[styles.sectionLabel, { marginTop: 24 }]}>Reminders</Text>
              <View style={styles.row}>
                <Ionicons name="notifications-outline" size={16} color={colors.ink} style={{ marginRight: 12 }} />
                <Text style={styles.rowLabel}>Remind me of due items</Text>
                <Switch
                  value={reminders.enabled}
                  onValueChange={(enabled) => updateReminders({ ...reminders, enabled })}
                  trackColor={{ true: colors.sprout }}
                />
              </View>
              {reminders.enabled && (
                <View style={styles.row}>
                  <Ionicons name="time-outline" size={16} color={colors.ink} style={{ marginRight: 12 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowLabel}>Default time</Text>
                    <Text style={styles.rowMeta}>For items without their own time</Text>
                  </View>
                  {Platform.OS === 'ios' ? (
                    <DateTimePicker
                      value={atTime(reminders.hour, reminders.minute)}
                      mode="time"
                      display="compact"
                      locale="en_GB"
                      accentColor={colors.sprout}
                      themeVariant={dark ? 'dark' : 'light'}
                      onChange={(_, date) =>
                        date && updateReminders({ ...reminders, hour: date.getHours(), minute: date.getMinutes() })
                      }
                    />
                  ) : (
                    <Pressable
                      hitSlop={10}
                      onPress={() =>
                        DateTimePickerAndroid.open({
                          value: atTime(reminders.hour, reminders.minute),
                          mode: 'time',
                          is24Hour: true,
                          onChange: (event, date) => {
                            if (event.type === 'set' && date) {
                              updateReminders({ ...reminders, hour: date.getHours(), minute: date.getMinutes() });
                            }
                          },
                        })
                      }
                    >
                      <Text style={styles.timeValue}>{toTimeString(reminders.hour, reminders.minute)}</Text>
                    </Pressable>
                  )}
                </View>
              )}
            </>
          )}

          <Text style={[styles.sectionLabel, { marginTop: 24 }]}>Appearance</Text>
          <View style={styles.skinRow}>
            {(Object.keys(SKINS) as SkinId[]).map((id) => {
              const option = SKINS[id];
              const selected = id === skin;
              return (
                <Pressable
                  key={id}
                  onPress={() => setSkin(id)}
                  style={[styles.skinOption, selected && { borderColor: colors.sprout }]}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  accessibilityLabel={`${option.label} skin`}
                >
                  <View style={[styles.skinSwatch, { backgroundColor: option.colors.stone, borderColor: option.colors.line }]}>
                    <View style={[styles.skinCard, { backgroundColor: option.colors.card }]} />
                    <View style={[styles.skinDot, { backgroundColor: option.colors.sprout }]} />
                  </View>
                  <Text style={[styles.skinLabel, selected && { color: colors.ink }]}>{option.label}</Text>
                </Pressable>
              );
            })}
          </View>

          <Text style={[styles.sectionLabel, { marginTop: 24 }]}>Account</Text>
          <Pressable style={styles.row} onPress={() => setNameOpen(true)}>
            <Ionicons name="person-outline" size={16} color={colors.ink} style={{ marginRight: 12 }} />
            <Text style={styles.rowLabel}>Your name</Text>
            <Text style={[styles.rowMeta, { marginRight: 8 }]}>{myName ?? 'Not set'}</Text>
            <Ionicons name="chevron-forward" size={16} color={colors.muted} />
          </Pressable>
          <Pressable style={styles.row} onPress={signOut}>
            <Ionicons name="log-out-outline" size={16} color={colors.danger} style={{ marginRight: 12 }} />
            <Text style={[styles.rowLabel, { color: colors.danger }]}>Sign out</Text>
          </Pressable>
          <Pressable style={styles.row} onPress={confirmDeleteAccount} disabled={deleting}>
            <Ionicons name="person-remove-outline" size={16} color={colors.danger} style={{ marginRight: 12 }} />
            <Text style={[styles.rowLabel, { color: colors.danger }]}>
              {deleting ? 'Deleting account…' : 'Delete account'}
            </Text>
            {deleting && <ActivityIndicator color={colors.danger} />}
          </Pressable>
        </ScrollView>
      ) : (
        <View style={styles.list}>
          <Pressable onPress={() => setPickerOpen(false)} style={{ marginBottom: 16 }}>
            <Text style={styles.backText}>‹ Settings</Text>
          </Pressable>
          <Text style={styles.sectionLabel}>Choose a board</Text>
          {cacheableBoards.length === 0 ? (
            <Text style={styles.rowMeta}>No boards with suggestion history yet</Text>
          ) : (
            cacheableBoards.map((board) => (
              <Pressable key={board.id} style={styles.row} onPress={() => confirmClear(board)}>
                <Text style={styles.rowLabel}>{board.name}</Text>
                <Ionicons name="chevron-forward" size={16} color={colors.muted} />
              </Pressable>
            ))
          )}
        </View>
      )}
      <NameModal
        visible={nameOpen}
        initialName={myName}
        title="Your name"
        onClose={() => setNameOpen(false)}
        onSaved={(name) => {
          setMyName(name);
          setNameOpen(false);
        }}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.paper, paddingTop: 60, paddingHorizontal: 22 },
  title: { fontFamily: Brand.fonts.display, fontSize: 26, color: colors.ink, marginBottom: 20 },
  list: { flex: 1 },
  sectionLabel: {
    fontFamily: Brand.fonts.body,
    fontSize: 12,
    color: colors.muted,
    marginBottom: 8,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 13,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
  },
  dot: { width: 9, height: 9, borderRadius: 5, marginRight: 12 },
  skinRow: { flexDirection: 'row', gap: 10, paddingVertical: 8 },
  skinOption: {
    flex: 1,
    alignItems: 'center',
    gap: 6,
    paddingVertical: 8,
    borderRadius: 14,
    borderWidth: 2,
    borderColor: 'transparent',
  },
  skinSwatch: {
    width: 52,
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    padding: 7,
    justifyContent: 'space-between',
  },
  skinCard: { height: 14, borderRadius: 4 },
  skinDot: { width: 12, height: 12, borderRadius: 6, alignSelf: 'flex-end' },
  skinLabel: { fontFamily: Brand.fonts.bodyBold, fontSize: 12, color: colors.muted },
  timeValue: { fontFamily: Brand.fonts.bodyBold, fontSize: 16, color: colors.sproutDark },
  rowLabel: { flex: 1, fontFamily: Brand.fonts.body, fontSize: 15, color: colors.ink },
  code: { fontFamily: Brand.fonts.bodyBold, fontSize: 17, letterSpacing: 2, color: colors.sproutDark },
  copiedText: { fontFamily: Brand.fonts.body, fontSize: 12, color: colors.sprout, marginTop: 4 },
  rowMeta: { fontFamily: Brand.fonts.body, fontSize: 12, color: colors.muted },
  backText: { fontFamily: Brand.fonts.bodyBold, color: colors.sprout, fontSize: 15 },
}));