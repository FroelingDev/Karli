import * as React from "react";
import { View } from "react-native";
import { cn } from "./cn";

export function Separator({ className }: { className?: string }): React.ReactElement {
  return <View className={cn("h-[1px] w-full bg-black/10", className)} />;
}
