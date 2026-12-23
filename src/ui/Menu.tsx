import React from "react";
import * as RContext from "@radix-ui/react-context-menu";
import * as RDropdown from "@radix-ui/react-dropdown-menu";
import { Check } from "lucide-react";
import { cn } from "./cn";

const contentCls =
  "z-[80] min-w-[180px] rounded-lg border border-line-2 bg-[#1d1d22] p-1 shadow-pop animate-pop-in text-sm";
const itemCls =
  "relative flex items-center gap-2 rounded-md px-2.5 py-1.5 text-fg outline-none select-none " +
  "data-[highlighted]:bg-white/[0.07] data-[disabled]:opacity-40 [&_svg]:w-3.5 [&_svg]:h-3.5 [&_svg]:text-fg-2";
const sepCls = "my-1 h-px bg-line";

export interface MenuEntry {
  type?: "item" | "check" | "separator" | "label";
  label?: React.ReactNode;
  icon?: React.ReactNode;
  hint?: React.ReactNode;
  checked?: boolean;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
}

function renderEntries(
  entries: MenuEntry[],
  P: typeof RContext | typeof RDropdown
): React.ReactNode {
  return entries.map((e, idx) => {
    if (e.type === "separator") return <P.Separator key={idx} className={sepCls} />;
    if (e.type === "label")
      return (
        <P.Label key={idx} className="px-2.5 pt-1.5 pb-1 text-2xs text-fg-3 truncate">
          {e.label}
        </P.Label>
      );
    if (e.type === "check")
      return (
        <P.CheckboxItem
          key={idx}
          checked={!!e.checked}
          disabled={e.disabled}
          onSelect={(ev: Event) => {
            ev.preventDefault();
            e.onSelect?.();
          }}
          className={cn(itemCls, "pr-7")}
        >
          {e.icon}
          <span className="flex-1">{e.label}</span>
          <P.ItemIndicator className="absolute right-2 inline-flex">
            <Check className="!text-amber" />
          </P.ItemIndicator>
        </P.CheckboxItem>
      );
    return (
      <P.Item
        key={idx}
        disabled={e.disabled}
        onSelect={() => e.onSelect?.()}
        className={cn(itemCls, e.danger && "text-danger [&_svg]:!text-danger")}
      >
        {e.icon}
        <span className="flex-1">{e.label}</span>
        {e.hint && <span className="text-2xs text-fg-3">{e.hint}</span>}
      </P.Item>
    );
  });
}

export const ContextMenu: React.FC<{
  entries: MenuEntry[];
  children: React.ReactNode;
  onOpenChange?: (open: boolean) => void;
}> = ({ entries, children, onOpenChange }) => (
  <RContext.Root onOpenChange={onOpenChange}>
    <RContext.Trigger asChild>{children}</RContext.Trigger>
    <RContext.Portal>
      <RContext.Content className={contentCls} collisionPadding={6}>
        {renderEntries(entries, RContext)}
      </RContext.Content>
    </RContext.Portal>
  </RContext.Root>
);

export const DropdownMenu: React.FC<{
  entries: MenuEntry[];
  children: React.ReactNode;
  align?: "start" | "end";
  onOpenChange?: (open: boolean) => void;
}> = ({ entries, children, align = "end", onOpenChange }) => (
  <RDropdown.Root onOpenChange={onOpenChange}>
    <RDropdown.Trigger asChild>{children}</RDropdown.Trigger>
    <RDropdown.Portal>
      <RDropdown.Content className={contentCls} align={align} sideOffset={4} collisionPadding={6}>
        {renderEntries(entries, RDropdown)}
      </RDropdown.Content>
    </RDropdown.Portal>
  </RDropdown.Root>
);
