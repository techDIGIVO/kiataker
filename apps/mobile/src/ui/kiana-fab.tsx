/** Kiana from any tab: a floating button just above the tab bar. */
import { Pressable, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import { useRouter, type Href } from "expo-router";
import { gradient } from "@/theme/tokens";
import { Icon } from "./icon";

const GRAD = gradient as unknown as [string, string, string];

export function KianaFab({ bottom }: { bottom: number }) {
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push("/kiana" as Href)}
      accessibilityRole="button"
      accessibilityLabel="Chat with Kiana"
      hitSlop={6}
      style={({ pressed }) => [styles.wrap, { bottom, opacity: pressed ? 0.85 : 1 }]}
    >
      <LinearGradient colors={GRAD} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={styles.fab}>
        <Icon name="chat" color="#fff" size={24} />
      </LinearGradient>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  wrap: { position: "absolute", right: 0, borderRadius: 20, shadowColor: "#000", shadowOpacity: 0.22, shadowRadius: 10, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  fab: { width: 56, height: 56, borderRadius: 20, alignItems: "center", justifyContent: "center" },
});
