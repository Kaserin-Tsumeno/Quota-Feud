import React, { useRef, useState } from "react";
import { Link2, RefreshCw, RotateCcw, Upload } from "lucide-react";
import { api } from "../../api";
import { getI18n, type Lang } from "../../i18n";
import { Button } from "../../ui/Button";
import { Input } from "../../ui/Form";
import { useToast } from "../../ui/Toast";
import { reloadSiteIcon, SiteBadge } from "./SiteBadge";

/** 将用户选中的本地图片缩放到 <=128x128 PNG（SVG 小于 200KB 时原样保留） */
async function readImageAsDataUri(file: File): Promise<string> {
  if (file.type === "image/svg+xml" && file.size <= 200_000) {
    return await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(new Error("读取图片失败"));
      r.readAsDataURL(file);
    });
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("无法解析该图片"));
      i.src = url;
    });
    const max = 128;
    const scale = Math.min(1, max / Math.max(img.width || max, img.height || max));
    const w = Math.max(1, Math.round(img.width * scale));
    const h = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 不可用");
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL("image/png");
  } finally {
    URL.revokeObjectURL(url);
  }
}

export interface PendingIconAction {
  kind: "data" | "url";
  value: string;
}

interface Props {
  /** 已保存站点传 ID；新建站点传 null（先暂存，保存后由外部应用） */
  providerId: string | null;
  name: string;
  lang: Lang;
  pending?: PendingIconAction | null;
  onPendingChange?: (next: PendingIconAction | null) => void;
  compact?: boolean;
}

export const IconManager: React.FC<Props> = ({
  providerId,
  name,
  lang,
  pending,
  onPendingChange,
  compact,
}) => {
  const t = getI18n(lang);
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [urlInput, setUrlInput] = useState(pending?.kind === "url" ? pending.value : "");
  const [busy, setBusy] = useState(false);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy(true);
    try {
      const dataUri = await readImageAsDataUri(file);
      if (providerId) {
        await api.setProviderCustomIcon(providerId, dataUri);
        await reloadSiteIcon(providerId, false);
        toast(t.iconUpdated);
      } else {
        onPendingChange?.({ kind: "data", value: dataUri });
        toast(t.iconPendingSave);
      }
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyUrl = async () => {
    const u = urlInput.trim();
    if (!u) return;
    if (!providerId) {
      onPendingChange?.({ kind: "url", value: u });
      toast(t.iconPendingSave);
      return;
    }
    setBusy(true);
    try {
      await api.setProviderIconFromUrl(providerId, u);
      await reloadSiteIcon(providerId, false);
      setUrlInput("");
      toast(t.iconUpdated);
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleRefetch = async () => {
    if (!providerId) return;
    setBusy(true);
    try {
      // 清除可能的自定义覆盖或直接强制重新抓取（先不删自定义，若想切回自动可点「恢复自动抓取」）
      await reloadSiteIcon(providerId, true);
      toast(t.iconUpdated);
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    if (!providerId) {
      onPendingChange?.(null);
      setUrlInput("");
      return;
    }
    setBusy(true);
    try {
      await api.setProviderCustomIcon(providerId, null);
      await reloadSiteIcon(providerId, true);
      toast(t.iconCleared);
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3.5">
      <div className="flex items-center gap-3.5">
        {pending?.kind === "data" ? (
          <div className="w-12 h-12 rounded-[13px] bg-[#f4f4f5] flex items-center justify-center shrink-0 overflow-hidden">
            <img src={pending.value} alt="" className="w-[68%] h-[68%] object-contain" />
          </div>
        ) : (
          <SiteBadge providerId={providerId ?? "__new__"} name={name || "Site"} size={compact ? 42 : 48} />
        )}
        <div className="min-w-0 flex-1 space-y-1.5">
          {!compact && <p className="text-xs text-fg-3 leading-relaxed">{t.iconDesc}</p>}
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml,image/x-icon,image/gif"
              className="hidden"
              onChange={handleUpload}
            />
            <Button
              size="sm"
              variant="secondary"
              icon={<Upload />}
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              {t.iconUpload}
            </Button>
            {providerId && (
              <Button
                size="sm"
                variant="secondary"
                icon={<RefreshCw />}
                loading={busy}
                onClick={handleRefetch}
              >
                {busy ? t.iconRefetching : t.iconRefetch}
              </Button>
            )}
            <Button size="sm" variant="ghost" icon={<RotateCcw />} disabled={busy} onClick={handleClear}>
              {t.iconClear}
            </Button>
          </div>
          {!providerId && (
            <div className="text-2xs text-fg-3">
              {pending ? t.iconPendingSave : t.iconSaveFirst}
            </div>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2">
        <Input
          mono
          value={urlInput}
          onChange={(e) => setUrlInput(e.target.value)}
          placeholder="https://example.com/logo.png"
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              handleApplyUrl();
            }
          }}
        />
        <Button
          size="md"
          variant="secondary"
          icon={<Link2 />}
          disabled={busy || !urlInput.trim()}
          onClick={handleApplyUrl}
        >
          {t.iconUrlApply}
        </Button>
      </div>
    </div>
  );
};
