/**
 * Screen scaffolding — a themed background with soft radial glows (so the glass
 * cards have colour to refract over), a consistent header, and the loading /
 * empty / error states every data screen shows.
 */
import type { ReactNode } from "react";
import { ActivityIndicator, StyleSheet, View } from "react-native";
import { SafeAreaView, type Edge } from "react-native-safe-area-context";
import Svg, { Defs, RadialGradient, Rect, Stop } from "react-native-svg";
import { useTheme } from "../theme/theme-context";
import { font } from "../theme/tokens";
import { Icon, type IconName } from "./icon";
import { Body, Button, Heading, Muted, Title } from "./primitives";

/** Full-screen themed background with two soft radial glows behind the content. */
export function Screen({ children, edges = ["top"] }: { children: ReactNode; edges?: Edge[] }) {
  const { colors: c, scheme } = useTheme();
  const o1 = scheme === "dark" ? 0.5 : 0.32;
  const o2 = scheme === "dark" ? 0.42 : 0.26;
  return (
    <View style={{ flex: 1, backgroundColor: c.screen }}>
      <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
        <Defs>
          <RadialGradient id="g1" cx="86%" cy="-4%" rx="62%" ry="46%">
            <Stop offset="0" stopColor={c.mint} stopOpacity={o1} />
            <Stop offset="1" stopColor={c.mint} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="g2" cx="-8%" cy="72%" rx="55%" ry="44%">
            <Stop offset="0" stopColor={c.primary} stopOpacity={o2} />
            <Stop offset="1" stopColor={c.primary} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect width="100%" height="100%" fill="url(#g1)" />
        <Rect width="100%" height="100%" fill="url(#g2)" />
      </Svg>
      <SafeAreaView edges={edges} style={{ flex: 1 }}>
        {children}
      </SafeAreaView>
    </View>
  );
}

export function Avatar({ name, size = 44 }: { name: string; size?: number }) {
  const { colors: c } = useTheme();
  const initials = name
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase() ?? "")
    .join("");
  return (
    <View style={{ width: size, height: size, borderRadius: size * 0.34, backgroundColor: c.primary, alignItems: "center", justifyContent: "center" }}>
      <Body style={{ fontFamily: font.headingBold, fontSize: size * 0.32, color: "#fff" }}>{initials || "K"}</Body>
    </View>
  );
}

export function ScreenHeader({ title, subtitle, name }: { title: string; subtitle?: string; name?: string }) {
  return (
    <View style={styles.header}>
      <View style={{ flex: 1, minWidth: 0 }}>
        {subtitle ? <Muted style={{ fontSize: 11 }}>{subtitle}</Muted> : null}
        <Title numberOfLines={1}>{title}</Title>
      </View>
      {name ? <Avatar name={name} /> : null}
    </View>
  );
}

export function Centered({ children }: { children: ReactNode }) {
  return <View style={styles.centered}>{children}</View>;
}

export function Loading() {
  const { colors: c } = useTheme();
  return (
    <Centered>
      <ActivityIndicator color={c.mint} />
    </Centered>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  const { colors: c } = useTheme();
  return (
    <Centered>
      <View style={[styles.stateIcon, { backgroundColor: c.dangerBg }]}>
        <Icon name="cloud-off" color={c.danger} size={26} />
      </View>
      <Heading style={{ marginTop: 14, textAlign: "center" }}>Couldn&apos;t load this</Heading>
      <Muted style={{ marginTop: 6, textAlign: "center" }}>{message}</Muted>
      {onRetry ? <Button label="Try again" variant="outline" size="sm" onPress={onRetry} style={{ marginTop: 16 }} /> : null}
    </Centered>
  );
}

export function EmptyState({ icon, title, message }: { icon: IconName; title: string; message: string }) {
  const { colors: c } = useTheme();
  return (
    <Centered>
      <View style={[styles.stateIcon, { backgroundColor: c.tint }]}>
        <Icon name={icon} color={c.tintInk} size={26} />
      </View>
      <Heading style={{ marginTop: 14, textAlign: "center" }}>{title}</Heading>
      <Muted style={{ marginTop: 6, textAlign: "center" }}>{message}</Muted>
    </Centered>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingTop: 6, paddingBottom: 6 },
  centered: { flex: 1, alignItems: "center", justifyContent: "center", padding: 32, minHeight: 300 },
  stateIcon: { width: 58, height: 58, borderRadius: 19, alignItems: "center", justifyContent: "center" },
});
