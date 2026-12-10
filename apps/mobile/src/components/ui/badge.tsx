import * as React from "react";
import { Text, View, type ViewProps } from "react-native";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

const badgeVariants = cva(
  "flex-row items-center rounded-full px-2.5 py-1 self-start gap-1.5",
  {
    variants: {
      variant: {
        default: "bg-accent",
        secondary: "bg-subtle",
        outline: "border border-black/10 bg-surface",
        success: "bg-emerald-100",
        warning: "bg-amber-100",
      },
    },
    defaultVariants: {
      variant: "secondary",
    },
  },
);

const badgeTextVariants = cva("text-xs font-medium", {
  variants: {
    variant: {
      default: "text-background",
      secondary: "text-foreground",
      outline: "text-foreground",
      success: "text-emerald-800",
      warning: "text-amber-800",
    },
  },
  defaultVariants: {
    variant: "secondary",
  },
});

export interface BadgeProps
  extends ViewProps,
    VariantProps<typeof badgeVariants> {
  label: string;
  className?: string;
}

export function Badge({
  variant,
  label,
  className,
  ...props
}: BadgeProps): React.ReactElement {
  return (
    <View className={cn(badgeVariants({ variant }), className)} {...props}>
      <Text className={badgeTextVariants({ variant })}>{label}</Text>
    </View>
  );
}
