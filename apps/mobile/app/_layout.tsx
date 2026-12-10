import "../global.css";
import * as React from "react";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KarliMobileProvider } from "../src/lib/KarliMobileProvider";

export default function RootLayout(): React.ReactElement {
  return (
    <SafeAreaProvider>
      <KarliMobileProvider>
        <StatusBar style="dark" />
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: "#faf9f6" },
          }}
        >
          <Stack.Screen name="index" />
          <Stack.Screen
            name="connect"
            options={{ presentation: "modal", title: "Connect Channel" }}
          />
        </Stack>
      </KarliMobileProvider>
    </SafeAreaProvider>
  );
}
