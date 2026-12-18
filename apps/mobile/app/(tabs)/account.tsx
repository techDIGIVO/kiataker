import { useEffect, useState } from "react";
import { Pressable, ScrollView, StyleSheet, Switch, View } from "react-native";
import Constants from "expo-constants";
import { useRouter, type Href } from "expo-router";
import { useAuth } from "@/lib/auth/auth-context";
import {
  authenticateBiometric,
  isBiometricLockEnabled,
  isBiometricSupported,
  setBiometricLockEnabled,
} from "@/lib/auth/biometric";
import { useTheme, type ThemeMode } from "@/theme/theme-context";
import { font } from "@/theme/tokens";
import { Screen, Avatar } from "@/ui/screen";
import { Body, Button, Card, GlassView, Muted, SectionLabel, Tag } from "@/ui/primitives";
import { ListCard, Row } from "@/ui/list";
import { Icon, type IconName } from "@/ui/icon";

export default function Account() {
  const { me, signOut } = useAuth();
  const { colors: c } = useTheme();
  const router = useRouter();

  return (
    <Screen>
      <View style={styles.header}>
        <Body style={{ fontFamily: font.headingBold, fontSize: 22, lineHeight: 28, color: c.ink, flex: 1 }}>Account</Body>
        <GlassView radius={15} style={styles.iconbtn}>
          <Icon name="settings" color={c.ink} size={19} />
        </GlassView>
      </View>

      <ScrollView contentContainerStyle={styles.scroll} showsVerticalScrollIndicator={false}>
        <Pressable onPress={() => router.push("/account-detail" as Href)}>
          <Card>
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
              <Avatar name={me?.displayName ?? "K"} size={54} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <Body style={{ fontFamily: font.heading, fontSize: 15 }} numberOfLines={1}>{me?.displayName ?? "Landlord"}</Body>
                <Muted style={{ marginTop: 1, fontSize: 11.5 }}>{labelForKind(me?.kind)}</Muted>
              </View>
              <Tag label="Tier 3" tone="ok" />
              <Icon name="chevron-right" color={c.ink3} size={19} />
            </View>
          </Card>
        </Pressable>

        <View style={{ marginTop: 16 }}>
          <SectionLabel>Appearance</SectionLabel>
          <View style={{ gap: 9 }}>
            <ThemeRow icon="sun" label="Light" value="light" />
            <ThemeRow icon="moon" label="Dark" value="dark" />
            <ThemeRow icon="smartphone" label="System" sub="Use your device setting" value="system" />
          </View>
        </View>

        <View style={{ marginTop: 16 }}>
          <SectionLabel>Security</SectionLabel>
          <AppLockRow />
          <View style={{ marginTop: 9 }}>
            <ListCard>
              <Row icon="lock" iconTone="info" title="Password" subtitle="Set or change your password" onPress={() => router.push("/change-password" as Href)} last />
            </ListCard>
          </View>
        </View>

        <View style={{ marginTop: 16 }}>
          <SectionLabel>Preferences</SectionLabel>
          <ListCard>
            <Row icon="shield" iconTone="ok" title="Devices" subtitle="Where you're signed in" onPress={() => router.push("/devices" as Href)} />
            <Row icon="bell" iconTone="info" title="Notifications" subtitle="Push set up on sign-in" onPress={() => {}} />
            <Row icon="server" iconTone="ok" title="Connected to" subtitle={hostOf()} last />
          </ListCard>
        </View>

        <View style={{ marginTop: 16 }}>
          <SectionLabel>Legal</SectionLabel>
          <ListCard>
            <Row icon="file" iconTone="info" title="Agreements" subtitle="Terms of Use & Realty Mandate" onPress={() => router.push("/accept-terms" as Href)} />
            <Row icon="trash" iconTone="danger" title="Delete account" subtitle="Erase your data and close your account" onPress={() => router.push("/delete-account" as Href)} last />
          </ListCard>
        </View>

        <Button label="Sign out" variant="danger" icon="logout" onPress={signOut} style={{ marginTop: 18 }} />
        <Muted style={{ textAlign: "center", marginTop: 12, fontSize: 11 }}>Kiataker v{Constants.expoConfig?.version ?? "1.0.0"} · Signing out clears this device.</Muted>
      </ScrollView>
    </Screen>
  );
}

function ThemeRow({ icon, label, sub, value }: { icon: IconName; label: string; sub?: string; value: ThemeMode }) {
  const { colors: c, mode, setMode } = useTheme();
  const on = mode === value;
  return (
    <Pressable onPress={() => setMode(value)} style={[styles.themerow, { borderColor: on ? c.mint : c.cardline, backgroundColor: on ? c.tint : c.card }]}>
      <Icon name={icon} color={c.tintInk} size={19} />
      <View style={{ flex: 1 }}>
        <Body style={{ fontFamily: font.heading, fontSize: 13 }}>{label}</Body>
        {sub ? <Muted style={{ fontSize: 11 }}>{sub}</Muted> : null}
      </View>
      <View style={[styles.rd, { borderColor: on ? c.mint : c.ink3, backgroundColor: on ? c.mint : "transparent" }]}>{on ? <Icon name="check" color="#07110c" size={12} /> : null}</View>
    </Pressable>
  );
}

function AppLockRow() {
  const { colors: c } = useTheme();
  const [supported, setSupported] = useState(false);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [sup, enabled] = await Promise.all([isBiometricSupported(), isBiometricLockEnabled()]);
      if (!cancelled) {
        setSupported(sup);
        setOn(enabled && sup);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggle = async (next: boolean) => {
    if (busy) return;
    setBusy(true);
    // Turning it on must be confirmed with a live biometric check, so no one can
    // enable a lock they can't themselves clear.
    if (next && !(await authenticateBiometric())) {
      setBusy(false);
      return;
    }
    await setBiometricLockEnabled(next);
    setOn(next);
    setBusy(false);
  };

  return (
    <ListCard>
      <View style={styles.lockrow}>
        <View style={[styles.lockicon, { backgroundColor: c.tint }]}>
          <Icon name="shield" color={c.tintInk} size={18} />
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Body style={{ fontFamily: font.heading, fontSize: 13.5, color: c.ink }}>App lock</Body>
          <Muted style={{ fontSize: 11.5, marginTop: 1 }}>
            {supported ? "Require Face ID or fingerprint to open" : "No biometric set up on this device"}
          </Muted>
        </View>
        <Switch value={on} onValueChange={toggle} disabled={!supported || busy} />
      </View>
    </ListCard>
  );
}

function labelForKind(kind?: string): string {
  if (kind === "LANDLORD") return "Landlord";
  if (kind === "REPRESENTATIVE") return "Representative";
  return "Kiataker account";
}
function hostOf(): string {
  try {
    return new URL(process.env.EXPO_PUBLIC_API_BASE_URL ?? "http://localhost:4000").host;
  } catch {
    return "Kiataker API";
  }
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 18, paddingTop: 6, paddingBottom: 8 },
  iconbtn: { width: 42, height: 42, alignItems: "center", justifyContent: "center" },
  scroll: { paddingHorizontal: 18, paddingBottom: 110 },
  themerow: { flexDirection: "row", alignItems: "center", gap: 12, borderWidth: 1, borderRadius: 16, padding: 13 },
  rd: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  lockrow: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 11, paddingHorizontal: 13 },
  lockicon: { width: 36, height: 36, borderRadius: 12, alignItems: "center", justifyContent: "center" },
});
