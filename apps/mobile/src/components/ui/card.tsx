import * as React from "react";
import { Text, View, type TextProps, type ViewProps } from "react-native";
import { cn } from "./cn";

export function Card({
  className,
  ...props
}: ViewProps & { className?: string }): React.ReactElement {
  return (
    <View
      className={cn(
        "rounded-2xl border border-black/10 bg-surface p-4",
        className,
      )}
      {...props}
    />
  );
}

export function CardHeader({
  className,
  ...props
}: ViewProps & { className?: string }): React.ReactElement {
  return <View className={cn("gap-1 pb-2", className)} {...props} />;
}

export function CardTitle({
  className,
  ...props
}: TextProps & { className?: string }): React.ReactElement {
  return (
    <Text
      className={cn("text-base font-semibold text-foreground", className)}
      {...props}
    />
  );
}

export function CardDescription({
  className,
  ...props
}: TextProps & { className?: string }): React.ReactElement {
  return <Text className={cn("text-xs text-muted", className)} {...props} />;
}

export function CardContent({
  className,
  ...props
}: ViewProps & { className?: string }): React.ReactElement {
  return <View className={cn("gap-2", className)} {...props} />;
}
