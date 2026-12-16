import React, { useEffect, useState } from "react";
import { api } from "../api";

const memoryCache = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();

function getFallbackLabel(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return "API";
  const firstChar = trimmed[0];
  // CJK Unified Ideographs check -> use first Chinese character
  if (/[\u4e00-\u9fff]/.test(firstChar)) {
    return firstChar;
  }
  // Otherwise take up to 3 alphanumeric ASCII characters
  const ascii = trimmed.replace(/[^A-Za-z0-9]/g, "");
  if (ascii.length > 0) {
    return ascii.slice(0, 3).toUpperCase();
  }
  return trimmed.slice(0, 2).toUpperCase();
}

function getBadgeStyle(seed: string): string {
  const palette = [
    "bg-cyan-500/20 text-cyan-200 border-cyan-400/30",
    "bg-indigo-500/20 text-indigo-200 border-indigo-400/30",
    "bg-emerald-500/20 text-emerald-200 border-emerald-400/30",
    "bg-amber-500/20 text-amber-200 border-amber-400/30",
    "bg-fuchsia-500/20 text-fuchsia-200 border-fuchsia-400/30",
    "bg-sky-500/20 text-sky-200 border-sky-400/30",
  ];
  let hash = 0;
  for (let i = 0; i < seed.length; i++) {
    hash = (hash * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return palette[hash % palette.length];
}

function dotColor(status?: string): string {
  switch (status) {
    case "ok":
      return "bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.9)]";
    case "warning":
      return "bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.9)] animate-pulse";
    case "error":
      return "bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.9)]";
    case "manual":
      return "bg-sky-400 shadow-[0_0_5px_rgba(56,189,248,0.8)]";
    default:
      return "bg-slate-500";
  }
}

interface Props {
  providerId: string; // "all" or provider id
  name: string;
  status?: string;
  size?: "sm" | "md";
}

export const SiteAvatar: React.FC<Props> = ({
  providerId,
  name,
  status,
  size = "sm",
}) => {
  const [src, setSrc] = useState<string | null>(() =>
    providerId === "all" ? null : (memoryCache.get(providerId) ?? null)
  );
  const [imgFailed, setImgFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
    if (providerId === "all") {
      setSrc(null);
      return;
    }
    if (memoryCache.has(providerId)) {
      setSrc(memoryCache.get(providerId) ?? null);
      return;
    }
    let alive = true;
    let p = inflight.get(providerId);
    if (!p) {
      p = api
        .getProviderFavicon(providerId)
        .then((res) => {
          memoryCache.set(providerId, res);
          inflight.delete(providerId);
          return res;
        })
        .catch(() => {
          memoryCache.set(providerId, null);
          inflight.delete(providerId);
          return null;
        });
      inflight.set(providerId, p);
    }
    p.then((res) => {
      if (alive) setSrc(res);
    });
    return () => {
      alive = false;
    };
  }, [providerId]);

  const boxCls = size === "md" ? "w-7 h-7 rounded-lg" : "w-6 h-6 rounded-md";
  const label = providerId === "all" ? "总" : getFallbackLabel(name);
  const isSingleChar = label.length === 1;

  return (
    <div className={`relative shrink-0 ${boxCls}`}>
      {src && !imgFailed ? (
        <div
          className={`${boxCls} bg-white/[0.08] border border-white/10 p-0.5 flex items-center justify-center overflow-hidden`}
        >
          <img
            src={src}
            alt={name}
            onError={() => setImgFailed(true)}
            className="w-full h-full object-contain rounded-[3px]"
          />
        </div>
      ) : (
        <div
          className={`${boxCls} border flex items-center justify-center font-bold tracking-tighter select-none ${
            providerId === "all"
              ? "bg-gradient-to-br from-cyan-400/25 to-indigo-500/25 border-cyan-400/35 text-cyan-200"
              : getBadgeStyle(providerId || name)
          } ${
            isSingleChar
              ? size === "md"
                ? "text-xs"
                : "text-[11px]"
              : size === "md"
                ? "text-[10px]"
                : "text-[8.5px]"
          }`}
        >
          {label}
        </div>
      )}

      {status && (
        <span
          className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full ring-[1.5px] ring-slate-950 ${dotColor(status)}`}
        />
      )}
    </div>
  );
};
