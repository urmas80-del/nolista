import { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, Pressable, ActivityIndicator, AppState } from 'react-native';
import { router, useFocusEffect } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { Brand } from '@/constants/brand';
import { makeStyles, useColors } from '@/theme';
import { BOARD_ICONS, boardAccent, sortBoards } from '@/constants/boards';
import { friendlyError } from '@/utils/errors';
import { supabase } from '../../../lib/supabase';
import CreateBoardModal from '@/components/create-board-modal';
import NameModal from '@/components/name-modal';
import MemberFaces from '@/components/member-faces';
import { personName, sharedWithLabel } from '@/utils/names';
import { showAlert } from '@/utils/dialog';

// "Not now" on the name prompt lasts until the app is closed.
let namePromptDismissed = false;

type Board = {
  id: string;
  name: string;
  type: string;
  caching_enabled: boolean;
  owner_id: string;
  doneCount: number;
  totalCount: number;
  memberNames: string[];
};

type PendingInvite = {
  id: string;
  sheet_id: string;
  task_sheets: { name: string; type: string } | null;
  profiles: { email: string; display_name: string | null } | null;
};

export default function Home() {
  const colors = useColors();
  const styles = useStyles();
  const [boards, setBoards] = useState<Board[]>([]);
  const [loading, setLoading] = useState(true);
  const [pendingInvites, setPendingInvites] = useState<PendingInvite[]>([]);
  const [isPremium, setIsPremium] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [myId, setMyId] = useState<string | null>(null);
  const [nameOpen, setNameOpen] = useState(false);
  const [invitesOpen, setInvitesOpen] = useState(true);

  // Runs on first show and every time you come back to Home (e.g. from a
  // board), so counts and names stay current.
  useFocusEffect(
    useCallback(() => {
      loadBoards();
      loadInvites();
      loadProfile();
    }, [])
  );

  // New invites show up live, and everything refreshes when the app comes
  // back to the front (e.g. after someone sent an invite while it was closed).
  useEffect(() => {
    // Load on first display too: on a cold start the tab's focus event can be
    // missed, which left Home waiting until you switched tabs and back.
    loadBoards();
    loadInvites();
    loadProfile();

    let channel: ReturnType<typeof supabase.channel> | null = null;
    let cancelled = false;

    supabase.auth.getUser().then(({ data }) => {
      const myEmail = data.user?.email?.toLowerCase();
      if (!myEmail || cancelled) return;
      channel = supabase
        .channel(`invites:${data.user!.id}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'board_invites', filter: `invited_email=eq.${myEmail}` },
          () => {
            setInvitesOpen(true);
            loadInvites();
          }
        )
        // Filters don't apply to DELETE events; removing an unknown id is a no-op.
        .on('postgres_changes', { event: 'DELETE', schema: 'public', table: 'board_invites' }, (payload) => {
          const id = (payload.old as { id?: string }).id;
          if (id) setPendingInvites((current) => current.filter((i) => i.id !== id));
        })
        .subscribe();
    });

    const appState = AppState.addEventListener('change', (state) => {
      if (state === 'active') {
        loadInvites();
        loadBoards();
      }
    });

    return () => {
      cancelled = true;
      appState.remove();
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  async function loadProfile() {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    setMyId(userData.user.id);
    const { data } = await supabase
      .from('profiles')
      .select('is_premium, display_name')
      .eq('id', userData.user.id)
      .single();
    setIsPremium(data?.is_premium ?? false);
    // New users, and existing ones who never set a name, get asked once per app start.
    if (data && !data.display_name && !namePromptDismissed) setNameOpen(true);
  }

  // The spinner only shows on first load (initial state); refreshes on focus
  // update the list in place.
  async function loadBoards() {
    // One request: boards you own or joined, with counts (board_summaries view).
    const { data, error } = await supabase
      .from('board_summaries')
      .select('id, name, type, caching_enabled, owner_id, total_count, done_count, member_names')
      .order('created_at', { ascending: true });

    if (error) {
      // Keep showing the last good list; only show the error state if empty.
      setLoadError(friendlyError(error));
    } else {
      setLoadError(null);
      setBoards(
        (data ?? []).map((b) => ({
          id: b.id,
          name: b.name,
          type: b.type,
          caching_enabled: b.caching_enabled,
          owner_id: b.owner_id,
          totalCount: b.total_count ?? 0,
          doneCount: b.done_count ?? 0,
          memberNames: b.member_names ?? [],
        }))
      );
    }
    setLoading(false);
  }

  async function loadInvites() {
    const { data: userData } = await supabase.auth.getUser();
    const myEmail = userData.user?.email?.toLowerCase();
    if (!myEmail) return;

    const { data, error } = await supabase
      .from('board_invites')
      .select('id, sheet_id, task_sheets(name, type), profiles(email, display_name)')
      .eq('invited_email', myEmail)
      .eq('status', 'pending');

    if (error) {
      console.log('loadInvites error:', error.message);
      return;
    }
    setPendingInvites((data as any) ?? []);
  }

  // Accepting a Market/Together invite when you already have one with items:
  // keep both, or fold yours into the shared one.
  function acceptInvite(invite: PendingInvite) {
    const type = invite.task_sheets?.type;
    const own = boards.find((b) => b.owner_id === myId && b.type === type);
    if (!own || own.totalCount === 0 || (type !== 'market' && type !== 'together')) {
      respondToInvite(invite, true);
      return;
    }
    const from = invite.profiles ? personName(invite.profiles) : 'their';
    showAlert(
      `Merge your ${own.name}?`,
      `You already have a ${own.name} with ${own.totalCount} item${own.totalCount === 1 ? '' : 's'}. ` +
        `Merge it into ${from}’s board so everyone shares one list, or keep both?`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Keep both', onPress: () => respondToInvite(invite, true, false) },
        { text: 'Merge', onPress: () => respondToInvite(invite, true, true) },
      ]
    );
  }

  async function respondToInvite(invite: PendingInvite, accept: boolean, merge = false) {
    if (!accept) {
      const { error } = await supabase
        .from('board_invites')
        .update({ status: 'declined' })
        .eq('id', invite.id);
      if (error) {
        showAlert('Could not decline invite', friendlyError(error));
        return;
      }
      setPendingInvites((current) => current.filter((i) => i.id !== invite.id));
      return;
    }

    const { error } = await supabase.rpc('accept_board_invite', {
      p_invite_id: invite.id,
      p_merge: merge,
    });

    if (error) {
      showAlert('Could not join board', friendlyError(error));
      loadInvites();
      return;
    }

    setPendingInvites((current) => current.filter((i) => i.id !== invite.id));
    loadBoards();
  }

  function handleNewBoardPress() {
    if (!isPremium) {
      showAlert('Premium feature', 'Custom boards are part of Nolista Premium.');
      return;
    }
    setCreateOpen(true);
  }

  if (loading) {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.sprout} />
      </View>
    );
  }

  if (loadError && boards.length === 0) {
    return (
      <View style={styles.center}>
        <Text style={styles.errorText}>Couldn’t load your boards.</Text>
        <Text style={styles.subtitle}>{loadError}</Text>
        <Pressable
          onPress={() => {
            setLoading(true);
            loadBoards();
          }}
          hitSlop={10}
        >
          <Text style={styles.newBoardText}>Try again</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.titleRow}>
  <Text style={styles.title}>Nolista</Text>
  <Pressable onPress={() => router.push('/people')} hitSlop={10} style={{ marginLeft: 15 }}>
    <Ionicons name="people-circle-outline" size={40} color={colors.sprout} />
  </Pressable>
  <View style={{ flex: 1 }} />
  <Pressable
    onPress={() =>
      pendingInvites.length === 0
        ? showAlert('No invites', 'When someone invites you to a board, it shows up here.')
        : setInvitesOpen((open) => !open)
    }
    hitSlop={10}
    accessibilityLabel={`${pendingInvites.length} pending invites`}
  >
    <Ionicons
      name={pendingInvites.length > 0 ? 'notifications' : 'notifications-outline'}
      size={26}
      color={pendingInvites.length > 0 ? colors.marigoldDark : colors.muted}
    />
    {pendingInvites.length > 0 && (
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{pendingInvites.length}</Text>
      </View>
    )}
  </Pressable>
</View>
<Text style={styles.subtitle}>family, made simple</Text>

      {invitesOpen && pendingInvites.map((invite) => (
        <View key={invite.id} style={styles.inviteBanner}>
          <Text style={styles.inviteText}>
            {invite.profiles ? personName(invite.profiles) : 'Someone'} invited you to {invite.task_sheets?.name ?? 'a board'}
          </Text>
          <View style={styles.inviteActions}>
            <Pressable style={styles.inviteAccept} onPress={() => acceptInvite(invite)}>
              <Text style={styles.inviteAcceptText}>Accept</Text>
            </Pressable>
            <Pressable style={styles.inviteDecline} onPress={() => respondToInvite(invite, false)}>
              <Text style={styles.inviteDeclineText}>Decline</Text>
            </Pressable>
          </View>
        </View>
      ))}

      <FlatList
        data={sortBoards(boards, myId)}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        renderItem={({ item }) => {
          const accent = boardAccent(item.type, colors);
          const icon = BOARD_ICONS[item.type] ?? BOARD_ICONS.custom;
          return (
            <Pressable
              style={styles.card}
              onPress={() => router.push({ pathname: '/board/[id]', params: { id: item.id } })}
            >
              <View style={[styles.iconCircle, { backgroundColor: accent.bg }]}>
                <Ionicons name={icon as any} size={20} color={accent.text} />
              </View>
              <View style={styles.cardText}>
                <Text style={styles.cardName}>{item.name}</Text>
                {item.memberNames.length > 0 ? (
                  <View style={styles.sharedRow}>
                    <MemberFaces names={item.memberNames} ring={colors.paper} size={22} />
                    <Text style={[styles.cardShared, { marginTop: 0, flex: 1 }]} numberOfLines={1}>
                      {sharedWithLabel(item.memberNames)}
                    </Text>
                  </View>
                ) : item.owner_id === myId && item.type !== 'focus' ? (
                  // Only you use it: invite rather than show nothing.
                  <Pressable
                    style={styles.shareChip}
                    hitSlop={6}
                    onPress={() =>
                      router.push({ pathname: '/board/[id]', params: { id: item.id, share: '1' } })
                    }
                    accessibilityLabel={`Share ${item.name}`}
                  >
                    <Ionicons name="person-add-outline" size={13} color={colors.sprout} />
                    <Text style={styles.shareChipText}>Share</Text>
                  </Pressable>
                ) : null}
              </View>
              <View style={[styles.chip, { backgroundColor: accent.bg }]}>
                <Text style={[styles.chipText, { color: accent.text }]}>
                  {item.doneCount}/{item.totalCount}
                </Text>
              </View>
            </Pressable>
          );
        }}
        ListFooterComponent={
          <Pressable style={styles.newBoardBtn} onPress={handleNewBoardPress}>
            <Ionicons name="add-circle-outline" size={18} color={colors.sprout} />
            <Text style={styles.newBoardText}>New board</Text>
          </Pressable>
        }
      />

      <CreateBoardModal visible={createOpen} onClose={() => setCreateOpen(false)} onCreated={loadBoards} />
      <NameModal
        visible={nameOpen}
        onClose={() => {
          namePromptDismissed = true;
          setNameOpen(false);
        }}
        onSaved={() => setNameOpen(false)}
      />
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  container: { flex: 1, backgroundColor: colors.stone, paddingTop: 60, paddingHorizontal: 22 },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 24, backgroundColor: colors.stone },
  errorText: { fontFamily: Brand.fonts.display, fontSize: 18, color: colors.ink },
  titleRow: { flexDirection: 'row', alignItems: 'center' },
  title: { fontFamily: Brand.fonts.displayItalic, fontSize: 30, color: colors.ink },
  subtitle: { fontFamily: Brand.fonts.body, fontSize: 13, color: colors.muted, marginTop: 4, marginBottom: 20 },
  list: { gap: 16, paddingBottom: 20 },
  card: {
    backgroundColor: colors.paper,
    borderRadius: 18,
    padding: 18,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  iconCircle: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginRight: 14 },
  cardText: { flex: 1 },
  cardName: { fontFamily: Brand.fonts.display, fontSize: 18, color: colors.ink },
  sharedRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 4 },
  shareChip: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 4,
    marginTop: 5,
    paddingHorizontal: 9,
    paddingVertical: 3,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.sprout,
  },
  shareChipText: { fontFamily: Brand.fonts.bodyBold, fontSize: 12, color: colors.sprout },
  cardShared: { fontFamily: Brand.fonts.body, fontSize: 12, color: colors.muted, marginTop: 2 },
  chip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 20 },
  chipText: { fontFamily: Brand.fonts.bodyBold, fontSize: 12 },
  badge: {
    position: 'absolute',
    top: -4,
    right: -6,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 4,
    backgroundColor: colors.danger,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badgeText: { fontFamily: Brand.fonts.bodyBold, fontSize: 11, color: colors.onAccent },
  inviteBanner: { backgroundColor: colors.marigoldTint, borderRadius: 14, padding: 14, marginBottom: 16 },
  inviteText: { fontFamily: Brand.fonts.body, fontSize: 13.5, color: colors.marigoldDark, marginBottom: 10 },
  inviteActions: { flexDirection: 'row', gap: 8 },
  inviteAccept: { backgroundColor: colors.marigoldDark, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 16 },
  inviteAcceptText: { fontFamily: Brand.fonts.bodyBold, color: colors.onAccent, fontSize: 13 },
  inviteDecline: { borderWidth: 1.4, borderColor: colors.marigoldDark, borderRadius: 10, paddingVertical: 8, paddingHorizontal: 16 },
  inviteDeclineText: { fontFamily: Brand.fonts.bodyBold, color: colors.marigoldDark, fontSize: 13 },
  newBoardBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  newBoardText: { fontFamily: Brand.fonts.bodyBold, fontSize: 14, color: colors.sprout },
}));