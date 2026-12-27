import { useCallback, useEffect, useState } from 'react';
import { View, Text, Pressable, FlatList, TextInput, KeyboardAvoidingView, RefreshControl } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Brand } from '@/constants/brand';
import { makeStyles, useColors } from '@/theme';
import MemberFaces from '@/components/member-faces';
import { friendlyError } from '@/utils/errors';
import { sendInvite } from '@/utils/invite';
import { parseInviteTarget } from '@/utils/invite-target';
import { showAlert } from '@/utils/dialog';
import { buildFamily, type FamilyPerson } from '@/utils/family';
import { copyInviteCode, sendInviteMessage } from '@/utils/share-invite';
import { supabase } from '../../lib/supabase';

type BoardOption = { id: string; name: string };

/** The Family tab: everyone you share boards with, in either direction. */
export default function FamilyScreen() {
  const colors = useColors();
  const styles = useStyles();
  const [people, setPeople] = useState<FamilyPerson[]>([]);
  const [myBoards, setMyBoards] = useState<BoardOption[]>([]);
  const [myCode, setMyCode] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [newTarget, setNewTarget] = useState('');
  const [newBoardIds, setNewBoardIds] = useState<string[]>([]);
  const [pickerFor, setPickerFor] = useState<string | null>(null);

  // First display (the focus event can be missed on a cold start)...
  useEffect(() => {
    load();
  }, []);

  // ...and every return to the tab.
  useFocusEffect(
    useCallback(() => {
      load();
    }, [])
  );

  async function load() {
    const { data: userData } = await supabase.auth.getUser();
    const myId = userData.user?.id;
    if (!myId) return;

    const [{ data: me }, { data: sheets }, { data: collaborators }, { data: known }] = await Promise.all([
      supabase.from('profiles').select('handle').eq('id', myId).maybeSingle(),
      // RLS returns only boards you own or are on.
      supabase.from('task_sheets').select('id, name, owner_id, type'),
      supabase.from('sheet_collaborators').select('sheet_id, user_id'),
      supabase.from('known_users').select('contact_email').eq('owner_id', myId),
    ]);
    setMyCode(me?.handle ?? null);

    const allSheets = sheets ?? [];
    const ids = new Set<string>();
    allSheets.forEach((s) => ids.add(s.owner_id));
    (collaborators ?? []).forEach((c) => ids.add(c.user_id));
    ids.delete(myId);
    const knownEmails = (known ?? []).map((k) => k.contact_email);

    const [{ data: byId }, { data: byEmail }] = await Promise.all([
      ids.size
        ? supabase.from('profiles').select('id, email, display_name').in('id', [...ids])
        : Promise.resolve({ data: [] as any[] }),
      knownEmails.length
        ? supabase.from('profiles').select('id, email, display_name').in('email', knownEmails)
        : Promise.resolve({ data: [] as any[] }),
    ]);

    setPeople(
      buildFamily({
        myId,
        sheets: allSheets,
        collaborators: collaborators ?? [],
        profiles: [...(byId ?? []), ...(byEmail ?? [])],
        knownEmails,
      })
    );
    setMyBoards(
      allSheets
        .filter((s) => s.owner_id === myId && s.type !== 'focus')
        .map((s) => ({ id: s.id, name: s.name }))
        .sort((a, b) => a.name.localeCompare(b.name))
    );
    setLoaded(true);
  }

  async function refresh() {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }

  function confirmRemoveFromBoard(person: FamilyPerson, boardId: string, boardName: string) {
    if (!person.id) return;
    showAlert(`Remove ${person.name} from ${boardName}?`, 'They keep their own copy of the items.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove',
        style: 'destructive',
        onPress: async () => {
          const { error } = await supabase
            .from('sheet_collaborators')
            .delete()
            .eq('sheet_id', boardId)
            .eq('user_id', person.id!);
          if (error) showAlert('Could not remove', friendlyError(error));
          load();
        },
      },
    ]);
  }

  function confirmRemovePerson(person: FamilyPerson) {
    if (!person.email) return;
    showAlert(
      `Remove ${person.name}?`,
      'This takes them off every board you own and cancels your invites to them. Boards they own stay as they are.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            const { error } = await supabase.rpc('remove_known_user', { p_contact_email: person.email! });
            if (error) {
              showAlert(`Could not remove ${person.name}`, friendlyError(error));
              return;
            }
            load();
          },
        },
      ]
    );
  }

  async function addPerson() {
    if (newBoardIds.length === 0) {
      showAlert('Missing info', 'Choose at least one board.');
      return;
    }
    const target = parseInviteTarget(newTarget);
    if (target.kind === 'invalid') {
      showAlert('Could not invite', target.message);
      return;
    }
    let label = '';
    for (const sheetId of newBoardIds) {
      const result = await sendInvite(sheetId, newTarget);
      if (!result.ok) {
        const boardName = myBoards.find((b) => b.id === sheetId)?.name ?? 'a board';
        showAlert(`Could not invite to ${boardName}`, result.message);
        load();
        return;
      }
      label = result.label;
    }
    setNewTarget('');
    setNewBoardIds([]);
    setAddOpen(false);
    load();
    showAlert('Invite sent', `${label} will see it on their Home screen.`);
  }

  async function addToBoard(person: FamilyPerson, boardId: string) {
    if (!person.email) return;
    const result = await sendInvite(boardId, person.email);
    if (!result.ok) {
      showAlert('Could not share', result.message);
      return;
    }
    setPickerFor(null);
    load();
    showAlert('Invite sent', `${person.name} will see it on their Home screen.`);
  }

  function renderPerson({ item }: { item: FamilyPerson }) {
    const sharedIds = new Set(item.boards.map((b) => b.id));
    const canAdd = myBoards.filter((b) => !sharedIds.has(b.id));
    const ownsSomething = item.boards.some((b) => b.mine) || item.invitedOnly;
    return (
      <View style={styles.personCard}>
        <View style={styles.personRow}>
          <MemberFaces names={[item.name]} ring={colors.card} size={38} />
          <View style={{ flex: 1 }}>
            <Text style={styles.personName}>{item.name}</Text>
            {item.email && item.email !== item.name && <Text style={styles.personSub}>{item.email}</Text>}
          </View>
          {canAdd.length > 0 && item.email && (
            <Pressable
              onPress={() => setPickerFor(pickerFor === item.key ? null : item.key)}
              hitSlop={10}
              accessibilityLabel={`Share a board with ${item.name}`}
            >
              <Ionicons name="add-circle-outline" size={22} color={colors.sprout} />
            </Pressable>
          )}
          {ownsSomething && item.email && (
            <Pressable onPress={() => confirmRemovePerson(item)} hitSlop={10} accessibilityLabel={`Remove ${item.name}`}>
              <Ionicons name="trash-outline" size={19} color={colors.danger} />
            </Pressable>
          )}
        </View>

        <View style={styles.chipRow}>
          {item.invitedOnly ? (
            <Text style={styles.noBoardsText}>Invited, not on a board yet</Text>
          ) : (
            item.boards.map((b) => (
              <Pressable
                key={b.id}
                style={[styles.boardChip, !b.mine && styles.boardChipTheirs]}
                onPress={() => router.push({ pathname: '/board/[id]', params: { id: b.id } })}
              >
                <Text style={[styles.boardChipText, !b.mine && styles.boardChipTextTheirs]}>
                  {b.name}
                  {!b.mine ? ' · theirs' : ''}
                </Text>
                {b.mine && (
                  <Pressable onPress={() => confirmRemoveFromBoard(item, b.id, b.name)} hitSlop={8}>
                    <Ionicons name="close" size={13} color={colors.sproutDark} />
                  </Pressable>
                )}
              </Pressable>
            ))
          )}
        </View>

        {pickerFor === item.key && (
          <View style={styles.pickerBox}>
            <Text style={styles.pickerLabel}>Share one of your boards:</Text>
            {canAdd.map((b) => (
              <Pressable key={b.id} style={styles.pickerRow} onPress={() => addToBoard(item, b.id)}>
                <Text style={styles.pickerRowText}>{b.name}</Text>
                <Ionicons name="paper-plane-outline" size={15} color={colors.sprout} />
              </Pressable>
            ))}
          </View>
        )}
      </View>
    );
  }

  return (
    <KeyboardAvoidingView behavior="padding" style={styles.container}>
      <Text style={styles.title}>Family</Text>
      <Text style={styles.subtitle}>People you share boards with</Text>

      <FlatList
        data={people}
        keyExtractor={(item) => item.key}
        contentContainerStyle={{ paddingBottom: 30 }}
        keyboardShouldPersistTaps="handled"
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.sprout} />}
        ListHeaderComponent={
          myCode ? (
            <View style={styles.codeCard}>
              <Pressable style={styles.codePill} onPress={() => copyInviteCode(myCode)} accessibilityLabel="Copy your code">
                <Text style={styles.codeLabel}>Your code</Text>
                <Text style={styles.codeValue}>{myCode}</Text>
                <Ionicons name="copy-outline" size={15} color={colors.sproutDark} />
              </Pressable>
              <Pressable style={styles.sendBtn} onPress={() => sendInviteMessage(myCode)}>
                <Ionicons name="paper-plane-outline" size={15} color={colors.onAccent} />
                <Text style={styles.sendText}>Send</Text>
              </Pressable>
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          loaded ? (
            <View style={styles.empty}>
              <Ionicons name="people-outline" size={34} color={colors.faint} />
              <Text style={styles.emptyText}>
                No one yet. Send your code, or add someone below with their code or email.
              </Text>
            </View>
          ) : undefined
        }
        renderItem={renderPerson}
        ListFooterComponent={
          addOpen ? (
            <View style={styles.addBox}>
              <TextInput
                placeholderTextColor={colors.muted}
                style={styles.input}
                placeholder="Invite code (e.g. KTRM47) or email"
                autoCapitalize="none"
                autoCorrect={false}
                value={newTarget}
                onChangeText={setNewTarget}
              />
              <Text style={styles.pickerLabel}>Share which boards?</Text>
              {myBoards.length === 0 && <Text style={styles.noBoardsText}>Create a board on Home first.</Text>}
              {myBoards.map((b) => {
                const selected = newBoardIds.includes(b.id);
                return (
                  <Pressable
                    key={b.id}
                    style={styles.pickerRow}
                    onPress={() =>
                      setNewBoardIds((current) =>
                        selected ? current.filter((id) => id !== b.id) : [...current, b.id]
                      )
                    }
                  >
                    <Text style={styles.pickerRowText}>{b.name}</Text>
                    {selected && <Ionicons name="checkmark" size={16} color={colors.sprout} />}
                  </Pressable>
                );
              })}
              <View style={styles.addActions}>
                <Pressable style={styles.cancelBtn} onPress={() => setAddOpen(false)}>
                  <Text style={styles.cancelText}>Cancel</Text>
                </Pressable>
                <Pressable style={[styles.inviteBtn, { flex: 1 }]} onPress={addPerson}>
                  <Text style={styles.inviteBtnText}>Send invite</Text>
                </Pressable>
              </View>
            </View>
          ) : (
            <Pressable style={styles.newPersonBtn} onPress={() => setAddOpen(true)}>
              <Ionicons name="person-add-outline" size={16} color={colors.sprout} />
              <Text style={styles.newPersonText}>Add someone</Text>
            </Pressable>
          )
        }
      />
    </KeyboardAvoidingView>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.stone, paddingTop: 60, paddingHorizontal: 22 },
  title: { fontFamily: Brand.fonts.displayItalic, fontSize: 30, color: colors.ink },
  subtitle: { fontFamily: Brand.fonts.body, fontSize: 13, color: colors.muted, marginTop: 4, marginBottom: 18 },
  codeCard: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16 },
  codePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.paper,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
  },
  codeLabel: { fontFamily: Brand.fonts.body, fontSize: 12, color: colors.muted },
  codeValue: { flex: 1, fontFamily: Brand.fonts.bodyBold, fontSize: 16, letterSpacing: 1.5, color: colors.ink },
  sendBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.sprout,
    borderRadius: 12,
    paddingVertical: 11,
    paddingHorizontal: 16,
  },
  sendText: { fontFamily: Brand.fonts.bodyBold, fontSize: 14, color: colors.onAccent },
  personCard: { backgroundColor: colors.paper, borderRadius: 18, padding: 16, marginBottom: 12 },
  personRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  personName: { fontFamily: Brand.fonts.display, fontSize: 17, color: colors.ink },
  personSub: { fontFamily: Brand.fonts.body, fontSize: 12, color: colors.muted, marginTop: 1 },
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 12 },
  noBoardsText: { fontFamily: Brand.fonts.body, fontSize: 12, color: colors.muted },
  boardChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    backgroundColor: colors.sproutTint,
    borderRadius: 20,
    paddingHorizontal: 11,
    paddingVertical: 5,
  },
  boardChipTheirs: { backgroundColor: 'transparent', borderWidth: 1, borderColor: colors.line },
  boardChipText: { fontFamily: Brand.fonts.body, fontSize: 12.5, color: colors.sproutDark },
  boardChipTextTheirs: { color: colors.muted },
  pickerBox: { marginTop: 12, borderTopWidth: 1, borderTopColor: colors.line, paddingTop: 10 },
  pickerLabel: { fontFamily: Brand.fonts.body, fontSize: 12, color: colors.muted, marginBottom: 6 },
  pickerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 9 },
  pickerRowText: { fontFamily: Brand.fonts.body, fontSize: 14, color: colors.ink },
  empty: { alignItems: 'center', gap: 10, paddingVertical: 30, paddingHorizontal: 20 },
  emptyText: { fontFamily: Brand.fonts.body, fontSize: 13.5, color: colors.muted, textAlign: 'center' },
  addBox: { backgroundColor: colors.paper, borderRadius: 18, padding: 16, marginTop: 4 },
  input: {
    color: colors.ink,
    backgroundColor: colors.stone,
    borderRadius: 10,
    padding: 12,
    fontFamily: Brand.fonts.body,
    fontSize: 14,
    marginBottom: 12,
  },
  addActions: { flexDirection: 'row', gap: 10, marginTop: 12 },
  cancelBtn: { borderRadius: 10, paddingVertical: 12, paddingHorizontal: 16, borderWidth: 1, borderColor: colors.line },
  cancelText: { fontFamily: Brand.fonts.bodyBold, color: colors.muted, fontSize: 14 },
  inviteBtn: { backgroundColor: colors.sprout, borderRadius: 10, padding: 12, alignItems: 'center' },
  inviteBtnText: { fontFamily: Brand.fonts.bodyBold, color: colors.onAccent, fontSize: 14 },
  newPersonBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  newPersonText: { fontFamily: Brand.fonts.bodyBold, fontSize: 14, color: colors.sprout },
}));
