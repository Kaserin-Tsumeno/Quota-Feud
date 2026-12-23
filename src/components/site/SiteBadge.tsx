import React, { useEffect, useState } from "react";
import { api } from "../../api";
import { cn } from "../../ui/cn";

/* ---------------- 图标缓存（同一窗口内共享） ---------------- */
const memoryCache = new Map<string, string | null>();
const inflight = new Map<string, Promise<string | null>>();
const listeners = new Set<(id: string) => void>();

function load(providerId: string, force = false): Promise<string | null> {
  if (!force && memoryCache.has(providerId)) return Promise.resolve(memoryCache.get(providerId) ?? null);
  if (!force && inflight.has(providerId)) return inflight.get(providerId)!;
  const p = api
    .getProviderFavicon(providerId, force)
    .catch(() => null)
    .then((res) => {
      memoryCache.set(providerId, res);
      inflight.delete(providerId);
      listeners.forEach((fn) => fn(providerId));
      return res;
    });
  inflight.set(providerId, p);
  return p;
}

/** 重新抓取图标（或在设置自定义图标后刷新显示） */
export function reloadSiteIcon(providerId: string, force = true) {
  memoryCache.delete(providerId);
  return load(providerId, force);
}

/* ---------------- 回退文字 ---------------- */

/** 抓不到图标时显示站点名前 1～2 个字 */
export function fallbackLabel(name: string): string {
  const s = name.trim();
  if (!s) return "?";
  const cjk = s.match(/[\u3400-\u9fff\uf900-\ufaff]/g);
  if (cjk && /[\u3400-\u9fff\uf900-\ufaff]/.test(s[0])) {
    return cjk.slice(0, 2).join("");
  }
  const words = s.split(/[\s\-_.·/]+/).filter((w) => /[A-Za-z0-9]/.test(w));
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  const alnum = s.replace(/[^A-Za-z0-9]/g, "");
  if (alnum.length >= 2) return alnum[0].toUpperCase() + alnum[1].toLowerCase();
  return (alnum || s).slice(0, 2).toUpperCase();
}

/** 由站点 ID 稳定生成的低饱和底色 */
function hueOf(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return h % 360;
}

interface Props {
  providerId: string;
  name: string;
  size?: number;
  dim?: boolean;
  alert?: boolean;
  className?: string;
}

/** 站点徽章：浅色衬底显示真实图标；抓不到则显示名称前 1～2 字 */
export const SiteBadge: React.FC<Props> = ({ providerId, name, size = 32, dim, alert, className }) => {
  const [src, setSrc] = useState<string | null>(() => memoryCache.get(providerId) ?? null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    setFailed(false);
    setSrc(memoryCache.get(providerId) ?? null);
    load(providerId).then((r) => alive && setSrc(r));
    const onChange = (id: string) => {
      if (id === providerId && alive) {
        setFailed(false);
        setSrc(memoryCache.get(id) ?? null);
      }
    };
    listeners.add(onChange);
    return () => {
      alive = false;
      listeners.delete(onChange);
    };
  }, [providerId]);

  const radius = Math.round(size * 0.28);
  const label = fallbackLabel(name);
  const showImg = src && !failed;

  return (
    <div className={cn("relative shrink-0", className)} style={{ width: size, height: size }}>
      <div
        className={cn(
          "w-full h-full flex items-center justify-center overflow-hidden select-none",
          dim && "grayscale opacity-50"
        )}
        style={{
          borderRadius: radius,
          background: showImg ? "#f4f4f5" : `hsl(${hueOf(providerId || name)} 26% 30%)`,
        }}
      >
        {showImg ? (
          <img
            src={src!}
            alt=""
            draggable={false}
            onError={() => setFailed(true)}
            style={{ width: "68%", height: "68%", objectFit: "contain" }}
          />
        ) : (
          <span
            className="font-bold text-white leading-none"
            style={{
              fontSize: size * (label.length === 1 ? 0.5 : 0.36),
              letterSpacing: "-0.02em",
            }}
          >
            {label}
          </span>
        )}
      </div>
      {alert && (
        <span
          className="absolute flex items-center justify-center rounded-full bg-danger text-white font-extrabold ring-2 ring-surface"
          style={{
            width: Math.max(12, size * 0.36),
            height: Math.max(12, size * 0.36),
            fontSize: Math.max(8, size * 0.24),
            right: -3,
            top: -3,
          }}
        >
          !
        </span>
      )}
    </div>
  );
};

/** 软件自身标识：琥珀「额」字徽章 + 电量格 */
export const BrandMark: React.FC<{ size?: number; lang?: "zh" | "en" }> = ({ size = 20, lang = "zh" }) => (
  <div className="flex flex-col items-center shrink-0" style={{ gap: Math.max(1.5, size * 0.1) }}>
    <div
      className="flex items-center justify-center bg-amber text-amber-ink font-bold leading-none"
      style={{
        width: size,
        height: size,
        borderRadius: Math.round(size * 0.26),
        fontSize: size * (lang === "zh" ? 0.6 : 0.42),
      }}
    >
      {lang === "zh" ? "额" : "QF"}
    </div>
    <div className="flex" style={{ width: size, gap: 1 }}>
      {[1, 1, 1, 0].map((on, i) => (
        <i
          key={i}
          className={cn("flex-1 rounded-[1px]", on ? "bg-amber" : "bg-white/15")}
          style={{ height: Math.max(2, size * 0.1) }}
        />
      ))}
    </div>
  </div>
);
