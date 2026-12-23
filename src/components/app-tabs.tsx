import { NativeTabs } from 'expo-router/unstable-native-tabs';
import { useColors } from '@/theme';

export default function AppTabs() {
  const colors = useColors();
  return (
    <NativeTabs
      backgroundColor={colors.paper}
      indicatorColor={colors.sproutTint}
      iconColor={{ default: colors.muted, selected: colors.sprout }}
      labelStyle={{
        default: { color: colors.muted },
        selected: { color: colors.sproutDark },
      }}>
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Label>Home</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="house.fill" md="home" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="settings">
        <NativeTabs.Trigger.Label>Settings</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="gearshape.fill" md="settings" />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
