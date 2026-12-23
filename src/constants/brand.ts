// Skins: the same set of colour roles in four tones. Screens get the active
// palette from useColors() / makeStyles() (src/theme), never from here
// directly, so switching skin restyles everything at once.
//
// Roles keep their names across skins: "sproutDark" means "text on a
// sproutTint chip", which is a light green in the dark skin.

export type Palette = {
  stone: string; // Home background
  paper: string; // list and settings background
  card: string; // cards, inputs, sheets on top of paper/stone
  ink: string; // main text
  muted: string; // secondary text, idle icons
  line: string; // dividers
  lineSoft: string; // light dividers, subtle fills
  border: string; // input and checkbox outlines
  faint: string; // quiet icons, done items
  sprout: string; // main accent (buttons, links, checks)
  sproutTint: string;
  sproutDark: string;
  marigold: string;
  marigoldTint: string;
  marigoldDark: string;
  dusk: string;
  duskTint: string;
  duskDark: string;
  danger: string;
  shadow: string;
  glow: string; // new items from others, fades out
  onAccent: string; // text/icons on sprout, marigoldDark and danger fills
};

export type SkinId = 'bright' | 'default' | 'darker' | 'dark';

export const DEFAULT_SKIN: SkinId = 'default';

export const SKINS: Record<SkinId, { label: string; dark: boolean; colors: Palette }> = {
  bright: {
    label: 'Bright',
    dark: false,
    colors: {
      stone: '#FBF6EE',
      paper: '#FFFDF9',
      card: '#FFFFFF',
      ink: '#2A2520',
      muted: '#8A7F70',
      line: '#F0E8DC',
      lineSoft: '#F7F1E8',
      border: '#E2D6C4',
      faint: '#C8BCA9',
      sprout: '#3F8A5C',
      sproutTint: '#E3F2E4',
      sproutDark: '#24573A',
      marigold: '#E8A93A',
      marigoldTint: '#FDF0D5',
      marigoldDark: '#8F6211',
      dusk: '#3A4E78',
      duskTint: '#E4EAF5',
      duskDark: '#1F2E4D',
      danger: '#B5432A',
      shadow: '#6B5034',
      glow: '#FBE3A8',
      onAccent: '#FFFFFF',
    },
  },
  default: {
    label: 'Default',
    dark: false,
    colors: {
      stone: '#EFE2CC',
      paper: '#F8EFE0',
      card: '#FDF6EA',
      ink: '#2F2924',
      muted: '#8C7C66',
      line: '#E6D6BD',
      lineSoft: '#F1E6D3',
      border: '#D7C4A6',
      faint: '#BEAB8E',
      sprout: '#4C7A5E',
      sproutTint: '#E5EEDC',
      sproutDark: '#2F4E3D',
      marigold: '#D9A441',
      marigoldTint: '#F8E9CC',
      marigoldDark: '#8A6420',
      dusk: '#35415C',
      duskTint: '#E5E8EF',
      duskDark: '#202A40',
      danger: '#A8462F',
      shadow: '#5C4630',
      glow: '#F4DCA6',
      onAccent: '#FFFFFF',
    },
  },
  darker: {
    label: 'Darker',
    dark: true,
    // Plum and gold, in the Alma tones: plum backgrounds (#241531 / #442c5c),
    // gold accents (#c99a6a / #dcb98f), cream text (#faf7f3).
    colors: {
      stone: '#241531',
      paper: '#2B1A3B',
      card: '#3A2650',
      ink: '#FAF7F3',
      muted: '#BBA9C9',
      line: '#46305F',
      lineSoft: '#35224A',
      border: '#5A4275',
      faint: '#7E6A96',
      sprout: '#C99A6A',
      sproutTint: '#4A3448',
      sproutDark: '#DCB98F',
      marigold: '#D4A38F',
      marigoldTint: '#4B2E46',
      marigoldDark: '#E6C1B0',
      dusk: '#B9A2D8',
      duskTint: '#442C5C',
      duskDark: '#DCCBF2',
      danger: '#E07A6A',
      shadow: '#000000',
      glow: '#6A4A35',
      onAccent: '#241531',
    },
  },
  dark: {
    label: 'Dark',
    dark: true,
    colors: {
      stone: '#1E1A16',
      paper: '#26211C',
      card: '#312A24',
      ink: '#F1E8DC',
      muted: '#A89A88',
      line: '#3A322A',
      lineSoft: '#2F2822',
      border: '#4A4036',
      faint: '#6E6254',
      sprout: '#5C9271',
      sproutTint: '#2C3B30',
      sproutDark: '#A9D3B5',
      marigold: '#E0B35A',
      marigoldTint: '#3D3222',
      marigoldDark: '#B8862F',
      dusk: '#9AAAD0',
      duskTint: '#2A3042',
      duskDark: '#C3CEEA',
      danger: '#D0664A',
      shadow: '#000000',
      glow: '#5A4622',
      onAccent: '#FFFFFF',
    },
  },
};

export const Brand = {
  fonts: {
    display: 'Fraunces_500Medium',
    displayItalic: 'Fraunces_500Medium_Italic',
    body: 'Karla_400Regular',
    bodyBold: 'Karla_700Bold',
  },
};
