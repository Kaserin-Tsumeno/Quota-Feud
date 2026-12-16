import React, { useState } from "react";
import { X } from "lucide-react";
import { api, formatCny, formatRaw } from "../api";
import { getI18n, type Lang } from "../i18n";
import type { DashboardBundle, ProviderView } from "../types";

interface Props {
  provider: ProviderView;
  lang?: Lang;
  onClose: () => void;
  onSaved: (bundle: DashboardBundle) => void;
}

export const ManualEntryModal: React.FC<Props> = ({
  provider,
  lang = "zh",
  onClose,
  onSaved,
}) => {
  const t = getI18n(lang);
  const currentRaw = provider.latest?.raw_balance ?? 0;
  const [newBalance, setNewBalance] = useState(String(currentRaw));
  const [entryType, setEntryType] = useState("auto");
  const [tag, setTag] = useState(lang === "en" ? "Manual" : "手动记账");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = Number(newBalance);
    if (Number.isNaN(num) || num < 0) {
      setErr(lang === "en" ? "Please enter a valid non-negative number" : "请输入有效的非负数字余额");
      return;
    }
    setSaving(true);
    setErr("");
    try {
      const updated = await api.submitManualBalance({
        provider_id: provider.id,
        new_raw_balance: num,
        entry_type: entryType,
        tag: tag.trim(),
        note: note.trim(),
        source: "manual",
      });
      onSaved(updated);
    } catch (error) {
      setErr(String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-2xl bg-slate-900 border border-white/10 shadow-2xl overflow-hidden">
        <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              {t.manualModalTitle} — {provider.name}
            </h3>
            <p className="text-[11px] text-slate-400">
              {t.currentRecord}: {formatRaw(provider.latest?.raw_balance, provider.unit_name)} (
              {formatCny(provider.latest?.cny_balance)})
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1 rounded-lg hover:bg-white/10 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-3 text-xs">
          <div>
            <label className="block text-slate-300 mb-1">
              {t.latestBalance} ({provider.unit_name})
            </label>
            <input
              type="number"
              step="any"
              value={newBalance}
              onChange={(e) => setNewBalance(e.target.value)}
              className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
              required
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">{t.ledgerType}</label>
              <select
                value={entryType}
                onChange={(e) => setEntryType(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-2.5 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
              >
                <option value="auto">{t.typeAutoOpt}</option>
                <option value="consume">{t.typeConsume}</option>
                <option value="topup">{t.typeTopup}</option>
                <option value="adjust">{t.typeAdjust}</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">{t.tagLabel}</label>
              <input
                type="text"
                value={tag}
                onChange={(e) => setTag(e.target.value)}
                placeholder={t.tagPlaceholder}
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div>
            <label className="block text-slate-300 mb-1">{t.noteLabel}</label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder={t.notePlaceholder}
              className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
            />
          </div>

          {err && (
            <div className="p-2 rounded-lg bg-rose-500/15 border border-rose-400/30 text-rose-300">
              {err}
            </div>
          )}

          <div className="pt-2 flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold disabled:opacity-50"
            >
              {saving ? t.saving : t.saveAndLog}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
