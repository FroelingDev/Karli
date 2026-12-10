import type { EncryptedEnvelope } from "./schemas.js";

const HKDF_INFO = new TextEncoder().encode("karli-channel-e2ee-v1");
const HKDF_SALT = new TextEncoder().encode("karli-v1-salt");

export interface IdentityKeyPair {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  return btoa(binary);
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Generates an X25519 key pair for device-to-host channel E2EE.
 */
export async function generateIdentityKeyPair(): Promise<IdentityKeyPair> {
  const keyPair = (await crypto.subtle.generateKey(
    { name: "X25519" },
    true,
    ["deriveBits"],
  )) as CryptoKeyPair;

  return {
    publicKey: keyPair.publicKey,
    privateKey: keyPair.privateKey,
  };
}

/**
 * Exports an X25519 public key to base64 raw bytes for storage in Supabase (`hosts` / `devices`).
 */
export async function exportPublicKey(publicKey: CryptoKey): Promise<string> {
  const raw = await crypto.subtle.exportKey("raw", publicKey);
  return bytesToBase64(new Uint8Array(raw));
}

/**
 * Imports a base64-encoded raw X25519 public key.
 */
export async function importPublicKey(base64Key: string): Promise<CryptoKey> {
  const raw = base64ToBytes(base64Key);
  return crypto.subtle.importKey(
    "raw",
    toArrayBuffer(raw),
    { name: "X25519" },
    true,
    [],
  );
}

/**
 * Derives a shared AES-256-GCM symmetric key from local private key + peer public key via X25519 + HKDF-SHA256.
 */
export async function deriveChannelKey(
  localPrivateKey: CryptoKey,
  peerPublicKey: CryptoKey,
): Promise<CryptoKey> {
  const sharedBits = await crypto.subtle.deriveBits(
    { name: "X25519", public: peerPublicKey },
    localPrivateKey,
    256,
  );

  const hkdfBaseKey = await crypto.subtle.importKey(
    "raw",
    sharedBits,
    "HKDF",
    false,
    ["deriveKey"],
  );

  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: HKDF_SALT,
      info: HKDF_INFO,
    },
    hkdfBaseKey,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

/**
 * Encrypts a JSON-serializable payload into a v1 E2EE wire envelope.
 */
export async function encryptEnvelope<T>(
  payload: T,
  sharedKey: CryptoKey,
  senderId: string,
  senderPublicKey: string,
): Promise<EncryptedEnvelope> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plaintext = new TextEncoder().encode(JSON.stringify(payload));
  const aad = new TextEncoder().encode(`karli:v1:${senderId}`);

  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: aad },
    sharedKey,
    plaintext,
  );

  return {
    v: 1,
    senderId,
    senderPublicKey,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
  };
}

/**
 * Decrypts and parses a v1 E2EE wire envelope. Throws on authentication/tampering failure.
 */
export async function decryptEnvelope<T = unknown>(
  envelope: EncryptedEnvelope,
  sharedKey: CryptoKey,
): Promise<T> {
  const iv = base64ToBytes(envelope.iv);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  const aad = new TextEncoder().encode(`karli:v1:${envelope.senderId}`);

  const decrypted = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: toArrayBuffer(iv), additionalData: aad },
    sharedKey,
    toArrayBuffer(ciphertext),
  );

  return JSON.parse(new TextDecoder().decode(decrypted)) as T;
}
