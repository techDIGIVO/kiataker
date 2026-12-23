/** Floating glass pill tab bar — the active tab is a gradient bubble (icon only) — with Kiana's button above it. */
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BlurView } from "expo-blur";
import { LinearGradient } from "expo-linear-gradient";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter, type Href } from "expo-router";
import { useTheme } from "@/theme/theme-context";
import { font, gradient, radius } from "@/theme/tokens";
import { Icon, type IconName } from "./icon";
import { KianaFab } from "./kiana-fab";

const GRAD = gradient as unknown as [string, string, string];
const BAR_HEIGHT = 64;
const TABS: Record<string, { icon: IconName; label: string; path: string }> = {
  index: { icon: "dashboard", label: "Home", path: "/" },
  portfolio: { icon: "building", label: "Portfolio", path: "/portfolio" },
  money: { icon: "wallet", label: "Money", path: "/money" },
  documents: { icon: "file", label: "Docs", path: "/documents" },
  account: { icon: "user", label: "Me", path: "/account" },
};

interface TabBarProps {
  state: { index: number; routes: { key: string; name: string }[] };
  navigation: {
    emit: (e: { type: "tabPress"; target: string; canPreventDefault: true }) => { defaultPrevented: boolean };
    navigate: (name: string) => void;
  };
}

export function FloatingTabBar({ state, navigation }: TabBarProps) {
  const { scheme, colors: c } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  return (
    <View style={[styles.wrap, { bottom: Math.max(insets.bottom, 12) }]} pointerEvents="box-none">
      <KianaFab bottom={BAR_HEIGHT + 12} />
      <BlurView intensity={30} tint={scheme === "dark" ? "dark" : "light"} style={[styles.bar, { backgroundColor: c.nav, borderColor: c.navline }]}>
        {state.routes.map((route, i) => {
          const t = TABS[route.name];
          if (!t) return null;
          const focused = state.index === i;
          const onPress = () => {
            // Native gets the tabPress event + navigation prop; on web those are not
            // wired to this custom bar, so fall back to the router by path.
            const e = navigation?.emit?.({ type: "tabPress", target: route.key, canPreventDefault: true });
            if (focused || e?.defaultPrevented) return;
            if (navigation?.navigate) navigation.navigate(route.name);
            else router.navigate(t.path as Href);
          };
          if (focused) {
            return (
              <Pressable key={route.key} onPress={onPress}>
                <LinearGradient colors={GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.on}>
                  <Icon name={t.icon} color="#fff" size={21} />
                </LinearGradient>
              </Pressable>
            );
          }
          return (
            <Pressable key={route.key} onPress={onPress} style={styles.item}>
              <Icon name={t.icon} color={c.ink3} size={21} />
              <Text style={[styles.lbl, { color: c.ink3 }]}>{t.label}</Text>
            </Pressable>
          );
        })}
      </BlurView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", left: 16, right: 16 },
  bar: { height: BAR_HEIGHT, borderRadius: radius.lg, borderWidth: 1, overflow: "hidden", flexDirection: "row", alignItems: "center", justifyContent: "space-around", paddingHorizontal: 8 },
  item: { alignItems: "center", gap: 3, paddingVertical: 6, paddingHorizontal: 7 },
  on: { paddingVertical: 11, paddingHorizontal: 16, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  lbl: { fontFamily: font.bodySemi, fontSize: 9 },
});
