import React, { useEffect, useId, useState } from "react";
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

/** 软件自身标识：1B 概念 × 1C 粗黑体纯矢量（与桌面应用图标同源） */
export const BrandMark: React.FC<{ size?: number; lang?: "zh" | "en" }> = ({
  size = 24,
  lang = "zh",
}) => {
  const uid = useId().replace(/:/g, "");
  const bgId = `qf-bg-${uid}`;
  const rimId = `qf-rim-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 256 256"
      role="img"
      aria-label={lang === "zh" ? "额坞充图" : "Quota Feud"}
      className="shrink-0 select-none"
    >
      <defs>
        <linearGradient id={bgId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#1e1e24" />
          <stop offset="100%" stopColor="#0e0e11" />
        </linearGradient>
        <linearGradient id={rimId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(255,255,255,0.24)" />
          <stop offset="40%" stopColor="rgba(255,255,255,0.08)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0.03)" />
        </linearGradient>
      </defs>
      <rect x="8" y="8" width="240" height="240" rx="56" fill={`url(#${bgId})`} />
      <rect
        x="10"
        y="10"
        width="236"
        height="236"
        rx="54"
        fill="none"
        stroke={`url(#${rimId})`}
        strokeWidth="4"
      />
      <g fill="#ededef">
        <rect x="74" y="31" width="16" height="16" rx="2" />
        <rect x="38" y="48" width="87" height="14" rx="2" />
        <rect x="38" y="48" width="14" height="27" rx="2" />
        <rect x="111" y="48" width="14" height="27" rx="2" />
        <path d="M64 65 H81 L60 99 H43 Z" />
        <path d="M67 74 H111 V87 L62 126 H40 L90 87 H67 Z" />
        <path d="M59 85 H78 L126 123 H102 Z" />
      </g>
      <path
        fillRule="evenodd"
        fill="#f5a524"
        d="M52 132 H111 A4 4 0 0 1 115 136 V184 A4 4 0 0 1 111 188 H52 A4 4 0 0 1 48 184 V136 A4 4 0 0 1 52 132 Z M62 146 V174 H101 V146 Z"
      />
      <polygon points="88,162 103,162 123,192 108,192" fill="#f5a524" />
      <g fill="#f5a524">
        <rect x="136" y="38" width="84" height="15" rx="2" />
        <rect x="136" y="38" width="16" height="113" rx="2" />
        <rect x="136" y="76" width="76" height="14" rx="2" />
      </g>
      <g fill="#ededef">
        <rect x="198" y="76" width="15" height="75" rx="2" />
        <path d="M167 99 H183 V129 C183 160 166 180 135 193 L127 179 C154 169 167 153 167 129 Z" />
        <polygon points="182,155 199,152 223,186 205,193" />
      </g>
      <rect x="40" y="207" width="40" height="12" rx="3" fill="#f5a524" />
      <rect x="86" y="207" width="40" height="12" rx="3" fill="#f5a524" />
      <rect x="132" y="207" width="40" height="12" rx="3" fill="#f5a524" />
      <rect x="178" y="207" width="38" height="12" rx="3" fill="rgba(255,255,255,0.16)" />
    </svg>
  );
};
