import { Tabs, TabList, TabTrigger, TabSlot, TabTriggerSlotProps, TabListProps } from 'expo-router/ui';
import { Pressable, View, Text } from 'react-native';
import { Brand } from '@/constants/brand';
import { makeStyles } from '@/theme';

export default function AppTabs() {
  return (
    <Tabs>
      <TabSlot style={{ height: '100%' }} />
      <TabList asChild>
        <CustomTabList>
          <TabTrigger name="index" href="/" asChild>
            <TabButton>Home</TabButton>
          </TabTrigger>
          <TabTrigger name="family" href="/family" asChild>
            <TabButton>Family</TabButton>
          </TabTrigger>
          <TabTrigger name="settings" href="/settings" asChild>
            <TabButton>Settings</TabButton>
          </TabTrigger>
        </CustomTabList>
      </TabList>
    </Tabs>
  );
}

// `ref` is dropped: expo-router types it for a View, which RN 0.88's strict
// types won't accept on a Pressable, and the tab button doesn't need it.
export function TabButton({ children, isFocused, ref: _ref, ...props }: TabTriggerSlotProps) {
  const styles = useStyles();
  return (
    <Pressable {...props} style={({ pressed }) => pressed && styles.pressed}>
      <View style={[styles.tabButton, isFocused && styles.tabButtonActive]}>
        <Text style={[styles.tabText, isFocused && styles.tabTextActive]}>{children}</Text>
      </View>
    </Pressable>
  );
}

export function CustomTabList(props: TabListProps) {
  const styles = useStyles();
  return (
    <View {...props} style={styles.tabListContainer}>
      <View style={styles.inner}>
        <Text style={styles.brandText}>Nolista</Text>
        {props.children}
      </View>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  tabListContainer: {
    position: 'absolute',
    width: '100%',
    padding: 16,
    flexDirection: 'row',
    justifyContent: 'center',
  },
  inner: {
    flexDirection: 'row',
    alignItems: 'center',
    flexGrow: 1,
    gap: 8,
    maxWidth: 800,
    paddingVertical: 8,
    paddingHorizontal: 24,
    borderRadius: 24,
    backgroundColor: colors.paper,
  },
  brandText: {
    marginRight: 'auto',
    fontFamily: Brand.fonts.displayItalic,
    fontSize: 18,
    color: colors.ink,
  },
  tabButton: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: 14 },
  tabButtonActive: { backgroundColor: colors.sproutTint },
  tabText: { fontFamily: Brand.fonts.body, fontSize: 14, color: colors.muted },
  tabTextActive: { fontFamily: Brand.fonts.bodyBold, color: colors.sproutDark },
  pressed: { opacity: 0.7 },
}));
