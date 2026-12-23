import React, { useState } from "react";
import { Check, Download, Edit3, Search, Trash2, X } from "lucide-react";
import { api, formatDateTime, formatRaw } from "../api";
import { getI18n, type Lang } from "../i18n";
import type { AnalyticsResult, LedgerEntry, ProviderView } from "../types";
import { Button, IconButton } from "../ui/Button";
import { cn } from "../ui/cn";
import { useConfirm } from "../ui/Dialog";
import { Input, Select } from "../ui/Form";
import { useToast } from "../ui/Toast";
import { ChartsPanel } from "./ChartsPanel";

interface Props {
  analytics: AnalyticsResult | null;
  ledger: LedgerEntry[];
  providers: ProviderView[];
  granularity: "day" | "week" | "month";
  days: number;
  filterProvider: string;
  filterType: string;
  searchKw: string;
  lang: Lang;
  onGranularityChange: (g: "day" | "week" | "month") => void;
  onDaysChange: (d: number) => void;
  onFilterProviderChange: (id: string) => void;
  onFilterTypeChange: (t: string) => void;
  onSearchChange: (s: string) => void;
  onExport: (fmt: "csv" | "xlsx") => void;
  onChanged: () => void;
}

export const LedgerTab: React.FC<Props> = ({
  analytics,
  ledger,
  providers,
  granularity,
  days,
  filterProvider,
  filterType,
  searchKw,
  lang,
  onGranularityChange,
  onDaysChange,
  onFilterProviderChange,
  onFilterTypeChange,
  onSearchChange,
  onExport,
  onChanged,
}) => {
  const t = getI18n(lang);
  const confirm = useConfirm();
  const toast = useToast();

  const [editingId, setEditingId] = useState<number | null>(null);
  const [draftTag, setDraftTag] = useState("");
  const [draftNote, setDraftNote] = useState("");
  const [savingId, setSavingId] = useState<number | null>(null);

  const startEdit = (e: LedgerEntry) => {
    setEditingId(e.id);
    setDraftTag(e.tag);
    setDraftNote(e.note);
  };

  const commitEdit = async (e: LedgerEntry) => {
    setSavingId(e.id);
    try {
      await api.updateLedgerEntry(e.id, null, draftTag.trim(), draftNote.trim());
      setEditingId(null);
      onChanged();
      toast(t.updated);
    } catch (err) {
      toast(String(err), "error");
    } finally {
      setSavingId(null);
    }
  };

  const handleDelete = async (e: LedgerEntry) => {
    const ok = await confirm({
      title: t.confirmDeleteLedgerTitle,
      message: t.confirmDeleteLedgerDesc,
      confirmText: t.deleteBtn,
      cancelText: t.cancel,
      danger: true,
    });
    if (!ok) return;
    try {
      await api.deleteLedgerEntry(e.id);
      onChanged();
      toast(t.deleted(`${e.provider_name}`));
    } catch (err) {
      toast(String(err), "error");
    }
  };

  return (
    <div className="space-y-5">
      {/* 筛选条 */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            size="sm"
            className="w-[88px]"
            value={granularity}
            onChange={(v) => onGranularityChange(v as "day" | "week" | "month")}
            options={[
              { value: "day", label: t.byDay },
              { value: "week", label: t.byWeek },
              { value: "month", label: t.byMonth },
            ]}
          />
          <Select
            size="sm"
            className="w-[104px]"
            value={String(days)}
            onChange={(v) => onDaysChange(Number(v))}
            options={[
              { value: "7", label: t.last7d },
              { value: "30", label: t.last30d },
              { value: "90", label: t.last90d },
              { value: "365", label: t.last1y },
            ]}
          />
          <Select
            size="sm"
            className="w-[136px]"
            value={filterProvider}
            onChange={onFilterProviderChange}
            options={[
              { value: "all", label: t.allProviders },
              ...providers.map((p) => ({ value: p.id, label: p.name })),
            ]}
          />
          <Select
            size="sm"
            className="w-[116px]"
            value={filterType}
            onChange={onFilterTypeChange}
            options={[
              { value: "all", label: t.allTypes },
              { value: "consume", label: t.onlyConsume },
              { value: "topup", label: t.onlyTopup },
              { value: "adjust", label: t.onlyAdjust },
            ]}
          />
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-fg-3 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <Input
              value={searchKw}
              onChange={(e) => onSearchChange(e.target.value)}
              placeholder={t.searchPlaceholder}
              className="h-7 pl-8 w-44 text-xs"
            />
          </div>
        </div>

        <div className="flex items-center gap-2">
          <Button size="sm" variant="secondary" icon={<Download />} onClick={() => onExport("csv")}>
            {t.exportCsv}
          </Button>
          <Button size="sm" variant="secondary" icon={<Download />} onClick={() => onExport("xlsx")}>
            {t.exportXlsx}
          </Button>
        </div>
      </div>

      {/* 趋势 + 占比图 */}
      <ChartsPanel analytics={analytics} lang={lang} />

      {/* 流水表格 */}
      <div className="rounded-xl bg-surface border border-line overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-line text-xs text-fg-3 bg-surface-2/60">
                <th className="py-2.5 px-4 font-medium">{t.colTime}</th>
                <th className="py-2.5 px-3 font-medium">{t.colProvider}</th>
                <th className="py-2.5 px-3 font-medium">{t.colType}</th>
                <th className="py-2.5 px-3 font-medium">{t.colBeforeAfter}</th>
                <th className="py-2.5 px-3 font-medium text-right">{t.colRawDelta}</th>
                <th className="py-2.5 px-3 font-medium text-right">{t.colCnyDelta}</th>
                <th className="py-2.5 px-3 font-medium">{t.colTagNote}</th>
                <th className="py-2.5 px-4 font-medium text-right">{t.colAction}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line text-sm">
              {ledger.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-xs text-fg-3">
                    {t.emptyLedger}
                  </td>
                </tr>
              ) : (
                ledger.map((e) => {
                  const isEditing = editingId === e.id;
                  const typeLabel =
                    e.entry_type === "consume"
                      ? t.typeConsume
                      : e.entry_type === "topup"
                        ? t.typeTopup
                        : t.typeAdjust;
                  return (
                    <tr key={e.id} className="hover:bg-white/[0.025] transition-colors">
                      <td className="py-2.5 px-4 num text-xs text-fg-3 whitespace-nowrap">
                        {formatDateTime(e.recorded_at)}
                      </td>
                      <td className="py-2.5 px-3 font-medium text-fg whitespace-nowrap">
                        {e.provider_name}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        <span
                          className={cn(
                            "inline-block px-2 py-0.5 rounded-[5px] text-2xs border",
                            e.entry_type === "consume"
                              ? "border-danger/25 text-danger bg-danger-dim"
                              : e.entry_type === "topup"
                                ? "border-ok/25 text-ok bg-ok/10"
                                : "border-line-2 text-fg-2 bg-surface-2"
                          )}
                        >
                          {typeLabel}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 num text-xs text-fg-3 whitespace-nowrap">
                        {formatRaw(e.raw_before, e.unit_name)} → {formatRaw(e.raw_after, e.unit_name)}
                      </td>
                      <td className="py-2.5 px-3 text-right num text-xs text-fg-2 whitespace-nowrap">
                        {e.raw_delta >= 0 ? "+" : ""}
                        {e.raw_delta.toFixed(2)} {e.unit_name}
                      </td>
                      <td
                        className={cn(
                          "py-2.5 px-3 text-right num font-semibold whitespace-nowrap",
                          e.cny_delta < 0
                            ? "text-danger"
                            : e.cny_delta > 0
                              ? "text-ok"
                              : "text-fg-2"
                        )}
                      >
                        {e.cny_delta >= 0 ? "+" : "-"}¥{Math.abs(e.cny_delta).toFixed(2)}
                      </td>
                      <td className="py-2.5 px-3 max-w-[260px]">
                        {isEditing ? (
                          <div className="flex items-center gap-1.5">
                            <Input
                              value={draftTag}
                              onChange={(ev) => setDraftTag(ev.target.value)}
                              placeholder={t.tagLabel}
                              className="h-7 text-xs w-24"
                              autoFocus
                              onKeyDown={(ev) => {
                                if (ev.key === "Enter") commitEdit(e);
                                if (ev.key === "Escape") setEditingId(null);
                              }}
                            />
                            <Input
                              value={draftNote}
                              onChange={(ev) => setDraftNote(ev.target.value)}
                              placeholder={t.noteLabel}
                              className="h-7 text-xs flex-1 min-w-[100px]"
                              onKeyDown={(ev) => {
                                if (ev.key === "Enter") commitEdit(e);
                                if (ev.key === "Escape") setEditingId(null);
                              }}
                            />
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5 truncate text-xs">
                            {e.tag && (
                              <span className="px-1.5 py-0.5 rounded bg-surface-3 text-fg-2 text-2xs shrink-0">
                                {e.tag}
                              </span>
                            )}
                            <span className="text-fg-3 truncate">{e.note || (e.tag ? "" : "—")}</span>
                          </div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        {isEditing ? (
                          <div className="inline-flex items-center gap-1">
                            <IconButton
                              size="sm"
                              active
                              label={t.save}
                              disabled={savingId === e.id}
                              onClick={() => commitEdit(e)}
                            >
                              <Check />
                            </IconButton>
                            <IconButton size="sm" label={t.cancel} onClick={() => setEditingId(null)}>
                              <X />
                            </IconButton>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-0.5">
                            <IconButton size="sm" label={t.editConfig} onClick={() => startEdit(e)}>
                              <Edit3 />
                            </IconButton>
                            <IconButton
                              size="sm"
                              label={t.deleteBtn}
                              className="hover:!text-danger hover:!bg-danger-dim"
                              onClick={() => handleDelete(e)}
                            >
                              <Trash2 />
                            </IconButton>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
