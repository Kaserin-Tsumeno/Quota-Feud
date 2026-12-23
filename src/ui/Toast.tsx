import React, { createContext, useCallback, useContext, useRef, useState } from "react";
import { cn } from "./cn";

type Tone = "info" | "error";
interface ToastItem {
  id: number;
  text: string;
  tone: Tone;
}

type ToastFn = (text: string, tone?: Tone) => void;
const ToastCtx = createContext<ToastFn>(() => {});

/** 右下角浮出提示，不挤占布局 */
export const ToastProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [items, setItems] = useState<ToastItem[]>([]);
  const seq = useRef(0);

  const push = useCallback<ToastFn>((text, tone = "info") => {
    const id = ++seq.current;
    setItems((prev) => [...prev.slice(-3), { id, text, tone }]);
    window.setTimeout(
      () => setItems((prev) => prev.filter((i) => i.id !== id)),
      tone === "error" ? 5200 : 2600
    );
  }, []);

  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="fixed right-4 bottom-4 z-[90] flex flex-col items-end gap-2 pointer-events-none">
        {items.map((i) => (
          <div
            key={i.id}
            className={cn(
              "max-w-[420px] rounded-lg border bg-[#1d1d22] px-3.5 py-2.5 text-sm shadow-pop animate-pop-in flex items-start gap-2.5 pointer-events-auto",
              i.tone === "error" ? "border-danger/40" : "border-line-2"
            )}
          >
            <span
              className={cn(
                "mt-[7px] w-1.5 h-1.5 rounded-full shrink-0",
                i.tone === "error" ? "bg-danger" : "bg-amber"
              )}
            />
            <span className="break-all leading-relaxed">{i.text}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
};

export const useToast = () => useContext(ToastCtx);
