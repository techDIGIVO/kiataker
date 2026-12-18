/**
 * Jest config for the Kiataker mobile app. Uses the jest-expo preset (RN + Expo
 * transform/runtime) and maps the `@/` alias to src/, mirroring tsconfig. The
 * transformIgnorePatterns allow-list covers the RN/Expo packages that ship ESM.
 */
module.exports = {
  preset: "jest-expo",
  setupFilesAfterEnv: ["<rootDir>/jest-setup.ts"],
  moduleNameMapper: {
    "^@/(.*)$": "<rootDir>/src/$1",
  },
  testMatch: ["<rootDir>/**/*.test.ts", "<rootDir>/**/*.test.tsx"],
  // pnpm flattens scoped packages under .pnpm as e.g. `@react-native+jest-preset@x`.
  // Transform (do NOT ignore) the RN/Expo packages that ship ESM; ignore the rest.
  transformIgnorePatterns: [
    "node_modules/.pnpm/(?!(jest-)?(@react-native|react-native|@react-navigation|react-navigation|expo|@expo|@react-native-community|react-native-svg|lucide-react-native|@tanstack))",
  ],
  clearMocks: true,
};
