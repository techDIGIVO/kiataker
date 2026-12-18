import { Platform, View } from "react-native";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { QueryClientProvider } from "@tanstack/react-query";
import { queryClient } from "@/lib/query/client";
import { AuthProvider } from "@/lib/auth/auth-context";
import { OutboxProvider } from "@/lib/offline/outbox-context";
import { PushBootstrap } from "@/lib/push/use-push";
import { ThemeProvider, useTheme } from "@/theme/theme-context";
import { useAppFonts } from "@/theme/fonts";
import { BiometricGate } from "@/ui/biometric-gate";

function ThemedApp() {
  const { scheme, colors } = useTheme();
  const app = (
    <BiometricGate>
      <StatusBar style={scheme === "dark" ? "light" : "dark"} />
      <PushBootstrap />
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.screen }, animation: "fade" }} />
    </BiometricGate>
  );
  // On web, present the app as a centred phone-width column so it reads as a mobile
  // view and nothing bleeds across a wide desktop window. Native is untouched.
  if (Platform.OS === "web") {
    const backdrop = scheme === "dark" ? "#0A0D0B" : "#E7ECEF";
    return (
      <View style={{ flex: 1, backgroundColor: backdrop, alignItems: "center" }}>
        <View style={{ flex: 1, width: "100%", maxWidth: 440, position: "relative", overflow: "hidden", backgroundColor: colors.screen }}>
          {app}
        </View>
      </View>
    );
  }
  return app;
}

export default function RootLayout() {
  const fontsLoaded = useAppFonts();
  // Branded splash while the brand fonts load.
  if (!fontsLoaded) return <View style={{ flex: 1, backgroundColor: "#124C34" }} />;

  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <OutboxProvider>
              <ThemedApp />
            </OutboxProvider>
          </AuthProvider>
        </QueryClientProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
