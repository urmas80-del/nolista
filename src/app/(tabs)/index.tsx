import { useCallback, useEffect, useState } from 'react';
import { View, Text, FlatList, Pressable, ActivityIndicator, AppState, Platform, Share } from 'react-native';
import * as Clipboard from 'expo-clipboard';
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
import AsyncStorage from '@react-native-async-storage/async-storage';
import BellPanel from '@/components/bell-panel';
import { inviteMessage } from '@/utils/invite-message';
import { ANDROID_TEST_URL, WEB_URL } from '@/constants/links';
import { groupActivity, unreadActivity, type ActivityGroup, type ActivityItem } from '@/utils/activity';

// When the bell was last opened on this device (see utils/activity).
const BELL_SEEN_KEY = 'nolista.bellSeen';
const INVITE_CARD_KEY = 'nolista.inviteCardDismissed';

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
  const [activity, setActivity] = useState<ActivityGroup[]>([]);
  const [bellOpen, setBellOpen] = useState(false);
  const [myCode, setMyCode] = useState<string | null>(null);
  // Starts hidden so it doesn't flash before the stored flag is read.
  const [inviteCardDismissed, setInviteCardDismissed] = useState(true);

  useEffect(() => {
    AsyncStorage.getItem(INVITE_CARD_KEY)
      .then((v) => setInviteCardDismissed(v === '1'))
      .catch(() => setInviteCardDismissed(false));
  }, []);

  // Runs on first show and every time you come back to Home (e.g. from a
  // board), so counts and names stay current.
  useFocusEffect(
    useCallback(() => {
      loadBoards();
      loadInvites();
      loadProfile();
      loadActivity(); // coming back from a board clears its entries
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
    loadActivity();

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
          () => loadInvites()
        )
        // New items on any board you can see (RLS filters); count others' only.
        .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'tasks' }, (payload) => {
          const by = (payload.new as { created_by?: string | null }).created_by;
          if (by && by !== data.user!.id) loadActivity();
        })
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
        loadActivity();
      }
    });

    return () => {
      cancelled = true;
      appState.remove();
      if (channel) supabase.removeChannel(channel);
    };
  }, []);

  // Unread bell entries: items others added to shared boards after you last
  // opened the bell or that board.
  async function loadActivity() {
    const { data: userData } = await supabase.auth.getUser();
    const me = userData.user?.id;
    if (!me) return;

    let bellSeen = await AsyncStorage.getItem(BELL_SEEN_KEY);
    if (!bellSeen) {
      // First time on this device: start from now, not with old history.
      bellSeen = new Date().toISOString();
      await AsyncStorage.setItem(BELL_SEEN_KEY, bellSeen);
    }

    const { data: sheets } = await supabase.from('board_summaries').select('id, name, member_names');
    const shared = (sheets ?? []).filter((b) => (b.member_names?.length ?? 0) > 0);
    if (shared.length === 0) {
      setActivity([]);
      return;
    }

    const seenPairs = await AsyncStorage.multiGet(shared.map((b) => `nolista.lastSeen.${b.id}`));
    const boardSeen = Object.fromEntries(shared.map((b, i) => [b.id, seenPairs[i]?.[1] ?? null]));

    const { data: rows, error } = await supabase
      .from('tasks')
      .select('id, title, sheet_id, created_by, created_at')
      .in('sheet_id', shared.map((b) => b.id))
      .neq('created_by', me)
      .eq('is_done', false)
      .gt('created_at', bellSeen)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      console.log('loadActivity error:', error.message);
      return;
    }

    const unread = unreadActivity((rows ?? []) as ActivityItem[], { myId: me, bellSeen, boardSeen });
    const authorIds = [...new Set(unread.map((r) => r.created_by).filter((id): id is string => !!id))];
    const { data: people } = authorIds.length
      ? await supabase.from('profiles').select('id, display_name, email').in('id', authorIds)
      : { data: [] as { id: string; display_name: string | null; email: string | null }[] };
    const names = Object.fromEntries((people ?? []).map((p) => [p.id, personName(p)]));
    const boardNames = Object.fromEntries(shared.map((b) => [b.id, b.name]));
    setActivity(groupActivity(unread, names, boardNames));
  }

  function openBell() {
    setBellOpen(true);
    // Opening the bell reads everything; the list empties when it closes.
    AsyncStorage.setItem(BELL_SEEN_KEY, new Date().toISOString()).catch(() => {});
  }

  function closeBell() {
    setBellOpen(false);
    setActivity([]);
  }

  function dismissInviteCard() {
    setInviteCardDismissed(true);
    AsyncStorage.setItem(INVITE_CARD_KEY, '1').catch(() => {});
  }

  async function copyCode() {
    if (!myCode) return;
    await Clipboard.setStringAsync(myCode);
    showAlert('Copied', `Your code ${myCode} is on the clipboard.`);
  }

  async function sendInviteMessage() {
    if (!myCode) return;
    const message = inviteMessage(myCode, { web: WEB_URL, android: ANDROID_TEST_URL });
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

  async function loadProfile() {
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) return;
    setMyId(userData.user.id);
    const { data } = await supabase
      .from('profiles')
      .select('is_premium, display_name, handle')
      .eq('id', userData.user.id)
      .single();
    setIsPremium(data?.is_premium ?? false);
    setMyCode(data?.handle ?? null);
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

  const unreadCount = pendingInvites.length + activity.reduce((n, g) => n + g.titles.length, 0);

  const showInviteCard =

    !inviteCardDismissed && !!myCode && !loading && !boards.some((b) => b.memberNames.length > 0);

  return (
    <View style={styles.container}>
      <BellPanel
        visible={bellOpen}
        invites={pendingInvites.map((i) => ({
          id: i.id,
          from: i.profiles ? personName(i.profiles) : 'Someone',
          boardName: i.task_sheets?.name ?? 'a board',
        }))}
        activity={activity}
        onAccept={(id) => {
          const invite = pendingInvites.find((i) => i.id === id);
          if (invite) acceptInvite(invite);
        }}
        onDecline={(id) => {
          const invite = pendingInvites.find((i) => i.id === id);
          if (invite) respondToInvite(invite, false);
        }}
        onOpenBoard={(id) => {
          closeBell();
          router.push({ pathname: '/board/[id]', params: { id } });
        }}
        onClose={closeBell}
      />
      <View style={styles.titleRow}>
  <Text style={styles.title}>Nolista</Text>
  <Pressable onPress={() => router.push('/people')} hitSlop={10} style={{ marginLeft: 15 }}>
    <Ionicons name="people-circle-outline" size={40} color={colors.sprout} />
  </Pressable>
  <View style={{ flex: 1 }} />
  <Pressable onPress={openBell} hitSlop={10} accessibilityLabel={`${unreadCount} notifications`}>
    <Ionicons
      name={unreadCount > 0 ? 'notifications' : 'notifications-outline'}
      size={26}
      color={unreadCount > 0 ? colors.marigoldDark : colors.muted}
    />
    {unreadCount > 0 && (
      <View style={styles.badge}>
        <Text style={styles.badgeText}>{unreadCount > 99 ? '99+' : unreadCount}</Text>
      </View>
    )}
  </Pressable>
</View>
<Text style={styles.subtitle}>family, made simple</Text>

      {pendingInvites.map((invite) => (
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
        ListHeaderComponent={
          showInviteCard ? (
            <View style={styles.togetherCard}>
              <View style={styles.togetherTop}>
                <Ionicons name="people-outline" size={22} color={colors.sproutDark} />
                <Text style={styles.togetherTitle}>Nolista is better together</Text>
                <Pressable onPress={dismissInviteCard} hitSlop={10} accessibilityLabel="Hide">
                  <Ionicons name="close" size={20} color={colors.muted} />
                </Pressable>
              </View>
              <Text style={styles.togetherText}>
                Share a board and you both see the same list, live. Send your code to family, or ask
                for theirs and share from any board.
              </Text>
              <View style={styles.togetherActions}>
                <Pressable style={styles.codePill} onPress={copyCode} accessibilityLabel="Copy your code">
                  <Text style={styles.codeLabel}>Your code</Text>
                  <Text style={styles.codeValue}>{myCode}</Text>
                  <Ionicons name="copy-outline" size={15} color={colors.sproutDark} />
                </Pressable>
                <Pressable style={styles.sendBtn} onPress={sendInviteMessage}>
                  <Ionicons name="paper-plane-outline" size={15} color={colors.onAccent} />
                  <Text style={styles.sendText}>Send</Text>
                </Pressable>
              </View>
              <Text style={styles.togetherNote}>New to Nolista? The family admin adds their email first.</Text>
            </View>
          ) : undefined
        }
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
  togetherCard: { backgroundColor: colors.sproutTint, borderRadius: 18, padding: 16 },
  togetherTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  togetherTitle: { flex: 1, fontFamily: Brand.fonts.display, fontSize: 17, color: colors.sproutDark },
  togetherText: { fontFamily: Brand.fonts.body, fontSize: 13.5, color: colors.ink, marginTop: 8, lineHeight: 19 },
  togetherActions: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 12 },
  codePill: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: colors.card,
    borderRadius: 12,
    paddingVertical: 9,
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
    paddingVertical: 10,
    paddingHorizontal: 16,
  },
  sendText: { fontFamily: Brand.fonts.bodyBold, fontSize: 14, color: colors.onAccent },
  togetherNote: { fontFamily: Brand.fonts.body, fontSize: 11.5, color: colors.muted, marginTop: 10 },
  newBoardBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 14 },
  newBoardText: { fontFamily: Brand.fonts.bodyBold, fontSize: 14, color: colors.sprout },
}));