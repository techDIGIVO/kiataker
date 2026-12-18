import { Redirect } from "expo-router";
import { View } from "react-native";
import { useAuth } from "@/lib/auth/auth-context";
import { useTheme } from "@/theme/theme-context";

export default function Index() {
  const { status } = useAuth();
  const { colors } = useTheme();
  if (status === "loading") return <View style={{ flex: 1, backgroundColor: colors.screen }} />;
  return <Redirect href={status === "signedIn" ? "/(tabs)" : "/(auth)/sign-in"} />;
}
