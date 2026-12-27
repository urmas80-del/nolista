import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { Brand } from '@/constants/brand';
import { makeStyles, useColors } from '@/theme';
import TaskListScreen from '@/components/task-list-screen';
import { supabase } from '../../../lib/supabase';

type Board = {
  id: string;
  name: string;
  type: string;
  caching_enabled: boolean;
  owner_id: string;
  member_names: string[];
};

export default function BoardRoute() {
  const colors = useColors();
  const styles = useStyles();
  // share=1: opened from a board's "Share" chip, so start in the invite screen.
  const { id, share } = useLocalSearchParams<{ id: string; share?: string }>();
  const [board, setBoard] = useState<Board | null>(null);
  const [isPremium, setIsPremium] = useState(false);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing'>('loading');

  useEffect(() => {
    // If the id changes before this finishes, drop the stale result.
    let cancelled = false;

    async function load() {
      const [{ data: sheet }, { data: userData }] = await Promise.all([
        supabase
          .from('board_summaries')
          .select('id, name, type, caching_enabled, owner_id, member_names')
          .eq('id', id)
          .maybeSingle(),
        supabase.auth.getUser(),
      ]);
      if (cancelled) return;

      // RLS returns nothing for boards you can't access, same as a deleted one.
      if (!sheet) {
        setStatus('missing');
        return;
      }

      let premium = false;
      if (userData.user) {
        const { data: profile } = await supabase
          .from('profiles')
          .select('is_premium')
          .eq('id', userData.user.id)
          .maybeSingle();
        premium = profile?.is_premium ?? false;
      }
      if (cancelled) return;

      setIsPremium(premium);
      setBoard({ ...sheet, member_names: sheet.member_names ?? [] });
      setStatus('ready');
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [id]);

  function goBack() {
    if (router.canGoBack()) router.back();
    else router.replace('/'); // opened from a deep link: no history
  }

  if (status === 'loading') {
    return (
      <View style={styles.center}>
        <ActivityIndicator color={colors.sprout} />
      </View>
    );
  }

  if (status === 'missing' || !board) {
    return (
      <View style={styles.center}>
        <Text style={styles.missingTitle}>This board isn’t available</Text>
        <Text style={styles.missingText}>It may have been deleted, or you no longer have access.</Text>
        <Pressable onPress={goBack} hitSlop={10}>
          <Text style={styles.backText}>‹ Boards</Text>
        </Pressable>
      </View>
    );
  }

  return (
    <TaskListScreen
      board={board}
      isPremium={isPremium}
      openShare={share === '1'}
      onBack={goBack}
      onRenamed={(newName) => setBoard((prev) => (prev ? { ...prev, name: newName } : prev))}
      // Merging or leaving removes this board from your list.
      onGone={() => router.replace('/')}
    />
  );
}

const useStyles = makeStyles((colors) => ({
  center: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    padding: 24,
    backgroundColor: colors.paper,
  },
  missingTitle: { fontFamily: Brand.fonts.display, fontSize: 20, color: colors.ink },
  missingText: { fontFamily: Brand.fonts.body, fontSize: 14, color: colors.muted, textAlign: 'center' },
  backText: { fontFamily: Brand.fonts.bodyBold, color: colors.sprout, fontSize: 15, marginTop: 8 },
}));
