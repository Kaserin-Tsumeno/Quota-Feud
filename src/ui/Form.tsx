import React from "react";
import * as RSelect from "@radix-ui/react-select";
import * as RSwitch from "@radix-ui/react-switch";
import * as RSlider from "@radix-ui/react-slider";
import { Check, ChevronDown } from "lucide-react";
import { cn } from "./cn";

const fieldBase =
  "rounded-md bg-bg border border-line-2 text-fg placeholder:text-fg-3 transition-colors " +
  "hover:border-white/20 focus:outline-none focus:border-amber/70 focus:ring-2 focus:ring-amber/15 " +
  "disabled:opacity-45 disabled:pointer-events-none";

function withDefaultWidth(className?: string): string {
  return className && /\bw-/.test(className) ? className : cn("w-full", className);
}

export const Input = React.forwardRef<
  HTMLInputElement,
  React.InputHTMLAttributes<HTMLInputElement> & { mono?: boolean; suffix?: React.ReactNode }
>(({ className, mono, suffix, ...rest }, ref) => {
  const input = (
    <input
      ref={ref}
      className={cn(fieldBase, "h-8 px-2.5 text-sm", mono && "num", suffix ? "pr-10" : "", withDefaultWidth(className))}
      {...rest}
    />
  );
  if (!suffix) return input;
  return (
    <div className="relative">
      {input}
      <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs text-fg-3 pointer-events-none">
        {suffix}
      </span>
    </div>
  );
});
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement> & { mono?: boolean }
>(({ className, mono, ...rest }, ref) => (
  <textarea
    ref={ref}
    className={cn(fieldBase, "px-2.5 py-1.5 text-sm resize-none", mono && "num", withDefaultWidth(className))}
    {...rest}
  />
));
Textarea.displayName = "Textarea";

interface FieldProps {
  label: React.ReactNode;
  help?: React.ReactNode;
  className?: string;
  children: React.ReactNode;
}

export const Field: React.FC<FieldProps> = ({ label, help, className, children }) => (
  <label className={cn("block space-y-1.5", className)}>
    <span className="block text-xs text-fg-2">{label}</span>
    {children}
    {help && <span className="block text-2xs text-fg-3 leading-relaxed">{help}</span>}
  </label>
);

export interface SelectOpt {
  value: string;
  label: React.ReactNode;
}

interface SelectProps {
  value: string;
  onChange: (v: string) => void;
  options: SelectOpt[];
  disabled?: boolean;
  className?: string;
  size?: "sm" | "md";
  placeholder?: string;
}

export const Select: React.FC<SelectProps> = ({
  value,
  onChange,
  options,
  disabled,
  className,
  size = "md",
  placeholder,
}) => (
  <RSelect.Root value={value} onValueChange={onChange} disabled={disabled}>
    <RSelect.Trigger
      className={cn(
        fieldBase,
        "inline-flex items-center justify-between gap-2 text-left",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-8 px-2.5 text-sm",
        withDefaultWidth(className)
      )}
    >
      <span className="truncate">
        <RSelect.Value placeholder={placeholder} />
      </span>
      <RSelect.Icon>
        <ChevronDown className="w-3.5 h-3.5 text-fg-3 shrink-0" />
      </RSelect.Icon>
    </RSelect.Trigger>
    <RSelect.Portal>
      <RSelect.Content
        position="popper"
        sideOffset={4}
        className="z-[80] min-w-[var(--radix-select-trigger-width)] max-h-[min(360px,var(--radix-select-content-available-height))] overflow-hidden rounded-lg border border-line-2 bg-[#1d1d22] shadow-pop animate-pop-in"
      >
        <RSelect.Viewport className="p-1">
          {options.map((o) => (
            <RSelect.Item
              key={o.value}
              value={o.value}
              className="relative flex items-center gap-2 rounded-md pl-7 pr-3 py-1.5 text-sm text-fg outline-none data-[highlighted]:bg-white/[0.07] data-[state=checked]:text-amber"
            >
              <RSelect.ItemIndicator className="absolute left-2 inline-flex">
                <Check className="w-3.5 h-3.5" />
              </RSelect.ItemIndicator>
              <RSelect.ItemText>{o.label}</RSelect.ItemText>
            </RSelect.Item>
          ))}
        </RSelect.Viewport>
      </RSelect.Content>
    </RSelect.Portal>
  </RSelect.Root>
);

export const Switch: React.FC<{
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  label?: string;
}> = ({ checked, onChange, disabled, label }) => (
  <RSwitch.Root
    checked={checked}
    onCheckedChange={onChange}
    disabled={disabled}
    aria-label={label}
    className="relative w-8 h-[18px] rounded-full bg-surface-3 border border-line-2 transition-colors data-[state=checked]:bg-amber data-[state=checked]:border-transparent disabled:opacity-45 shrink-0"
  >
    <RSwitch.Thumb className="block w-3.5 h-3.5 rounded-full bg-fg-2 shadow transition-transform translate-x-[1px] data-[state=checked]:translate-x-[15px] data-[state=checked]:bg-amber-ink" />
  </RSwitch.Root>
);

export const Slider: React.FC<{
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  onCommit?: (v: number) => void;
  className?: string;
}> = ({ value, min, max, step, onChange, onCommit, className }) => (
  <RSlider.Root
    value={[value]}
    min={min}
    max={max}
    step={step}
    onValueChange={(v) => onChange(v[0])}
    onValueCommit={(v) => onCommit?.(v[0])}
    className={cn("relative flex items-center h-4 w-full select-none touch-none", className)}
  >
    <RSlider.Track className="relative h-1 grow rounded-full bg-surface-3">
      <RSlider.Range className="absolute h-full rounded-full bg-amber" />
    </RSlider.Track>
    <RSlider.Thumb className="block w-3.5 h-3.5 rounded-full bg-fg shadow focus:outline-none focus:ring-2 focus:ring-amber/40" />
  </RSlider.Root>
);

export function Segmented<T extends string>({
  value,
  onChange,
  options,
  size = "sm",
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: React.ReactNode }[];
  size?: "sm" | "md";
}) {
  return (
    <div className="inline-flex rounded-md bg-surface-2 border border-line p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cn(
            "rounded-[5px] transition-colors",
            size === "sm" ? "px-2.5 h-6 text-xs" : "px-3 h-7 text-sm",
            value === o.value ? "bg-surface-3 text-fg shadow-sm" : "text-fg-2 hover:text-fg"
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** 设置页的一行：左边标题+说明，右边控件 */
export const SettingRow: React.FC<{
  title: React.ReactNode;
  desc?: React.ReactNode;
  children: React.ReactNode;
}> = ({ title, desc, children }) => (
  <div className="flex items-center justify-between gap-6 py-3.5 border-b border-line last:border-b-0">
    <div className="min-w-0">
      <div className="text-sm text-fg">{title}</div>
      {desc && <div className="text-xs text-fg-3 mt-0.5 leading-relaxed">{desc}</div>}
    </div>
    <div className="shrink-0 flex items-center gap-2">{children}</div>
  </div>
);
