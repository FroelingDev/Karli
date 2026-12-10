import * as React from "react";
import { Pressable, Text, type PressableProps } from "react-native";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "./cn";

const buttonVariants = cva(
  "flex-row items-center justify-center rounded-xl gap-2 active:opacity-80",
  {
    variants: {
      variant: {
        default: "bg-accent px-4 py-2.5",
        secondary: "bg-subtle px-4 py-2.5",
        outline: "border border-black/10 bg-surface px-4 py-2.5",
        ghost: "bg-transparent px-3 py-2",
        destructive: "bg-red-600 px-4 py-2.5",
      },
      size: {
        default: "min-h-[42px]",
        sm: "min-h-[34px] px-3 py-1.5 rounded-lg",
        icon: "h-10 w-10 rounded-full p-0",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

const buttonTextVariants = cva("font-medium text-sm", {
  variants: {
    variant: {
      default: "text-background",
      secondary: "text-foreground",
      outline: "text-foreground",
      ghost: "text-foreground",
      destructive: "text-white",
    },
  },
  defaultVariants: {
    variant: "default",
  },
});

export interface ButtonProps
  extends PressableProps,
    VariantProps<typeof buttonVariants> {
  label?: string;
  className?: string;
  textClassName?: string;
  children?: React.ReactNode;
}

/**
 * shadcn/ui for Mobile (React Native Reusables pattern) Button rendering native Pressable.
 */
export function Button({
  variant,
  size,
  label,
  className,
  textClassName,
  disabled,
  children,
  ...props
}: ButtonProps): React.ReactElement {
  return (
    <Pressable
      disabled={disabled}
      className={cn(
        buttonVariants({ variant, size }),
        disabled && "opacity-40",
        className,
      )}
      {...props}
    >
      {label ? (
        <Text className={cn(buttonTextVariants({ variant }), textClassName)}>
          {label}
        </Text>
      ) : (
        children
      )}
    </Pressable>
  );
}
