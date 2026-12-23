import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_SKIN, SKINS, type Palette, type SkinId } from '@/constants/brand';

// The chosen skin is kept on this phone (not synced to the account).
const SKIN_KEY = 'nolista.skin';

type SkinState = { skin: SkinId; colors: Palette; dark: boolean; setSkin: (skin: SkinId) => void };

const SkinContext = createContext<SkinState>({
  skin: DEFAULT_SKIN,
  colors: SKINS[DEFAULT_SKIN].colors,
  dark: SKINS[DEFAULT_SKIN].dark,
  setSkin: () => {},
});

function isSkinId(value: string | null): value is SkinId {
  return value !== null && value in SKINS;
}

/** Loads the saved skin before rendering, so the app never flashes the default. */
export function SkinProvider({ children }: { children: ReactNode }) {
  const [skin, setSkinState] = useState<SkinId | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(SKIN_KEY)
      .then((saved) => setSkinState(isSkinId(saved) ? saved : DEFAULT_SKIN))
      .catch(() => setSkinState(DEFAULT_SKIN));
  }, []);

  if (!skin) return null;

  const value: SkinState = {
    skin,
    colors: SKINS[skin].colors,
    dark: SKINS[skin].dark,
    setSkin: (next) => {
      setSkinState(next);
      AsyncStorage.setItem(SKIN_KEY, next).catch(() => {});
    },
  };
  return <SkinContext.Provider value={value}>{children}</SkinContext.Provider>;
}

export function useSkin(): SkinState {
  return useContext(SkinContext);
}

export function useColors(): Palette {
  return useContext(SkinContext).colors;
}

type Styles = Parameters<typeof StyleSheet.create>[0];

/**
 * Like StyleSheet.create, but the styles are built from the active skin.
 *   const useStyles = makeStyles((colors) => ({ title: { color: colors.ink } }));
 *   const styles = useStyles(); // inside a component
 * Each skin's styles are created once and reused.
 */
export function makeStyles<S extends Styles>(factory: (colors: Palette) => S): () => Readonly<S> {
  const cache = new Map<Palette, Readonly<S>>();
  return function useStyles() {
    const colors = useColors();
    let styles = cache.get(colors);
    if (!styles) {
      styles = StyleSheet.create(factory(colors));
      cache.set(colors, styles);
    }
    return styles;
  };
}
