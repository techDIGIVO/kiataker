/**
 * Biometric app-lock (SI-APP-07). Opt-in Face ID / fingerprint gate after first
 * sign-in. The preference lives in AsyncStorage (not sensitive); the actual
 * authentication is delegated to the OS. No-op on web and when no biometric is
 * enrolled, so it never locks a user out of a device that cannot satisfy it.
 */
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as LocalAuthentication from "expo-local-authentication";
import { Platform } from "react-native";

const KEY = "kt_biometric_lock";

/** True only when the device has biometric hardware AND the user has enrolled one. */
export async function isBiometricSupported(): Promise<boolean> {
  if (Platform.OS === "web") return false;
  try {
    const [hasHardware, enrolled] = await Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]);
    return hasHardware && enrolled;
  } catch {
    return false;
  }
}

export async function isBiometricLockEnabled(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(KEY)) === "on";
  } catch {
    return false;
  }
}

export async function setBiometricLockEnabled(on: boolean): Promise<void> {
  try {
    await AsyncStorage.setItem(KEY, on ? "on" : "off");
  } catch {
    /* non-fatal */
  }
}

/** Prompt the OS for Face ID / fingerprint. Returns whether the user cleared it. */
export async function authenticateBiometric(): Promise<boolean> {
  try {
    const res = await LocalAuthentication.authenticateAsync({
      promptMessage: "Unlock Kiataker",
      cancelLabel: "Cancel",
      disableDeviceFallback: false,
    });
    return res.success;
  } catch {
    return false;
  }
}
