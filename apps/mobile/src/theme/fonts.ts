/**
 * Brand fonts — Outfit (headings) + Plus Jakarta Sans (body), the same faces as
 * the web/landing surfaces. Loaded once at startup; the root layout holds the
 * splash until they're ready so there's no flash of the system font.
 */
import { useFonts, Outfit_600SemiBold, Outfit_700Bold } from "@expo-google-fonts/outfit";
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
} from "@expo-google-fonts/plus-jakarta-sans";

export function useAppFonts(): boolean {
  const [loaded] = useFonts({
    Outfit_600SemiBold,
    Outfit_700Bold,
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
  });
  return loaded;
}
