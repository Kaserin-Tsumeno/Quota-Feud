import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import * as RDialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import { Button, IconButton } from "./Button";
import { cn } from "./cn";

interface DialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
}

/** 居中对话框 */
export const Dialog: React.FC<DialogProps> = ({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 420,
}) => (
  <RDialog.Root open={open} onOpenChange={onOpenChange}>
    <RDialog.Portal>
      <RDialog.Overlay className="fixed inset-0 z-[60] bg-black/60 animate-fade-in" />
      <RDialog.Content
        style={{ width }}
        className="fixed z-[61] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 max-w-[calc(100vw-32px)] max-h-[calc(100vh-48px)] flex flex-col rounded-xl border border-line-2 bg-surface shadow-pop animate-pop-in focus:outline-none"
      >
        <div className="flex items-start justify-between gap-4 px-5 pt-4 pb-3">
          <div className="min-w-0">
            <RDialog.Title className="text-base font-semibold text-fg">{title}</RDialog.Title>
            {description ? (
              <RDialog.Description className="text-xs text-fg-3 mt-1 leading-relaxed">
                {description}
              </RDialog.Description>
            ) : (
              <RDialog.Description className="sr-only">{String(title)}</RDialog.Description>
            )}
          </div>
          <RDialog.Close asChild>
            <IconButton label="关闭 / Close" size="sm">
              <X />
            </IconButton>
          </RDialog.Close>
        </div>
        {children && <div className="px-5 pb-4 overflow-y-auto">{children}</div>}
        {footer && (
          <div className="px-5 py-3 border-t border-line flex items-center justify-end gap-2">
            {footer}
          </div>
        )}
      </RDialog.Content>
    </RDialog.Portal>
  </RDialog.Root>
);

interface DrawerProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: React.ReactNode;
  description?: React.ReactNode;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: number;
  headerExtra?: React.ReactNode;
}

/** 右侧抽屉 */
export const Drawer: React.FC<DrawerProps> = ({
  open,
  onOpenChange,
  title,
  description,
  children,
  footer,
  width = 560,
  headerExtra,
}) => (
  <RDialog.Root open={open} onOpenChange={onOpenChange}>
    <RDialog.Portal>
      <RDialog.Overlay className="fixed inset-0 z-[50] bg-black/50 animate-fade-in" />
      <RDialog.Content
        style={{ width }}
        onOpenAutoFocus={(e) => e.preventDefault()}
        className="fixed z-[51] right-0 top-0 bottom-0 max-w-full flex flex-col border-l border-line-2 bg-surface shadow-pop animate-slide-in-right focus:outline-none"
      >
        <div className="flex items-start justify-between gap-4 px-5 py-4 border-b border-line">
          <div className="min-w-0 flex-1">
            <RDialog.Title className="text-base font-semibold text-fg truncate">{title}</RDialog.Title>
            {description ? (
              <RDialog.Description className="text-xs text-fg-3 mt-0.5 leading-relaxed">
                {description}
              </RDialog.Description>
            ) : (
              <RDialog.Description className="sr-only">{String(title)}</RDialog.Description>
            )}
          </div>
          {headerExtra}
          <RDialog.Close asChild>
            <IconButton label="关闭 / Close" size="sm">
              <X />
            </IconButton>
          </RDialog.Close>
        </div>
        <div className="flex-1 min-h-0 overflow-hidden flex flex-col">{children}</div>
        {footer && (
          <div className="px-5 py-3 border-t border-line flex items-center gap-2 bg-surface">{footer}</div>
        )}
      </RDialog.Content>
    </RDialog.Portal>
  </RDialog.Root>
);

/* ---------------- 确认框（替代 window.confirm） ---------------- */

interface ConfirmOptions {
  title: string;
  message?: React.ReactNode;
  confirmText?: string;
  cancelText?: string;
  danger?: boolean;
}

type ConfirmFn = (opts: ConfirmOptions) => Promise<boolean>;

const ConfirmCtx = createContext<ConfirmFn>(async () => false);

export const ConfirmProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [opts, setOpts] = useState<ConfirmOptions | null>(null);
  const resolver = useRef<((v: boolean) => void) | null>(null);

  const confirm = useCallback<ConfirmFn>((o) => {
    setOpts(o);
    return new Promise<boolean>((resolve) => {
      resolver.current = resolve;
    });
  }, []);

  const close = (v: boolean) => {
    resolver.current?.(v);
    resolver.current = null;
    setOpts(null);
  };

  return (
    <ConfirmCtx.Provider value={confirm}>
      {children}
      <Dialog
        open={!!opts}
        onOpenChange={(o) => !o && close(false)}
        title={opts?.title ?? ""}
        description={opts?.message}
        width={400}
        footer={
          <>
            <Button variant="ghost" onClick={() => close(false)}>
              {opts?.cancelText ?? "取消"}
            </Button>
            <Button
              variant={opts?.danger ? "danger" : "primary"}
              className={cn(opts?.danger && "!bg-danger !text-white")}
              onClick={() => close(true)}
              autoFocus
            >
              {opts?.confirmText ?? "确定"}
            </Button>
          </>
        }
      />
    </ConfirmCtx.Provider>
  );
};

export const useConfirm = () => useContext(ConfirmCtx);
