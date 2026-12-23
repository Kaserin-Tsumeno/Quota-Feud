import React from "react";
import { cn } from "./cn";

type Variant = "primary" | "secondary" | "ghost" | "danger";
type Size = "sm" | "md";

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
  size?: Size;
  icon?: React.ReactNode;
  loading?: boolean;
}

const variantCls: Record<Variant, string> = {
  primary: "bg-amber text-amber-ink font-semibold hover:brightness-110 border border-transparent",
  secondary: "bg-surface-2 text-fg border border-line-2 hover:bg-surface-3",
  ghost: "bg-transparent text-fg-2 border border-transparent hover:bg-white/[0.06] hover:text-fg",
  danger: "bg-danger-dim text-danger border border-transparent hover:bg-danger/20",
};

const sizeCls: Record<Size, string> = {
  sm: "h-7 px-2.5 text-xs gap-1.5",
  md: "h-8 px-3 text-sm gap-2",
};

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ variant = "secondary", size = "md", icon, loading, className, children, disabled, ...rest }, ref) => (
    <button
      ref={ref}
      type={rest.type ?? "button"}
      disabled={disabled || loading}
      className={cn(
        "inline-flex items-center justify-center rounded-md whitespace-nowrap transition-colors select-none",
        "disabled:opacity-50 disabled:pointer-events-none",
        "[&_svg]:w-3.5 [&_svg]:h-3.5 [&_svg]:shrink-0",
        variantCls[variant],
        sizeCls[size],
        className
      )}
      {...rest}
    >
      {icon && <span className={cn("inline-flex", loading && "animate-spin")}>{icon}</span>}
      {children}
    </button>
  )
);
Button.displayName = "Button";

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  label: string;
  active?: boolean;
  size?: "sm" | "md";
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(
  ({ label, active, size = "md", className, children, ...rest }, ref) => (
    <button
      ref={ref}
      type="button"
      aria-label={label}
      title={label}
      className={cn(
        "inline-flex items-center justify-center rounded-md transition-colors shrink-0",
        size === "sm" ? "w-6 h-6 [&_svg]:w-3.5 [&_svg]:h-3.5" : "w-7 h-7 [&_svg]:w-4 [&_svg]:h-4",
        active ? "text-amber bg-amber-dim" : "text-fg-2 hover:text-fg hover:bg-white/[0.07]",
        "disabled:opacity-40 disabled:pointer-events-none",
        className
      )}
      {...rest}
    >
      {children}
    </button>
  )
);
IconButton.displayName = "IconButton";
