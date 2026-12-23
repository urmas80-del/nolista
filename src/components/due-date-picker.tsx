import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, Switch, Text, View } from 'react-native';
import DateTimePicker, { DateTimePickerAndroid } from '@react-native-community/datetimepicker';
import { Brand } from '@/constants/brand';
import { makeStyles, useColors, useSkin } from '@/theme';
import { fromDateString, parseTime, toDateString, toTimeString } from '@/utils/due-dates';
import { getReminderSettings } from '@/utils/reminders';
import WebInput from '@/components/web-input';

export type DueValue = { date: string | null; time: string | null };
export type PickedDue = { date: string; time: string | null } | null;

/** A Date on today's date at the given 'HH:MM' (or the default reminder time). */
function timeAsDate(time: string | null, fallback: { hour: number; minute: number }): Date {
  const t = parseTime(time) ?? fallback;
  const d = new Date();
  d.setHours(t.hour, t.minute, 0, 0);
  return d;
}

/**
 * Pick a due date and, optionally, a reminder time.
 * onPick gets { date: 'YYYY-MM-DD', time: 'HH:MM' | null }, or null for "Clear".
 * Without a time, the item is reminded at the default time from Settings.
 * Android: the system date dialog, then the time dialog ("No time" skips it).
 * iOS: a sheet with an inline calendar and an optional time.
 */
export default function DueDatePicker({
  visible,
  value,
  onPick,
  onClose,
}: {
  visible: boolean;
  value: DueValue;
  onPick: (value: PickedDue) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const { dark } = useSkin();
  const styles = useStyles();
  const [draft, setDraft] = useState(() => (value.date ? fromDateString(value.date) : new Date()));
  const [draftTime, setDraftTime] = useState<Date | null>(null);
  const [defaultTime, setDefaultTime] = useState({ hour: 9, minute: 0 });

  // iOS and web: a sheet; start it from the current value each time it opens.
  useEffect(() => {
    if (!visible || Platform.OS === 'android') return;
    getReminderSettings().then((settings) => {
      setDraft(value.date ? fromDateString(value.date) : new Date());
      setDefaultTime(settings);
      setDraftTime(value.time ? timeAsDate(value.time, settings) : null);
    });
    // Only when it opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  // Android has no component to render; open the system dialogs instead.
  useEffect(() => {
    if (!visible || Platform.OS !== 'android') return;

    function openTime(date: string, fallback: { hour: number; minute: number }) {
      DateTimePickerAndroid.open({
        value: timeAsDate(value.time, fallback),
        mode: 'time',
        is24Hour: true,
        neutralButton: { label: 'No time' },
        onChange: (event, picked) => {
          if (event.type === 'set' && picked) {
            onPick({ date, time: toTimeString(picked.getHours(), picked.getMinutes()) });
          } else if (event.type === 'neutralButtonPressed') {
            onPick({ date, time: null });
          } else {
            // Back / outside tap: keep the date, and the time it already had.
            onPick({ date, time: value.time });
          }
          onClose();
        },
      });
    }

    getReminderSettings().then((settings) => {
      DateTimePickerAndroid.open({
        value: value.date ? fromDateString(value.date) : new Date(),
        mode: 'date',
        neutralButton: value.date ? { label: 'Clear' } : undefined,
        onChange: (event, picked) => {
          if (event.type === 'set' && picked) {
            // Let the date dialog close before the time dialog opens.
            const date = toDateString(picked);
            setTimeout(() => openTime(date, settings), 0);
            return;
          }
          if (event.type === 'neutralButtonPressed') onPick(null);
          onClose();
        },
      });
    });
    // Open once per show; value/onPick changes while open don't matter.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  if (Platform.OS === 'android') return null;

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.sheet} onPress={() => {}}>
          {Platform.OS === 'web' ? (
            <View style={styles.webFields}>
              <Text style={styles.timeLabel}>Due date</Text>
              <WebInput
                type="date"
                label="Due date"
                value={toDateString(draft)}
                onChange={(v) => v && setDraft(fromDateString(v))}
              />
              <Text style={[styles.timeLabel, { marginTop: 8 }]}>
                Time (optional, empty = default {toTimeString(defaultTime.hour, defaultTime.minute)})
              </Text>
              <WebInput
                type="time"
                label="Reminder time"
                value={draftTime ? toTimeString(draftTime.getHours(), draftTime.getMinutes()) : ''}
                onChange={(v) => setDraftTime(v ? timeAsDate(v, defaultTime) : null)}
              />
            </View>
          ) : (
          <>
          <DateTimePicker
            value={draft}
            mode="date"
            display="inline"
            accentColor={colors.sprout}
            themeVariant={dark ? 'dark' : 'light'}
            onChange={(_, date) => date && setDraft(date)}
          />
          <View style={styles.timeRow}>
            <Text style={styles.timeLabel}>
              {draftTime
                ? 'Remind at'
                : `Remind at the default time (${toTimeString(defaultTime.hour, defaultTime.minute)})`}
            </Text>
            {draftTime && (
              <DateTimePicker
                value={draftTime}
                mode="time"
                display="compact"
                locale="en_GB"
                accentColor={colors.sprout}
                themeVariant={dark ? 'dark' : 'light'}
                onChange={(_, date) => date && setDraftTime(date)}
              />
            )}
            <Switch
              value={draftTime !== null}
              onValueChange={(on) => setDraftTime(on ? timeAsDate(null, defaultTime) : null)}
              trackColor={{ true: colors.sprout }}
            />
          </View>
          </>
          )}
          <View style={styles.actions}>
            {value.date ? (
              <Pressable
                hitSlop={10}
                onPress={() => {
                  onPick(null);
                  onClose();
                }}
              >
                <Text style={styles.clearText}>Clear</Text>
              </Pressable>
            ) : (
              <View />
            )}
            <View style={styles.rightActions}>
              <Pressable hitSlop={10} onPress={onClose}>
                <Text style={styles.cancelText}>Cancel</Text>
              </Pressable>
              <Pressable
                hitSlop={10}
                onPress={() => {
                  onPick({
                    date: toDateString(draft),
                    time: draftTime ? toTimeString(draftTime.getHours(), draftTime.getMinutes()) : null,
                  });
                  onClose();
                }}
              >
                <Text style={styles.doneText}>Done</Text>
              </Pressable>
            </View>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', justifyContent: 'center', padding: 18 },
  webFields: { gap: 6, padding: 10, maxWidth: 360, width: '100%', alignSelf: 'center' },
  sheet: {
    backgroundColor: colors.card,
    borderRadius: 18,
    padding: 12,
    width: '100%',
    maxWidth: 440,
    alignSelf: 'center',
  },
  timeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  timeLabel: { flex: 1, fontFamily: Brand.fonts.body, fontSize: 14, color: colors.ink },
  actions: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  rightActions: { flexDirection: 'row', gap: 22 },
  clearText: { fontFamily: Brand.fonts.bodyBold, color: colors.danger, fontSize: 15 },
  cancelText: { fontFamily: Brand.fonts.bodyBold, color: colors.muted, fontSize: 15 },
  doneText: { fontFamily: Brand.fonts.bodyBold, color: colors.sprout, fontSize: 15 },
}));
