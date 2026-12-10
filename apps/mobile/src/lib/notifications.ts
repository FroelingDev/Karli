import * as Notifications from "expo-notifications";
import { Platform } from "react-native";

/**
 * Requests iOS/Android push permissions and returns the Expo Push Token for Karli's
 * proactive & scheduled background messages.
 */
export async function registerForKarliPushToken(): Promise<string | null> {
  try {
    if (Platform.OS === "android") {
      await Notifications.setNotificationChannelAsync("karli-default", {
        name: "Karli",
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    }

    const existing = await Notifications.getPermissionsAsync();
    let finalStatus = existing.status;
    if (finalStatus !== "granted") {
      const requested = await Notifications.requestPermissionsAsync();
      finalStatus = requested.status;
    }

    if (finalStatus !== "granted") return null;

    const token = await Notifications.getExpoPushTokenAsync();
    return token.data;
  } catch {
    return null;
  }
}
