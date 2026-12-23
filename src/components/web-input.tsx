import { createElement } from 'react';
import { Brand } from '@/constants/brand';
import { useColors } from '@/theme';

/**
 * Web only: a native browser <input> (date or time picker). React Native has
 * no date/time field on web, and react-native-web renders plain DOM
 * elements, so this creates one directly. Value is 'YYYY-MM-DD' or 'HH:MM';
 * an emptied field gives ''.
 */
export default function WebInput({
  type,
  value,
  onChange,
  label,
}: {
  type: 'date' | 'time';
  value: string;
  onChange: (value: string) => void;
  label: string;
}) {
  const colors = useColors();
  return createElement('input', {
    type,
    value,
    'aria-label': label,
    onChange: (event: { target: { value: string } }) => onChange(event.target.value),
    style: {
      fontFamily: Brand.fonts.body,
      fontSize: 16,
      padding: '10px 12px',
      borderRadius: 10,
      border: `1px solid ${colors.border}`,
      backgroundColor: colors.card,
      color: colors.ink,
      colorScheme: 'light dark',
    },
  });
}
