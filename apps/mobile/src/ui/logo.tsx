/** The Kiataker wordmark logo, theme-aware (green on light, white on dark). */
import { Image } from "react-native";
import { useTheme } from "@/theme/theme-context";

// eslint-disable-next-line @typescript-eslint/no-var-requires
const GREEN = require("../../assets/brand/logo-green.png");
// eslint-disable-next-line @typescript-eslint/no-var-requires
const WHITE = require("../../assets/brand/logo-white.png");

const ASPECT = 452 / 1380; // full lockup ratio (wordmark + mark + tagline)

export function Logo({ width = 190 }: { width?: number }) {
  const { scheme } = useTheme();
  return <Image source={scheme === "dark" ? WHITE : GREEN} style={{ width, height: width * ASPECT, resizeMode: "contain" }} accessibilityLabel="Kiataker" />;
}
