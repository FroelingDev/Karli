import * as React from "react";
import { TextInput, type TextInputProps } from "react-native";
import { cn } from "./cn";

export interface InputProps extends TextInputProps {
  className?: string;
}

export function Input({ className, ...props }: InputProps): React.ReactElement {
  return (
    <TextInput
      placeholderTextColor="#969187"
      className={cn(
        "min-h-[42px] rounded-xl border border-black/10 bg-surface px-3.5 py-2.5 text-sm text-foreground",
        className,
      )}
      {...props}
    />
  );
}
