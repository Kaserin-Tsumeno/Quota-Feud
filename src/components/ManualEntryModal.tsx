import React, { useState } from "react";
import { api, formatCny, formatRaw } from "../api";
import { getI18n, type Lang } from "../i18n";
import type { DashboardBundle, ProviderView } from "../types";
import { Button } from "../ui/Button";
import { Dialog } from "../ui/Dialog";
import { Field, Input, Select } from "../ui/Form";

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

  const handleSubmit = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const num = Number(newBalance);
    if (newBalance.trim() === "" || Number.isNaN(num) || num < 0) {
      setErr(lang === "en" ? "Please enter a valid non-negative number" : "请输入有效的非负数字");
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
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t.manualModalTitle} · ${provider.name}`}
      description={`${t.currentRecord}：${formatRaw(provider.latest?.raw_balance, provider.unit_name)}（${formatCny(provider.latest?.cny_balance)}）`}
      width={440}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" loading={saving} onClick={() => handleSubmit()}>
            {saving ? t.saving : t.saveAndLog}
          </Button>
        </>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        <Field label={`${t.latestBalance} (${provider.unit_name})`}>
          <Input
            type="number"
            step="any"
            mono
            value={newBalance}
            onChange={(e) => setNewBalance(e.target.value)}
            autoFocus
            required
          />
        </Field>

        <div className="grid grid-cols-2 gap-3">
          <Field label={t.ledgerType}>
            <Select
              value={entryType}
              onChange={setEntryType}
              options={[
                { value: "auto", label: t.typeAutoOpt },
                { value: "consume", label: t.typeConsume },
                { value: "topup", label: t.typeTopup },
                { value: "adjust", label: t.typeAdjust },
              ]}
            />
          </Field>
          <Field label={t.tagLabel}>
            <Input
              value={tag}
              onChange={(e) => setTag(e.target.value)}
              placeholder={t.tagPlaceholder}
            />
          </Field>
        </div>

        <Field label={t.noteLabel}>
          <Input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t.notePlaceholder}
          />
        </Field>

        {err && (
          <div className="rounded-md bg-danger-dim border border-danger/30 px-3 py-2 text-xs text-danger">
            {err}
          </div>
        )}
      </form>
    </Dialog>
  );
};
