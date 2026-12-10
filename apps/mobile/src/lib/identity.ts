import * as SecureStore from "expo-secure-store";
import {
  exportPublicKey,
  generateIdentityKeyPair,
  type IdentityKeyPair,
} from "@karli/protocol";

const DEVICE_ID_KEY = "karli_mobile_device_id";

export interface MobileDeviceIdentity {
  deviceId: string;
  keyPair: IdentityKeyPair;
  publicKeyBase64: string;
}

/**
 * Loads or generates a mobile device ID (persisted in SecureStore) and an X25519 E2EE keypair.
 */
export async function getOrCreateMobileIdentity(): Promise<MobileDeviceIdentity> {
  let deviceId = await SecureStore.getItemAsync(DEVICE_ID_KEY).catch(() => null);
  if (!deviceId) {
    deviceId = crypto.randomUUID();
    await SecureStore.setItemAsync(DEVICE_ID_KEY, deviceId).catch(() => undefined);
  }

  const keyPair = await generateIdentityKeyPair();
  const publicKeyBase64 = await exportPublicKey(keyPair.publicKey);
  return { deviceId, keyPair, publicKeyBase64 };
}
