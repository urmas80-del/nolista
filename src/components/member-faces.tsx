import { Text, View } from 'react-native';
import { Brand } from '@/constants/brand';
import { useColors } from '@/theme';
import { initials, personTone } from '@/utils/names';

/**
 * Overlapping initials for the people sharing a board, e.g. (J)(D)(I) +2.
 * Each person keeps the same colour everywhere. `ring` should match the
 * background behind the faces, so the overlap reads cleanly.
 */
export default function MemberFaces({
  names,
  ring,
  size = 24,
  max = 3,
}: {
  names: readonly string[];
  ring: string;
  size?: number;
  max?: number;
}) {
  const colors = useColors();
  const tones = [
    { bg: colors.sproutTint, fg: colors.sproutDark },
    { bg: colors.marigoldTint, fg: colors.marigoldDark },
    { bg: colors.duskTint, fg: colors.duskDark },
  ];
  const shown = names.slice(0, max);
  const extra = names.length - shown.length;
  const circle = {
    width: size,
    height: size,
    borderRadius: size / 2,
    borderWidth: 2,
    borderColor: ring,
    alignItems: 'center' as const,
    justifyContent: 'center' as const,
  };
  const font = { fontFamily: Brand.fonts.bodyBold, fontSize: size * 0.42 };

  return (
    <View
      style={{ flexDirection: 'row' }}
      accessibilityLabel={`Shared with ${names.join(', ')}`}
    >
      {shown.map((name, i) => {
        const tone = tones[personTone(name)];
        return (
          <View key={`${name}-${i}`} style={[circle, { backgroundColor: tone.bg, marginLeft: i === 0 ? 0 : -size * 0.3 }]}>
            <Text style={[font, { color: tone.fg }]}>{initials(name)}</Text>
          </View>
        );
      })}
      {extra > 0 && (
        <View style={[circle, { backgroundColor: colors.lineSoft, marginLeft: -size * 0.3 }]}>
          <Text style={[font, { color: colors.muted }]}>+{extra}</Text>
        </View>
      )}
    </View>
  );
}
