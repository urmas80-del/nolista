import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  Pressable,
  StyleSheet,
  ActivityIndicator,
  KeyboardAvoidingView,
  Share,
  Platform,
  Animated,
  AppState,
} from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Clipboard from 'expo-clipboard';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import ReorderableList, {
  useReorderableDrag,
  type ReorderableListReorderEvent,
} from 'react-native-reorderable-list';
import { Brand } from '@/constants/brand';
import { makeStyles, useColors } from '@/theme';
import type { Palette } from '@/constants/brand';
import { BOARD_ICONS, boardAccent } from '@/constants/boards';
import ShareModal from '@/components/share-modal';
import MemberFaces from '@/components/member-faces';
import DueDatePicker, { type PickedDue } from '@/components/due-date-picker';
import { dueLabel, dueStatus, timeLabel, type DueStatus } from '@/utils/due-dates';
import { onDueDateSet, requestReminderSync } from '@/utils/reminders';
import { friendlyError } from '@/utils/errors';
import {
  moveItem,
  newSinceLastVisit,
  removeById,
  sortByPosition,
  toggleDone,
  upsertById,
} from '@/utils/task-list';
import { listAsText } from '@/utils/list-text';
import { personName, sharedWithLabel } from '@/utils/names';
import { showAlert } from '@/utils/dialog';
import { hereLabel, othersHere, type PresenceState } from '@/utils/presence';
import { supabase } from '../../lib/supabase';

type Task = {
  id: string;
  title: string;
  is_done: boolean;
  due_date: string | null;
  due_time: string | null;
  recurrence_rule: string | null;
  position: number;
  created_by: string | null;
  created_at: string | null;
};

const TASK_COLUMNS =
  'id, title, is_done, due_date, due_time, recurrence_rule, position, created_by, created_at';

// How long a new item glows when you open the list.
const GLOW_MS = 3000;

type Suggestion = {
  id: string;
  item_name: string;
  use_count: number;
};

type SameTypeBoard = { id: string; owner_id: string; member_names: string[] | null };

type Board = {
  id: string;
  name: string;
  type: string;
  caching_enabled?: boolean;
  owner_id: string;
  member_names?: string[];
};

function toTask(row: Record<string, any>): Task {
  return {
    id: row.id,
    title: row.title,
    is_done: row.is_done,
    due_date: row.due_date ?? null,
    due_time: row.due_time ?? null,
    recurrence_rule: row.recurrence_rule ?? null,
    position: row.position ?? 0,
    created_by: row.created_by ?? null,
    created_at: row.created_at ?? null,
  };
}

function dueColors(colors: Palette): Record<DueStatus, string> {
  return {
    overdue: colors.danger,
    today: colors.marigoldDark,
    soon: colors.sproutDark,
    later: colors.muted,
  };
}

function dueColor(task: { is_done: boolean; due_date: string }, colors: Palette) {
  return task.is_done ? colors.muted : dueColors(colors)[dueStatus(task.due_date)];
}

export default function TaskListScreen({
  board,
  isPremium,
  onBack,
  onRenamed,
  onGone,
  openShare = false,
}: {
  board: Board;
  isPremium: boolean;
  openShare?: boolean;
  onBack: () => void;
  onRenamed: (newName: string) => void;
  onGone: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const [tasks, setTasks] = useState<Task[]>([]);
  const [loading, setLoading] = useState(true);
  const [newTitle, setNewTitle] = useState('');
  const [suggestions, setSuggestions] = useState<Suggestion[]>([]);
  const [shareOpen, setShareOpen] = useState(() => openShare && board.type !== 'focus');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [recurrenceRule, setRecurrenceRule] = useState<'daily' | 'weekly' | 'monthly' | null>(null);
  const [recurrenceStrategy, setRecurrenceStrategy] = useState<'add_on_top' | 'recur_on_complete'>(
    'add_on_top'
  );
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(board.name);
  const [myId, setMyId] = useState<string | null>(null);
  // Due date for the item being typed, and which date the picker is editing.
  const [newDueDate, setNewDueDate] = useState<string | null>(null);
  const [newDueTime, setNewDueTime] = useState<string | null>(null);
  const [dateTarget, setDateTarget] = useState<'new' | Task | null>(null);
  // Other Market/Together boards you have, for the merge options in the menu.
  const [sameType, setSameType] = useState<SameTypeBoard[]>([]);
  const insets = useSafeAreaInsets();
  // Items someone else added since your last visit (or live while you look)
  // glow briefly. Last visit per board is kept on this phone.
  const [glowIds, setGlowIds] = useState<Set<string>>(() => new Set());
  // Who added what, on shared boards: names of other people by user id
  // (same naming as the board faces, so colours match).
  const [authorNames, setAuthorNames] = useState<Record<string, string>>({});
  const isShared = (board.member_names?.length ?? 0) > 0;
  // Names of the other people who have this board open right now.
  const [hereNow, setHereNow] = useState<string[]>([]);

  useEffect(() => {
    if (board.type === 'focus') return;
    let active = true;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    let name = '';

    function track() {
      if (channel && AppState.currentState === 'active') channel.track({ name }).catch(() => {});
    }

    (async () => {
      const { data } = await supabase.auth.getUser();
      if (!data.user || !active) return;
      const myId = data.user.id;
      const { data: profile } = await supabase
        .from('profiles')
        .select('display_name, email')
        .eq('id', myId)
        .maybeSingle();
      if (!active) return;
      name = personName(profile ?? { email: data.user.email });
      // One presence key per person, so two devices count once.
      const ch = supabase.channel(`presence:${board.id}`, { config: { presence: { key: myId } } });
      channel = ch;
      ch.on('presence', { event: 'sync' }, () => {
        if (active) setHereNow(othersHere(ch.presenceState() as PresenceState, myId));
      }).subscribe((status) => {
        if (status === 'SUBSCRIBED') track();
      });
    })();

    // Leave while the app is in the background, come back when it returns.
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') track();
      else channel?.untrack().catch(() => {});
    });

    return () => {
      active = false;
      sub.remove();
      if (channel) supabase.removeChannel(channel);
    };
  }, [board.id, board.type]);
  const missingAuthors = isShared
    ? [...new Set(tasks.map((t) => t.created_by).filter((id): id is string => !!id && id !== myId))]
        .filter((id) => !(id in authorNames))
        .sort()
        .join(',')
    : '';
  useEffect(() => {
    if (!missingAuthors) return;
    const ids = missingAuthors.split(',');
    supabase
      .from('profiles')
      .select('id, display_name, email')
      .in('id', ids)
      .then(({ data }) => {
        // People you no longer share a board with can't be read: no badge.
        const found: Record<string, string> = Object.fromEntries(ids.map((id) => [id, '']));
        (data ?? []).forEach((p) => (found[p.id] = personName(p)));
        setAuthorNames((current) => ({ ...current, ...found }));
      });
  }, [missingAuthors]);
  const [lastSeen, setLastSeen] = useState<{ value: string | null } | null>(null);
  const glowChecked = useRef(false);
  const myIdRef = useRef<string | null>(null);

  function glow(ids: string[]) {
    if (ids.length === 0) return;
    setGlowIds((current) => new Set([...current, ...ids]));
    setTimeout(() => {
      setGlowIds((current) => {
        const next = new Set(current);
        ids.forEach((id) => next.delete(id));
        return next;
      });
    }, GLOW_MS + 500);
  }

  // Once the first load, your id and the last visit are all known.
  useEffect(() => {
    if (glowChecked.current || loading || !myId || !lastSeen) return;
    glowChecked.current = true;
    glow(newSinceLastVisit(tasks, myId, lastSeen.value));
  }, [loading, myId, lastSeen, tasks]);

  useEffect(() => {
    const seenKey = `nolista.lastSeen.${board.id}`;
    glowChecked.current = false;
    AsyncStorage.getItem(seenKey)
      .then((value) => setLastSeen({ value }))
      .catch(() => setLastSeen({ value: null }))
      .finally(() => AsyncStorage.setItem(seenKey, new Date().toISOString()).catch(() => {}));

    loadTasks();
    supabase.auth.getUser().then(({ data }) => {
      myIdRef.current = data.user?.id ?? null;
      setMyId(data.user?.id ?? null);
    });

    // Live updates: changes made by anyone sharing this board.
    // Our own changes come back here too; upsertTask/removeTask are idempotent.
    const channel = supabase
      .channel(`tasks:${board.id}`)
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'public', table: 'tasks', filter: `sheet_id=eq.${board.id}` },
        (payload) => {
          const row = toTask(payload.new);
          upsertTask(row);
          if (row.created_by && myIdRef.current && row.created_by !== myIdRef.current) glow([row.id]);
        }
      )
      .on(
        'postgres_changes',
        { event: 'UPDATE', schema: 'public', table: 'tasks', filter: `sheet_id=eq.${board.id}` },
        (payload) => upsertTask(toTask(payload.new))
      )
      // Filters don't apply to DELETE events, so this receives deletes from
      // every board; removing an id that isn't in this list is a no-op.
      .on(
        'postgres_changes',
        { event: 'DELETE', schema: 'public', table: 'tasks' },
        (payload) => {
          const id = (payload.old as { id?: string }).id;
          if (id) removeTask(id);
        }
      )
      .subscribe((status) => {
        // Fires on first connect and after every reconnect (e.g. app back
        // from background). Refetch quietly to pick up anything missed.
        if (status === 'SUBSCRIBED') loadTasks(false);
      });

    return () => {
      supabase.removeChannel(channel);
      // Leaving counts as having seen everything up to now.
      AsyncStorage.setItem(seenKey, new Date().toISOString()).catch(() => {});
    };
  }, [board.id]);

  // Open items with a date decide the reminders. When that set changes (by
  // you or live from someone else), rebuild them so done or deleted items
  // aren't reminded. The first load only records the starting point.
  const reminderKey = tasks
    .filter((t) => !t.is_done && t.due_date)
    .map((t) => `${t.id}|${t.title}|${t.due_date}|${t.due_time ?? ''}`)
    .sort()
    .join(';');
  const lastReminderKey = useRef<string | null>(null);
  useEffect(() => {
    if (loading) return;
    if (lastReminderKey.current !== null && lastReminderKey.current !== reminderKey) {
      requestReminderSync();
    }
    lastReminderKey.current = reminderKey;
  }, [reminderKey, loading]);

  function upsertTask(row: Task) {
    setTasks((current) => sortByPosition(upsertById(current, row)));
  }

  function removeTask(id: string) {
    setTasks((current) => removeById(current, id));
  }

  const query = newTitle.trim();
  const suggestionsEnabled = !!board.caching_enabled && query.length > 0;
  // Derived instead of cleared in an effect: nothing typed means no suggestions.
  const visibleSuggestions = suggestionsEnabled ? suggestions : [];

  useEffect(() => {
    if (!suggestionsEnabled) return;

    // A newer keystroke cancels this request, so results can't arrive out of order.
    let cancelled = false;
    const timeout = setTimeout(async () => {
      // Escape LIKE wildcards so typing "%" or "_" matches literally.
      const prefix = query.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`);
      const { data, error } = await supabase
        .from('board_item_cache')
        .select('id, item_name, use_count')
        .eq('sheet_id', board.id)
        .ilike('normalized_name', `${prefix}%`)
        .order('use_count', { ascending: false })
        .order('last_used_at', { ascending: false })
        .limit(5);

      if (cancelled) return;
      if (error) {
        console.log('fetchSuggestions error:', error.message);
        return;
      }
      setSuggestions(data ?? []);
    }, 150);

    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [query, suggestionsEnabled, board.id]);

  async function deleteSuggestion(s: Suggestion) {
    setSuggestions((current) => current.filter((item) => item.id !== s.id));
    const { error } = await supabase.from('board_item_cache').delete().eq('id', s.id);
    if (error) {
      setSuggestions((current) => [s, ...current]);
      showAlert('Could not remove suggestion', friendlyError(error));
    }
  }

  async function loadTasks(showSpinner = true) {
    if (showSpinner) setLoading(true);
    const { data, error } = await supabase
      .from('tasks')
      .select(TASK_COLUMNS)
      .eq('sheet_id', board.id)
      .order('position', { ascending: true });

    if (error) {
      // Silent refreshes keep the current list; a failed first load would
      // look like an empty board, so say so.
      if (showSpinner) showAlert('Could not load items', friendlyError(error));
      else console.log('loadTasks error:', error.message);
    } else {
      setTasks(sortByPosition(data ?? []));
    }
    setLoading(false);
  }

  async function addTask(titleOverride?: string) {
    const title = (titleOverride ?? newTitle).trim();
    if (!title) return;
    setNewTitle('');
    setSuggestions([]);

    const { data, error } = await supabase
      .from('tasks')
      .insert({
        sheet_id: board.id,
        title,
        recurrence_rule: recurrenceRule,
        recurrence_strategy: recurrenceRule ? recurrenceStrategy : null,
        due_date: newDueDate,
        due_time: newDueDate ? newDueTime : null,
      })
      .select(TASK_COLUMNS)
      .single();

    setRecurrenceRule(null);
    setPickerOpen(false);
    setNewDueDate(null);
    setNewDueTime(null);

    if (error) {
      showAlert('Could not add item', friendlyError(error));
      return;
    }

    if (data) {
      upsertTask(data);
      // The database puts new items above the done ones, shifting those down
      // if needed; refetch so the shifted positions show right away.
      if (tasks.some((t) => t.is_done && t.position <= data.position)) loadTasks(false);
    }
  }

  // Ticking moves the item below the last open one (unticking: to the end
  // of the open items), so open items stay on top for everyone.
  async function toggleTask(task: Task) {
    const { items, moved, renumber } = toggleDone(tasks, task.id);
    setTasks(items);

    const updates = renumber
      ? items.map((t) =>
          supabase
            .from('tasks')
            .update(t.id === moved.id ? { is_done: moved.is_done, position: t.position } : { position: t.position })
            .eq('id', t.id)
        )
      : [supabase.from('tasks').update({ is_done: moved.is_done, position: moved.position }).eq('id', task.id)];
    const failed = (await Promise.all(updates)).find((r) => r.error);

    if (failed?.error) {
      loadTasks(false); // back to the saved state
      showAlert('Could not update item', friendlyError(failed.error));
      return;
    }

    // Completing a recurring task makes the database reset it or add the next
    // one. Realtime delivers that too; the refetch covers a dropped connection.
    if (task.recurrence_rule && !task.is_done) {
      loadTasks(false);
    }
  }

  async function setTaskDue(task: Task, picked: PickedDue) {
    const due = { due_date: picked?.date ?? null, due_time: picked?.time ?? null };
    if (task.due_date === due.due_date && timeLabel(task.due_time) === timeLabel(due.due_time)) return;
    upsertTask({ ...task, ...due });
    const { error } = await supabase.from('tasks').update(due).eq('id', task.id);
    if (error) {
      upsertTask(task); // roll back
      showAlert('Could not set the date', friendlyError(error));
    }
  }

  function onDatePicked(value: PickedDue) {
    // First date ever: ask for notification permission (reminders are
    // scheduled when the app goes to the background).
    if (value) onDueDateSet();
    if (dateTarget === 'new') {
      setNewDueDate(value?.date ?? null);
      setNewDueTime(value?.time ?? null);
    } else if (dateTarget) setTaskDue(dateTarget, value);
  }

  function confirmDelete(task: Task) {
    if (task.is_done) {
      deleteTask(task);
      return;
    }
    showAlert('Delete this item?', task.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => deleteTask(task),
      },
    ]);
  }

  async function deleteTask(task: Task) {
    removeTask(task.id);
    const { error } = await supabase.from('tasks').delete().eq('id', task.id);
    if (error) {
      showAlert('Could not delete item', friendlyError(error));
      loadTasks(false); // put it back in its original position
    }
  }

  // Drag and drop: save only the moved item (or, rarely, renumber the list).
  async function onReorder({ from, to }: ReorderableListReorderEvent) {
    if (from === to) return;
    const { items, moved, renumber } = moveItem(tasks, from, to);
    setTasks(items);
    const changed = renumber ? items : [moved];
    const results = await Promise.all(
      changed.map((t) => supabase.from('tasks').update({ position: t.position }).eq('id', t.id))
    );
    const failed = results.find((r) => r.error);
    if (failed?.error) {
      showAlert('Could not move item', friendlyError(failed.error));
      loadTasks(false); // back to the saved order
    }
  }

  function toggleRecurrencePicker() {
    if (!isPremium) {
      showAlert('Premium feature', 'Recurring tasks are part of Nolista Premium.');
      return;
    }
    setPickerOpen((open) => !open);
  }

  async function saveName() {
    const trimmed = nameDraft.trim();
    if (!trimmed || trimmed === board.name) {
      setEditingName(false);
      setNameDraft(board.name);
      return;
    }
    const { error } = await supabase.from('task_sheets').update({ name: trimmed }).eq('id', board.id);
    setEditingName(false);
    if (error) {
      showAlert('Could not rename board', friendlyError(error));
      return;
    }
    onRenamed(trimmed);
  }

  async function clearCompleted() {
    setMenuOpen(false);
    const completedIds = tasks.filter((t) => t.is_done).map((t) => t.id);
    if (completedIds.length === 0) return;

    setTasks((current) => current.filter((t) => !t.is_done));
    const { error } = await supabase
      .from('tasks')
      .delete()
      .eq('sheet_id', board.id)
      .eq('is_done', true);

    if (error) {
      showAlert('Could not clear completed items', friendlyError(error));
      loadTasks(false);
    }
  }

  function confirmClearList() {
    setMenuOpen(false);
    showAlert(
      'Clear list?',
      `This removes every item in ${board.name}, done or not. Suggestion history stays, so you can quickly add things back.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Clear', style: 'destructive', onPress: clearList },
      ]
    );
  }

  async function clearList() {
    setTasks([]);
    const { error } = await supabase.from('tasks').delete().eq('sheet_id', board.id);
    if (error) {
      showAlert('Could not clear the list', friendlyError(error));
      loadTasks(false);
    }
  }

  async function sendAsText() {
    if (!isPremium) {
      showAlert('Premium feature', 'Sending a list as text (WhatsApp, SMS…) is part of Nolista Premium.');
      return;
    }
    try {
      // Browsers mostly have no share sheet: copy instead, ready to paste.
      if (Platform.OS === 'web') {
        await Clipboard.setStringAsync(listAsText(board, tasks));
        showAlert('Copied', 'The list is on your clipboard. Paste it into WhatsApp, an email or a message.');
        return;
      }
      await Share.share({ message: listAsText(board, tasks) });
    } catch (e) {
      showAlert('Could not share', e instanceof Error ? e.message : String(e));
    }
  }

  const builtIn = board.type === 'market' || board.type === 'together';
  const typeName = board.type === 'market' ? 'Market' : 'Together';

  async function loadSameType() {
    if (!builtIn) return;
    const { data } = await supabase
      .from('board_summaries')
      .select('id, owner_id, member_names')
      .eq('type', board.type)
      .neq('id', board.id);
    setSameType(data ?? []);
  }

  function toggleMenu() {
    if (!menuOpen) loadSameType();
    setMenuOpen(!menuOpen);
  }

  function openBoard(id: string) {
    router.replace({ pathname: '/board/[id]', params: { id } });
  }

  // From your own board: fold it into a shared one you joined.
  function confirmMergeInto(target: SameTypeBoard) {
    setMenuOpen(false);
    const owner = target.member_names?.[0] ?? 'the shared';
    showAlert(
      `Merge into ${owner}’s ${typeName}?`,
      `Your items, suggestions and the people you shared this board with move there, ` +
        `so everyone uses one list. You can unmerge later.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Merge',
          onPress: async () => {
            const { error } = await supabase.rpc('merge_into_board', { p_target: target.id });
            if (error) {
              showAlert('Could not merge', friendlyError(error));
              return;
            }
            openBoard(target.id);
          },
        },
      ]
    );
  }

  function confirmUnmerge() {
    setMenuOpen(false);
    showAlert(
      `Unmerge ${board.name}?`,
      `You get your own ${typeName} back with your items, and the people you brought in when you ` +
        `merged move back to it. You stay on this shared board too.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Unmerge',
          onPress: async () => {
            const { data, error } = await supabase.rpc('unmerge_board', { p_board: board.id });
            if (error) {
              showAlert('Could not unmerge', friendlyError(error));
              return;
            }
            if (data) openBoard(data as string);
            else onGone();
          },
        },
      ]
    );
  }

  function confirmMerge() {
    setMenuOpen(false);
    showAlert(
      `Merge your ${typeName} into this board?`,
      `Your own ${typeName} items, suggestions and the people you shared it with move here, ` +
        `so everyone uses one list. You can unmerge later.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Merge', onPress: mergeIntoThis },
      ]
    );
  }

  async function mergeIntoThis() {
    const { error } = await supabase.rpc('merge_into_board', { p_target: board.id });
    if (error) {
      showAlert('Could not merge', friendlyError(error));
      return;
    }
    loadTasks(false);
    showAlert('Merged', 'Your items are on this board now.');
  }

  function confirmLeave() {
    setMenuOpen(false);
    showAlert(
      `Leave ${board.name}?`,
      builtIn
        ? `You’ll keep your own ${board.name} with a copy of these items. Changes stop syncing with the others.`
        : 'The board will disappear from your list. The owner can invite you again.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Leave', style: 'destructive', onPress: leave },
      ]
    );
  }

  async function leave() {
    const { error } = await supabase
      .from('sheet_collaborators')
      .delete()
      .eq('sheet_id', board.id)
      .eq('user_id', myId ?? '');
    if (error) {
      showAlert('Could not leave board', friendlyError(error));
      return;
    }
    onGone();
  }

  const doneCount = tasks.filter((t) => t.is_done).length;
  const isOwner = board.owner_id === myId;
  const isMember = !isOwner && myId !== null;
  const ownsSameType = sameType.some((b) => b.owner_id === myId);
  const joinedSameType = sameType.filter((b) => b.owner_id !== myId);
  const sharedLabel = sharedWithLabel(board.member_names);

  return (
    // Expo apps are edge-to-edge on Android, so the window doesn't resize for
    // the keyboard; padding keeps the add row above it on both platforms.
    <KeyboardAvoidingView
      behavior="padding"
      style={[styles.container, { paddingTop: insets.top + 16 }]}
    >
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <Pressable onPress={onBack}>
            <Text style={styles.backText}>‹ Boards</Text>
          </Pressable>
          <Pressable onPress={toggleMenu} hitSlop={10}>
            <Ionicons name="ellipsis-horizontal" size={20} color={colors.muted} />
          </Pressable>
        </View>

        {menuOpen && (
          <>
            <Pressable style={styles.menuBackdrop} onPress={() => setMenuOpen(false)} />
            <View style={styles.dropdownMenu}>
              <Pressable style={styles.dropdownItem} onPress={clearCompleted}>
                <Text style={styles.dropdownItemText}>Clear completed</Text>
              </Pressable>
              <Pressable style={styles.dropdownItem} onPress={confirmClearList}>
                <Text style={[styles.dropdownItemText, styles.dropdownItemDanger]}>Clear list</Text>
              </Pressable>
              {builtIn &&
                isOwner &&
                joinedSameType.map((b) => (
                  <Pressable key={b.id} style={styles.dropdownItem} onPress={() => confirmMergeInto(b)}>
                    <Text style={styles.dropdownItemText}>
                      Merge into {b.member_names?.[0] ?? 'shared'}’s {typeName}
                    </Text>
                  </Pressable>
                ))}
              {builtIn && isMember && ownsSameType && (
                <Pressable style={styles.dropdownItem} onPress={confirmMerge}>
                  <Text style={styles.dropdownItemText}>Merge my {typeName} here</Text>
                </Pressable>
              )}
              {builtIn && isMember && !ownsSameType && (
                <Pressable style={styles.dropdownItem} onPress={confirmUnmerge}>
                  <Text style={styles.dropdownItemText}>Unmerge</Text>
                </Pressable>
              )}
              {isMember && (!builtIn || ownsSameType) && (
                <Pressable style={styles.dropdownItem} onPress={confirmLeave}>
                  <Text style={[styles.dropdownItemText, styles.dropdownItemDanger]}>Leave board</Text>
                </Pressable>
              )}
            </View>
          </>
        )}

        <View style={styles.headerRow}>
          <View
            style={[
              styles.headerIcon,
              { backgroundColor: boardAccent(board.type, colors).bg },
            ]}
          >
            <Ionicons
              name={(BOARD_ICONS[board.type] ?? BOARD_ICONS.custom) as any}
              size={22}
              color={boardAccent(board.type, colors).text}
            />
          </View>
          <View style={{ flex: 1 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {board.type === 'custom' && isOwner && editingName ? (
                <>
                  <TextInput
                    placeholderTextColor={colors.muted}
                    style={styles.nameInput}
                    value={nameDraft}
                    onChangeText={setNameDraft}
                    autoFocus
                    onSubmitEditing={saveName}
                  />
                  <Pressable onPress={saveName} hitSlop={10}>
                    <Ionicons name="checkmark" size={20} color={colors.sprout} />
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={styles.title}>{board.name}</Text>
                  {board.type === 'custom' && isOwner && (
                    <Pressable onPress={() => setEditingName(true)} hitSlop={10}>
                      <Ionicons name="pencil-outline" size={14} color={colors.muted} />
                    </Pressable>
                  )}
                </>
              )}
            </View>
            {sharedLabel && (
              <View style={styles.sharedRow}>
                <MemberFaces names={board.member_names ?? []} ring={colors.paper} size={22} />
                <Text style={[styles.shared, { marginTop: 0, flex: 1 }]} numberOfLines={1}>
                  {sharedLabel}
                </Text>
              </View>
            )}
            {hereNow.length > 0 && (
              <View style={styles.hereRow}>
                <View style={styles.hereDot} />
                <MemberFaces names={hereNow} ring={colors.paper} size={18} />
                <Text style={styles.hereText} numberOfLines={1}>
                  {hereLabel(hereNow)}
                </Text>
              </View>
            )}
            <Text style={styles.count}>{doneCount} of {tasks.length} done</Text>
          </View>
          {/* Two different kinds of sharing:
              person-add = invite people to the live board (owners only)
              share     = send a text copy to WhatsApp, SMS… (Premium) */}
          <View style={styles.headerActions}>
            {board.type !== 'focus' && isOwner && (
              <Pressable
                onPress={() => setShareOpen(true)}
                hitSlop={8}
                style={styles.invitePill}
                accessibilityLabel="Invite people"
              >
                <Ionicons name="person-add" size={15} color={colors.onAccent} />
                <Text style={styles.invitePillText}>Invite</Text>
              </Pressable>
            )}
            <Pressable
              onPress={sendAsText}
              hitSlop={8}
              style={styles.headerAction}
              accessibilityLabel="Send list as text"
            >
              <Ionicons
                name="share-outline"
                size={20}
                color={isPremium ? colors.sprout : colors.muted}
              />
            </Pressable>
          </View>
        </View>
      </View>

      {loading ? (
        <ActivityIndicator color={colors.sprout} style={{ marginTop: 40 }} />
      ) : (
        <ReorderableList
          data={tasks}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          onReorder={onReorder}
          renderItem={({ item }) => (
            <TaskRow
              item={item}
              glow={glowIds.has(item.id)}
              author={isShared && item.created_by && item.created_by !== myId ? authorNames[item.created_by] || null : null}
              onToggle={toggleTask}
              onPickDate={setDateTarget}
              onDelete={confirmDelete}
            />
          )}
        />
      )}

      {visibleSuggestions.length > 0 && (
        <View style={styles.suggestList}>
          {visibleSuggestions.map((s) => (
            <View key={s.id} style={styles.suggestRow}>
              <Pressable style={styles.suggestMain} onPress={() => addTask(s.item_name)}>
                <Text style={styles.suggestName}>{s.item_name}</Text>
                <Text style={styles.suggestMeta}>added {s.use_count}x</Text>
              </Pressable>
              <Pressable
                onPress={() => deleteSuggestion(s)}
                style={styles.suggestDeleteBtn}
                hitSlop={10}
              >
                <Ionicons name="trash-outline" size={15} color={colors.faint} />
              </Pressable>
            </View>
          ))}
        </View>
      )}

      {pickerOpen && (
        <View style={styles.recurrenceBar}>
          {(['daily', 'weekly', 'monthly'] as const).map((rule) => (
            <Pressable
              key={rule}
              style={[styles.ruleChip, recurrenceRule === rule && styles.ruleChipActive]}
              onPress={() => setRecurrenceRule(rule)}
            >
              <Text
                style={[styles.ruleChipText, recurrenceRule === rule && styles.ruleChipTextActive]}
              >
                {rule[0].toUpperCase() + rule.slice(1)}
              </Text>
            </Pressable>
          ))}
          {recurrenceRule && (
            <Pressable
              style={styles.strategyToggle}
              onPress={() =>
                setRecurrenceStrategy((s) => (s === 'add_on_top' ? 'recur_on_complete' : 'add_on_top'))
              }
            >
              <Text style={styles.strategyText}>
                {recurrenceStrategy === 'add_on_top' ? 'Add on top' : 'Recur on complete'}
              </Text>
            </Pressable>
          )}
        </View>
      )}

      {newDueDate && (
        <View style={styles.newDueRow}>
          <Pressable style={styles.newDueChip} onPress={() => setDateTarget('new')}>
            <Ionicons name="calendar-outline" size={13} color={dueColors(colors)[dueStatus(newDueDate)]} />
            <Text style={[styles.dueTagText, { color: dueColors(colors)[dueStatus(newDueDate)] }]}>
              Due {dueLabel(newDueDate)}
              {newDueTime ? ` · ${timeLabel(newDueTime)}` : ''}
            </Text>
          </Pressable>
          <Pressable
            onPress={() => {
              setNewDueDate(null);
              setNewDueTime(null);
            }}
            hitSlop={10}
            accessibilityLabel="Remove date"
          >
            <Ionicons name="close-circle" size={16} color={colors.muted} />
          </Pressable>
        </View>
      )}

      {/* Keep the add row clear of the Android navigation bar / iOS home indicator. */}
      <View style={[styles.addRow, { paddingBottom: 16 + insets.bottom }]}>
        <Pressable onPress={() => setDateTarget('new')} style={styles.repeatBtn} accessibilityLabel="Due date">
          <Ionicons
            name="calendar-outline"
            size={20}
            color={newDueDate ? colors.sprout : colors.muted}
          />
        </Pressable>
        <Pressable onPress={toggleRecurrencePicker} style={styles.repeatBtn}>
          <Ionicons
            name="repeat-outline"
            size={20}
            color={recurrenceRule ? colors.sprout : colors.muted}
          />
        </Pressable>
        <TextInput
          placeholderTextColor={colors.muted}
          style={styles.addInput}
          placeholder="Add an item..."
          value={newTitle}
          onChangeText={setNewTitle}
          onSubmitEditing={() => addTask()}
          returnKeyType="done"
        />
        <Pressable style={styles.addBtn} onPress={() => addTask()}>
          <Text style={styles.addBtnText}>Add</Text>
        </Pressable>
      </View>

      <DueDatePicker
        visible={dateTarget !== null}
        value={
          dateTarget === 'new'
            ? { date: newDueDate, time: newDueTime }
            : { date: dateTarget?.due_date ?? null, time: dateTarget?.due_time ?? null }
        }
        onPick={onDatePicked}
        onClose={() => setDateTarget(null)}
      />

      <ShareModal
        visible={shareOpen}
        boardId={board.id}
        boardName={board.name}
        onClose={() => setShareOpen(false)}
      />
    </KeyboardAvoidingView>
  );
}

/**
 * One item. Drag it by the handle on the left, or by long-pressing the row
 * (a quick tap still ticks it). Its own component because the drag hook
 * only works inside a list item.
 */
function TaskRow({
  item,
  glow,
  author,
  onToggle,
  onPickDate,
  onDelete,
}: {
  item: Task;
  glow: boolean;
  /** Name of whoever added it, when that's someone else on a shared board. */
  author: string | null;
  onToggle: (task: Task) => void;
  onPickDate: (task: Task) => void;
  onDelete: (task: Task) => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const drag = useReorderableDrag();
  const color = item.due_date ? dueColor({ ...item, due_date: item.due_date }, colors) : undefined;

  // New-item glow: show, hold, then fade out.
  const [glowOpacity] = useState(() => new Animated.Value(0));
  useEffect(() => {
    if (!glow) return;
    glowOpacity.setValue(1);
    Animated.sequence([
      Animated.delay(GLOW_MS * 0.4),
      Animated.timing(glowOpacity, { toValue: 0, duration: GLOW_MS * 0.6, useNativeDriver: true }),
    ]).start();
  }, [glow, glowOpacity]);

  return (
    <View style={styles.row}>
      <Animated.View pointerEvents="none" style={[styles.glow, { opacity: glowOpacity }]} />
      <Pressable
        onPressIn={drag}
        style={styles.dragHandle}
        hitSlop={{ top: 8, bottom: 8, left: 10 }}
        accessibilityLabel="Drag to reorder"
      >
        <Ionicons name="reorder-two" size={18} color={colors.faint} />
      </Pressable>
      <Pressable
        style={styles.rowMain}
        onPress={() => onToggle(item)}
        onLongPress={drag}
        delayLongPress={300}
      >
        <View style={[styles.checkbox, item.is_done && styles.checkboxChecked]} />
        <View style={{ flex: 1 }}>
          <Text style={[styles.taskName, item.is_done && styles.taskDone]}>{item.title}</Text>
          {(item.due_date || item.recurrence_rule) && (
            <View style={styles.recurrenceTag}>
              {item.due_date && (
                <Pressable onPress={() => onPickDate(item)} hitSlop={6} style={styles.dueTag}>
                  <Ionicons name="calendar-outline" size={12} color={color} />
                  <Text style={[styles.dueTagText, { color }]}>
                    {!item.is_done && dueStatus(item.due_date) === 'overdue' ? 'Overdue · ' : ''}
                    {dueLabel(item.due_date)}
                    {item.due_time ? ` · ${timeLabel(item.due_time)}` : ''}
                  </Text>
                </Pressable>
              )}
              {item.recurrence_rule && (
                <>
                  <Ionicons name="repeat-outline" size={12} color={colors.sprout} />
                  <Text style={styles.recurrenceTagText}>
                    {item.recurrence_rule[0].toUpperCase() + item.recurrence_rule.slice(1)}
                  </Text>
                </>
              )}
            </View>
          )}
        </View>
        {author && (
          <View style={item.is_done ? { opacity: 0.45 } : undefined} accessibilityLabel={`Added by ${author}`}>
            <MemberFaces names={[author]} ring={colors.paper} size={20} max={1} />
          </View>
        )}
      </Pressable>
      {!item.is_done && !item.due_date && (
        <Pressable
          onPress={() => onPickDate(item)}
          style={styles.deleteBtn}
          hitSlop={8}
          accessibilityLabel="Set due date"
        >
          <Ionicons name="calendar-outline" size={17} color={colors.faint} />
        </Pressable>
      )}
      <Pressable onPress={() => onDelete(item)} style={styles.deleteBtn} hitSlop={10}>
        <Ionicons name="trash-outline" size={17} color={colors.faint} />
      </Pressable>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.paper },
  // zIndex keeps the ⋯ menu above the list when it hangs below the header.
  header: { paddingHorizontal: 22, marginBottom: 10, position: 'relative', zIndex: 10, elevation: 10 },
  headerTopRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  backText: { fontFamily: Brand.fonts.bodyBold, color: colors.sprout, fontSize: 15 },
  menuBackdrop: {
    position: 'absolute',
    top: -100,
    left: -100,
    right: -100,
    bottom: -1000,
    zIndex: 10,
  },
  dropdownMenu: {
    position: 'absolute',
    top: 34,
    right: 22,
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingVertical: 4,
    minWidth: 170,
    shadowColor: colors.shadow,
    shadowOpacity: 0.14,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
    zIndex: 20,
  },
  dropdownItem: { paddingVertical: 11, paddingHorizontal: 16 },
  dropdownItemText: { fontFamily: Brand.fonts.body, fontSize: 14, color: colors.ink },
  dropdownItemDanger: { color: colors.danger },
  sharedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  hereRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 6 },
  hereDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.sprout },
  hereText: { flex: 1, fontFamily: Brand.fonts.bodyBold, fontSize: 12, color: colors.sproutDark },
  invitePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.sprout,
    borderRadius: 20,
    paddingHorizontal: 12,
    paddingVertical: 7,
  },
  invitePillText: { fontFamily: Brand.fonts.bodyBold, fontSize: 13, color: colors.onAccent },
  headerRow: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  headerIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
  },
  title: { fontFamily: Brand.fonts.display, fontSize: 26, color: colors.ink },
  nameInput: {
    fontFamily: Brand.fonts.display,
    fontSize: 22,
    color: colors.ink,
    borderBottomWidth: 1.4,
    borderBottomColor: colors.sprout,
    minWidth: 140,
    paddingVertical: 2,
  },
  count: { fontFamily: Brand.fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
  shared: { fontFamily: Brand.fonts.body, fontSize: 12.5, color: colors.sprout, marginTop: 2 },
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: 6, marginLeft: 'auto' },
  headerAction: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: colors.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  list: { paddingHorizontal: 22, paddingBottom: 20, gap: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: colors.line,
    // Opaque, so a dragged row hides the ones it passes over.
    backgroundColor: colors.paper,
  },
  glow: { ...StyleSheet.absoluteFill, backgroundColor: colors.glow },
  dragHandle: { paddingRight: 8, paddingVertical: 4, marginLeft: -6 },
  rowMain: { flexDirection: 'row', alignItems: 'center', gap: 14, flex: 1 },
  checkbox: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.6,
    borderColor: colors.border,
  },
  checkboxChecked: { backgroundColor: colors.sprout, borderColor: colors.sprout },
  taskName: { fontFamily: Brand.fonts.body, fontSize: 15.5, color: colors.ink },
  taskDone: { color: colors.faint, textDecorationLine: 'line-through' },
  recurrenceTag: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 2 },
  dueTag: { flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 8 },
  dueTagText: { fontFamily: Brand.fonts.bodyBold, fontSize: 11.5 },
  newDueRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 22, paddingTop: 8 },
  newDueChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    backgroundColor: colors.card,
    borderRadius: 14,
    paddingVertical: 5,
    paddingHorizontal: 10,
  },
  recurrenceTagText: { fontFamily: Brand.fonts.body, fontSize: 11.5, color: colors.sprout },
  deleteBtn: { paddingHorizontal: 8, paddingVertical: 4 },
  suggestList: {
    marginHorizontal: 16,
    marginBottom: 6,
    backgroundColor: colors.card,
    borderRadius: 14,
    overflow: 'hidden',
    shadowColor: colors.shadow,
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
    elevation: 3,
  },
  suggestRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: colors.lineSoft,
  },
  suggestMain: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    paddingLeft: 16,
    paddingRight: 8,
  },
  suggestName: { fontFamily: Brand.fonts.body, fontSize: 15, color: colors.ink },
  suggestMeta: { fontFamily: Brand.fonts.body, fontSize: 11.5, color: colors.muted },
  suggestDeleteBtn: { paddingHorizontal: 14, paddingVertical: 12 },
  repeatBtn: { justifyContent: 'center', paddingHorizontal: 6 },
  recurrenceBar: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    paddingHorizontal: 16,
    paddingBottom: 10,
  },
  ruleChip: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: colors.card,
    borderWidth: 1,
    borderColor: colors.border,
  },
  ruleChipActive: { backgroundColor: colors.sprout, borderColor: colors.sprout },
  ruleChipText: { fontFamily: Brand.fonts.body, fontSize: 12.5, color: colors.ink },
  ruleChipTextActive: { color: colors.onAccent, fontFamily: Brand.fonts.bodyBold },
  strategyToggle: {
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    backgroundColor: colors.stone,
  },
  strategyText: { fontFamily: Brand.fonts.body, fontSize: 12.5, color: colors.ink },
  addRow: {
    flexDirection: 'row',
    gap: 10,
    padding: 16,
    borderTopWidth: 1,
    borderTopColor: colors.line,
    backgroundColor: colors.card,
  },
  addInput: { color: colors.ink,
    flex: 1,
    backgroundColor: colors.lineSoft,
    borderRadius: 12,
    paddingHorizontal: 14,
    height: 44,
    fontFamily: Brand.fonts.body,
    fontSize: 15,
  },
  addBtn: {
    backgroundColor: colors.sprout,
    borderRadius: 12,
    paddingHorizontal: 18,
    justifyContent: 'center',
  },
  addBtnText: { fontFamily: Brand.fonts.bodyBold, color: colors.onAccent, fontSize: 15 },
}));