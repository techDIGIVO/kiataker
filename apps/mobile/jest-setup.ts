/**
 * Jest setup: mock the native modules the app's logic touches so unit tests run
 * under Node without a device. Screens are tested through their pure logic
 * (token bridge, offline outbox, API client, contract schemas).
 */
/* eslint-disable @typescript-eslint/no-var-requires */

// AsyncStorage — official in-memory mock (used by the offline outbox).
jest.mock("@react-native-async-storage/async-storage", () =>
  require("@react-native-async-storage/async-storage/jest/async-storage-mock"),
);

// expo-secure-store — in-memory keychain for token-storage.
jest.mock("expo-secure-store", () => {
  const store = new Map<string, string>();
  return {
    WHEN_UNLOCKED_THIS_DEVICE_ONLY: "whenUnlockedThisDeviceOnly",
    setItemAsync: jest.fn(async (k: string, v: string) => void store.set(k, v)),
    getItemAsync: jest.fn(async (k: string) => (store.has(k) ? store.get(k)! : null)),
    deleteItemAsync: jest.fn(async (k: string) => void store.delete(k)),
  };
});

// NetInfo — report online by default; tests drive connectivity directly.
jest.mock("@react-native-community/netinfo", () => ({
  __esModule: true,
  default: {
    addEventListener: jest.fn(() => jest.fn()),
    fetch: jest.fn(async () => ({ isConnected: true })),
  },
}));
