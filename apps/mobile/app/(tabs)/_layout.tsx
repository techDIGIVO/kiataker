import { Redirect, Tabs } from "expo-router";
import { useAuth } from "@/lib/auth/auth-context";
import { FloatingTabBar } from "@/ui/tab-bar";

export default function TabsLayout() {
  const { status } = useAuth();
  if (status === "signedOut") return <Redirect href="/(auth)/sign-in" />;

  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <FloatingTabBar {...(props as unknown as Parameters<typeof FloatingTabBar>[0])} />}>
      <Tabs.Screen name="index" />
      <Tabs.Screen name="portfolio" />
      <Tabs.Screen name="money" />
      <Tabs.Screen name="documents" />
      <Tabs.Screen name="account" />
    </Tabs>
  );
}
