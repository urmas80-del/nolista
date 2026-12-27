import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { Brand } from '@/constants/brand';
import { makeStyles, useColors } from '@/theme';
import MemberFaces from '@/components/member-faces';
import { titlesLabel, type ActivityGroup } from '@/utils/activity';

export type BellInvite = { id: string; from: string; boardName: string };

/**
 * The bell's list: pending invites, then items others added to shared boards
 * since you last looked. Opening it marks the activity as read (Home clears
 * it when the panel closes); invites stay until accepted or declined.
 */
export default function BellPanel({
  visible,
  invites,
  activity,
  onAccept,
  onDecline,
  onOpenBoard,
  onClose,
}: {
  visible: boolean;
  invites: BellInvite[];
  activity: ActivityGroup[];
  onAccept: (inviteId: string) => void;
  onDecline: (inviteId: string) => void;
  onOpenBoard: (boardId: string) => void;
  onClose: () => void;
}) {
  const colors = useColors();
  const styles = useStyles();
  const empty = invites.length === 0 && activity.length === 0;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        <Pressable style={styles.panel} onPress={() => {}}>
          <View style={styles.headerRow}>
            <Text style={styles.title}>Notifications</Text>
            <Pressable onPress={onClose} hitSlop={10} accessibilityLabel="Close">
              <Ionicons name="close" size={20} color={colors.muted} />
            </Pressable>
          </View>

          {empty ? (
            <Text style={styles.empty}>
              You&apos;re all caught up. New items from people you share boards with, and invites, show up here.
            </Text>
          ) : (
            <ScrollView style={{ maxHeight: 420 }}>
              {invites.map((invite) => (
                <View key={invite.id} style={styles.row}>
                  <Ionicons name="mail-outline" size={18} color={colors.marigoldDark} style={styles.rowIcon} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowText}>
                      <Text style={styles.bold}>{invite.from}</Text> invited you to{' '}
                      <Text style={styles.bold}>{invite.boardName}</Text>
                    </Text>
                    <View style={styles.inviteActions}>
                      <Pressable style={styles.accept} onPress={() => onAccept(invite.id)}>
                        <Text style={styles.acceptText}>Accept</Text>
                      </Pressable>
                      <Pressable style={styles.decline} onPress={() => onDecline(invite.id)}>
                        <Text style={styles.declineText}>Decline</Text>
                      </Pressable>
                    </View>
                  </View>
                </View>
              ))}
              {activity.map((group) => (
                <Pressable key={group.key} style={styles.row} onPress={() => onOpenBoard(group.boardId)}>
                  <View style={styles.rowIcon}>
                    <MemberFaces names={[group.author]} ring={colors.card} size={22} max={1} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowText}>
                      <Text style={styles.bold}>{group.author}</Text> added{' '}
                      {group.titles.length === 1 ? 'an item' : `${group.titles.length} items`} to{' '}
                      <Text style={styles.bold}>{group.boardName}</Text>
                    </Text>
                    <Text style={styles.detail} numberOfLines={1}>
                      {titlesLabel(group.titles)}
                    </Text>
                  </View>
                  <Ionicons name="chevron-forward" size={16} color={colors.muted} />
                </Pressable>
              ))}
            </ScrollView>
          )}
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  backdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.35)', paddingTop: 100, paddingHorizontal: 16 },
  panel: {
    backgroundColor: colors.card,
    borderRadius: 18,
    padding: 16,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
  },
  headerRow: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 },
  title: { fontFamily: Brand.fonts.display, fontSize: 19, color: colors.ink },
  empty: { fontFamily: Brand.fonts.body, fontSize: 14, lineHeight: 20, color: colors.muted, paddingVertical: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingVertical: 12,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  rowIcon: { width: 24, alignItems: 'center' },
  rowText: { fontFamily: Brand.fonts.body, fontSize: 14.5, color: colors.ink },
  bold: { fontFamily: Brand.fonts.bodyBold },
  detail: { fontFamily: Brand.fonts.body, fontSize: 12.5, color: colors.muted, marginTop: 2 },
  inviteActions: { flexDirection: 'row', gap: 8, marginTop: 8 },
  accept: { backgroundColor: colors.marigoldDark, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 14 },
  acceptText: { fontFamily: Brand.fonts.bodyBold, color: colors.onAccent, fontSize: 13 },
  decline: { borderWidth: 1.4, borderColor: colors.marigoldDark, borderRadius: 10, paddingVertical: 6, paddingHorizontal: 14 },
  declineText: { fontFamily: Brand.fonts.bodyBold, color: colors.marigoldDark, fontSize: 13 },
}));
