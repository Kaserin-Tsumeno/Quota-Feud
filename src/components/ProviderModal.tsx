import React, { useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Calculator,
  CheckCircle2,
  FlaskConical,
  Image as ImageIcon,
  KeyRound,
  Layers,
  Plus,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { api, formatCny, formatRaw } from "../api";
import { getI18n, type Lang } from "../i18n";
import type {
  AdapterSchema,
  DashboardBundle,
  FormulaPreviewResult,
  ProviderInput,
  ProviderNode,
  ProviderView,
  TestConnectionResult,
} from "../types";
import { Button, IconButton } from "../ui/Button";
import { cn } from "../ui/cn";
import { Drawer } from "../ui/Dialog";
import { Field, Input, Select, SettingRow, Switch, Textarea } from "../ui/Form";
import { IconManager, type PendingIconAction } from "./site/IconManager";
import { reloadSiteIcon } from "./site/SiteBadge";

type SectionKey = "basic" | "auth" | "billing" | "network" | "icon";

interface Props {
  schemas: AdapterSchema[];
  editing: ProviderView | null;
  existingIds: string[];
  defaultProxyUrl: string;
  lang?: Lang;
  initialSection?: SectionKey;
  onClose: () => void;
  onSaved: (bundle: DashboardBundle) => void;
}

function buildInitialNodes(
  editing: ProviderView | null,
  fallbackSchema?: AdapterSchema
): ProviderNode[] {
  const rawNodes = editing?.adapter_config?.nodes;
  if (Array.isArray(rawNodes) && rawNodes.length > 0) {
    const parsed = rawNodes
      .filter((x): x is Record<string, unknown> => Boolean(x && typeof x === "object"))
      .map((x) => ({
        label: String(x.label ?? ""),
        url: String(x.url ?? ""),
        proxy_mode: String(x.proxy_mode ?? "inherit"),
        proxy_url: String(x.proxy_url ?? ""),
        enabled: x.enabled !== false,
      }));
    if (parsed.length > 0) return parsed;
  }
  const base = editing?.base_url ?? fallbackSchema?.default_base_url ?? "";
  const fbs = editing?.fallback_urls ?? fallbackSchema?.default_fallback_urls ?? [];
  const list: ProviderNode[] = [];
  if (base.trim()) {
    list.push({ label: "", url: base.trim(), proxy_mode: "inherit", proxy_url: "", enabled: true });
  }
  for (const fb of fbs) {
    if (fb.trim()) {
      list.push({ label: "", url: fb.trim(), proxy_mode: "inherit", proxy_url: "", enabled: true });
    }
  }
  return list.length > 0
    ? list
    : [{ label: "", url: "", proxy_mode: "inherit", proxy_url: "", enabled: true }];
}

export const ProviderModal: React.FC<Props> = ({
  schemas,
  editing,
  existingIds,
  defaultProxyUrl,
  lang = "zh",
  initialSection = "basic",
  onClose,
  onSaved,
}) => {
  const t = getI18n(lang);
  const [section, setSection] = useState<SectionKey>(initialSection);

  const initialSchema =
    schemas.find((s) => s.adapter_type === (editing?.adapter_type || "oneapi_newapi")) ||
    schemas[0];

  const [adapterType, setAdapterType] = useState(
    editing?.adapter_type || initialSchema?.adapter_type || "oneapi_newapi"
  );
  const [name, setName] = useState(editing?.name || "");
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [nodes, setNodes] = useState<ProviderNode[]>(() =>
    buildInitialNodes(editing, initialSchema)
  );
  const [manualSiteUrl, setManualSiteUrl] = useState(
    editing?.base_url ?? initialSchema?.default_base_url ?? ""
  );
  const [authMode, setAuthMode] = useState(
    editing?.auth_mode || initialSchema?.default_auth_mode || "dpapi"
  );
  const [authEnvVar, setAuthEnvVar] = useState(
    editing?.auth_env_var ?? initialSchema?.default_env_var ?? ""
  );
  const [authSecretPlain, setAuthSecretPlain] = useState("");
  const [proxyMode, setProxyMode] = useState(
    editing?.proxy_mode || initialSchema?.default_proxy_mode || "direct"
  );
  const [proxyUrl, setProxyUrl] = useState(editing?.proxy_url || defaultProxyUrl || "");
  const [unitName, setUnitName] = useState(
    editing?.unit_name || initialSchema?.default_unit_name || "USD"
  );
  const [conversionMode, setConversionMode] = useState(
    editing?.conversion_mode || initialSchema?.default_conversion_mode || "usd_live_discount"
  );
  const [conversionFactor, setConversionFactor] = useState(
    String(editing?.conversion_factor ?? initialSchema?.default_conversion_factor ?? 1)
  );
  const [alertCny, setAlertCny] = useState(
    editing?.alert_threshold_cny !== null && editing?.alert_threshold_cny !== undefined
      ? String(editing.alert_threshold_cny)
      : ""
  );
  const [alertRaw, setAlertRaw] = useState(
    editing?.alert_threshold_raw !== null && editing?.alert_threshold_raw !== undefined
      ? String(editing.alert_threshold_raw)
      : ""
  );
  const [adapterConfig, setAdapterConfig] = useState<Record<string, unknown>>(
    editing?.adapter_config ?? {}
  );
  const [extraSecrets, setExtraSecrets] = useState<Record<string, string>>({});
  const [pendingIcon, setPendingIcon] = useState<PendingIconAction | null>(null);

  const billingAlgo = String(adapterConfig.billing_algo || "balance");
  const cycleType = String(adapterConfig.cycle_type || "monthly_day");
  const cycleDay = String(adapterConfig.cycle_day ?? 2);
  const cycleQuotaRaw =
    adapterConfig.cycle_quota_raw !== undefined && adapterConfig.cycle_quota_raw !== null
      ? String(adapterConfig.cycle_quota_raw)
      : "";
  const cycleRollover = String(adapterConfig.cycle_rollover || "reset");
  const cycleAnchorDate = String(
    adapterConfig.cycle_anchor_date || new Date().toISOString().slice(0, 10)
  );
  const gaugeFull =
    adapterConfig.gauge_full !== undefined && adapterConfig.gauge_full !== null
      ? String(adapterConfig.gauge_full)
      : "";
  const conversionFormula = String(
    adapterConfig.conversion_formula ?? "raw * usd_cny * factor"
  );

  const setCfg = (patch: Record<string, unknown>) =>
    setAdapterConfig((prev) => ({ ...prev, ...patch }));

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [sampleRaw, setSampleRaw] = useState("100");
  const [formulaPreview, setFormulaPreview] = useState<FormulaPreviewResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const activeSchema = useMemo(
    () => schemas.find((s) => s.adapter_type === adapterType) || schemas[0],
    [schemas, adapterType]
  );

  const handleFormulaPreview = async () => {
    const res = await api.previewFormula(
      conversionFormula,
      Number(sampleRaw) || 0,
      Number(conversionFactor) || 1.0
    );
    setFormulaPreview(res);
  };

  const handleTemplateChange = (nextType: string) => {
    setAdapterType(nextType);
    setTestResult(null);
    if (editing) return;
    const sc = schemas.find((s) => s.adapter_type === nextType);
    if (!sc) return;
    setNodes(buildInitialNodes(null, sc));
    setManualSiteUrl(sc.default_base_url);
    setAuthMode(sc.default_auth_mode);
    setAuthEnvVar(sc.default_env_var);
    setProxyMode(sc.default_proxy_mode);
    setUnitName(sc.default_unit_name);
    setConversionMode(sc.default_conversion_mode);
    setConversionFactor(String(sc.default_conversion_factor));
    const defaults: Record<string, unknown> = {};
    sc.fields.forEach((f) => {
      if (!f.is_secret) defaults[f.key] = f.default_value;
    });
    setAdapterConfig(defaults);
    setExtraSecrets({});
  };

  const updateNode = (idx: number, patch: Partial<ProviderNode>) => {
    setNodes((prev) => prev.map((n, i) => (i === idx ? { ...n, ...patch } : n)));
  };

  const moveNode = (idx: number, delta: -1 | 1) => {
    setNodes((prev) => {
      const nextIdx = idx + delta;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const removeNode = (idx: number) => {
    setNodes((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== idx)));
  };

  const addNode = () => {
    setNodes((prev) => [
      ...prev,
      { label: "", url: "", proxy_mode: "inherit", proxy_url: "", enabled: true },
    ]);
  };

  const buildPayload = (): ProviderInput => {
    const cleanExtra: Record<string, string> = {};
    Object.entries(extraSecrets).forEach(([k, v]) => {
      if (v.trim()) cleanExtra[k] = v.trim();
    });

    const isManual = adapterType === "manual_external";
    const cleanedNodes: ProviderNode[] = nodes
      .map((n) => ({
        label: n.label.trim(),
        url: n.url.trim(),
        proxy_mode: n.proxy_mode || "inherit",
        proxy_url: n.proxy_url.trim(),
        enabled: n.enabled,
      }))
      .filter((n) => n.url.length > 0);
    const activeNodeUrls = cleanedNodes.filter((n) => n.enabled).map((n) => n.url);
    const primaryUrl = isManual
      ? manualSiteUrl.trim()
      : activeNodeUrls[0] ?? cleanedNodes[0]?.url ?? "";
    const fallbackList = isManual
      ? []
      : (activeNodeUrls.length > 0 ? activeNodeUrls : cleanedNodes.map((n) => n.url)).slice(1);

    const nextConfig: Record<string, unknown> = { ...adapterConfig };
    if (isManual) {
      delete nextConfig.nodes;
    } else {
      nextConfig.nodes = cleanedNodes;
    }

    return {
      id: editing?.id ?? null,
      name: name.trim() || activeSchema?.display_name || "未命名站点",
      adapter_type: adapterType,
      enabled,
      sort_order: editing?.sort_order ?? null,
      base_url: primaryUrl,
      fallback_urls: fallbackList,
      auth_mode: authMode,
      auth_env_var: authEnvVar.trim(),
      auth_secret_plain: authSecretPlain.trim() || null,
      extra_secrets_plain: Object.keys(cleanExtra).length > 0 ? cleanExtra : null,
      adapter_config: nextConfig,
      proxy_mode: proxyMode,
      proxy_url: proxyUrl.trim() || defaultProxyUrl,
      unit_name: unitName.trim() || "CNY",
      conversion_mode: conversionMode,
      conversion_factor: Number(conversionFactor) || 1.0,
      alert_threshold_cny: alertCny.trim() === "" ? null : Number(alertCny),
      alert_threshold_raw: alertRaw.trim() === "" ? null : Number(alertRaw),
      alert_cooldown_min: editing?.alert_cooldown_min ?? 360,
    };
  };

  const handleTest = async () => {
    setTesting(true);
    setErr("");
    setTestResult(null);
    try {
      const res = await api.testProvider(buildPayload());
      setTestResult(res);
    } catch (e) {
      setErr(String(e));
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    setErr("");
    try {
      const updated = await api.saveProvider(buildPayload());
      // 若新建站点时预先选好了图标，保存后自动绑定
      if (!editing && pendingIcon) {
        const before = new Set(existingIds);
        const created = updated.providers.find((p) => !before.has(p.id));
        if (created) {
          try {
            if (pendingIcon.kind === "data") {
              await api.setProviderCustomIcon(created.id, pendingIcon.value);
            } else {
              await api.setProviderIconFromUrl(created.id, pendingIcon.value);
            }
            await reloadSiteIcon(created.id, false);
          } catch {
            // 图标设置失败不阻塞站点保存
          }
        }
      }
      onSaved(updated);
    } catch (error) {
      setErr(String(error));
    } finally {
      setSaving(false);
    }
  };

  const sections: { key: SectionKey; label: string; icon: React.ReactNode }[] = [
    { key: "basic", label: t.secBasic, icon: <Layers className="w-4 h-4" /> },
    { key: "auth", label: t.secAuth, icon: <KeyRound className="w-4 h-4" /> },
    { key: "billing", label: t.secBilling, icon: <Calculator className="w-4 h-4" /> },
    { key: "network", label: t.secNetwork, icon: <Bell className="w-4 h-4" /> },
    { key: "icon", label: t.secIcon, icon: <ImageIcon className="w-4 h-4" /> },
  ];

  const factorLabel =
    conversionMode === "divide_by"
      ? t.factorDivisor
      : conversionMode === "multiply_fixed"
        ? t.factorRate
        : conversionMode === "custom_formula"
          ? t.factorFormula
          : conversionMode === "points_only" || conversionMode === "native_cny"
            ? t.factorNA
            : t.factorDiscount;

  return (
    <Drawer
      open
      onOpenChange={(o) => !o && onClose()}
      width={720}
      title={editing ? `${t.editProviderTitle} · ${editing.name}` : t.addProviderTitle}
      description={activeSchema?.description}
      footer={
        <>
          <Button variant="secondary" icon={<FlaskConical />} loading={testing} onClick={handleTest}>
            {testing ? t.testing : t.testConn}
          </Button>
          <div className="flex-1" />
          <Button variant="ghost" onClick={onClose}>
            {t.cancel}
          </Button>
          <Button variant="primary" loading={saving} onClick={handleSave}>
            {saving ? t.savingRefresh : t.saveConfig}
          </Button>
        </>
      }
    >
      <div className="flex-1 min-h-0 flex">
        {/* 左侧分区导航 */}
        <aside className="w-[164px] shrink-0 border-r border-line p-2.5 space-y-0.5 bg-bg/50">
          {sections.map((s) => (
            <button
              key={s.key}
              type="button"
              onClick={() => setSection(s.key)}
              className={cn(
                "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-sm transition-colors",
                section === s.key
                  ? "bg-surface-3 text-fg [&_svg]:text-amber"
                  : "text-fg-2 hover:bg-white/[0.04] hover:text-fg"
              )}
            >
              {s.icon}
              <span className="truncate">{s.label}</span>
            </button>
          ))}
        </aside>

        {/* 右侧表单区 */}
        <div className="flex-1 min-w-0 flex flex-col">
          <div className="flex-1 overflow-y-auto p-5 space-y-5">
            {section === "basic" && (
              <div className="space-y-4">
                <Field label={t.templateLabel}>
                  <Select
                    value={adapterType}
                    disabled={Boolean(editing)}
                    onChange={handleTemplateChange}
                    options={schemas.map((s) => ({
                      value: s.adapter_type,
                      label: s.display_name,
                    }))}
                  />
                </Field>

                <Field label={t.displayName}>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={lang === "zh" ? "例如：星河中转 / Nova API" : "e.g. Nova API"}
                    required
                  />
                </Field>

                <div className="rounded-lg border border-line bg-bg px-3.5">
                  <SettingRow title={t.enableSiteLabel}>
                    <Switch checked={enabled} onChange={setEnabled} />
                  </SettingRow>
                </div>
              </div>
            )}

            {section === "auth" && (
              <div className="space-y-4">
                {adapterType === "manual_external" ? (
                  <Field label={t.manualSiteUrlLabel}>
                    <Input
                      mono
                      value={manualSiteUrl}
                      onChange={(e) => setManualSiteUrl(e.target.value)}
                      placeholder="https://example.com"
                    />
                  </Field>
                ) : (
                  <div className="space-y-2.5">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="text-xs font-medium text-fg-2">{t.nodesTitle}</div>
                        <div className="text-2xs text-fg-3 mt-0.5">{t.nodesHint}</div>
                      </div>
                      <Button size="sm" variant="secondary" icon={<Plus />} onClick={addNode}>
                        {t.addNode}
                      </Button>
                    </div>

                    <div className="space-y-2">
                      {nodes.map((node, idx) => (
                        <div
                          key={idx}
                          className={cn(
                            "rounded-lg border border-line bg-bg p-3 space-y-2 transition-opacity",
                            !node.enabled && "opacity-55"
                          )}
                        >
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                "text-2xs px-1.5 py-0.5 rounded border shrink-0 num",
                                idx === 0
                                  ? "border-amber/35 bg-amber-dim text-amber"
                                  : "border-line-2 text-fg-3"
                              )}
                            >
                              #{idx + 1} {idx === 0 ? t.nodePrimaryTag : t.nodeBackupTag}
                            </span>
                            <Input
                              value={node.label}
                              onChange={(e) => updateNode(idx, { label: e.target.value })}
                              placeholder={t.nodeLabelPlaceholder}
                              className="h-7 text-xs flex-1 min-w-0"
                            />
                            <Switch
                              checked={node.enabled}
                              onChange={(v) => updateNode(idx, { enabled: v })}
                            />
                            <div className="flex items-center gap-0.5 shrink-0">
                              <IconButton
                                size="sm"
                                label="↑"
                                disabled={idx === 0}
                                onClick={() => moveNode(idx, -1)}
                              >
                                <ArrowUp />
                              </IconButton>
                              <IconButton
                                size="sm"
                                label="↓"
                                disabled={idx === nodes.length - 1}
                                onClick={() => moveNode(idx, 1)}
                              >
                                <ArrowDown />
                              </IconButton>
                              <IconButton
                                size="sm"
                                label={t.deleteBtn}
                                disabled={nodes.length <= 1}
                                className="hover:!text-danger hover:!bg-danger-dim"
                                onClick={() => removeNode(idx)}
                              >
                                <Trash2 />
                              </IconButton>
                            </div>
                          </div>

                          <div className="flex items-center gap-2">
                            <Input
                              mono
                              value={node.url}
                              onChange={(e) => updateNode(idx, { url: e.target.value })}
                              placeholder={t.nodeUrlPlaceholder}
                              className="flex-1 min-w-0"
                            />
                            <Select
                              className="w-[126px] shrink-0"
                              value={node.proxy_mode}
                              onChange={(v) => updateNode(idx, { proxy_mode: v })}
                              options={[
                                { value: "inherit", label: t.proxyInheritOpt },
                                { value: "direct", label: t.direct },
                                { value: "system", label: t.systemProxy },
                                { value: "custom", label: t.customProxy },
                              ]}
                            />
                          </div>

                          {node.proxy_mode === "custom" && (
                            <Input
                              mono
                              value={node.proxy_url}
                              onChange={(e) => updateNode(idx, { proxy_url: e.target.value })}
                              placeholder={defaultProxyUrl || "http://127.0.0.1:7890"}
                              className="h-7 text-xs"
                            />
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                <div className="rounded-lg border border-line bg-bg p-3.5 space-y-3.5">
                  <div className="flex items-start gap-2 text-xs text-fg-2">
                    <ShieldCheck className="w-4 h-4 text-amber shrink-0 mt-0.5" />
                    <span className="leading-relaxed">{t.securityBanner}</span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <Field label={t.authModeLabel}>
                      <Select
                        value={authMode}
                        onChange={setAuthMode}
                        options={[
                          { value: "env", label: t.authEnvOpt },
                          { value: "dpapi", label: t.authDpapiOpt },
                          { value: "none", label: t.authNoneOpt },
                        ]}
                      />
                    </Field>

                    {authMode === "env" && (
                      <Field label={t.envVarLabel}>
                        <Input
                          mono
                          value={authEnvVar}
                          onChange={(e) => setAuthEnvVar(e.target.value)}
                          placeholder="MY_API_KEY"
                        />
                      </Field>
                    )}

                    {authMode === "dpapi" && (
                      <Field
                        label={
                          editing?.has_saved_secret
                            ? `API Key（${t.secretSavedHint}）`
                            : "API Key"
                        }
                      >
                        <Input
                          type="password"
                          mono
                          value={authSecretPlain}
                          onChange={(e) => setAuthSecretPlain(e.target.value)}
                          placeholder={
                            editing?.has_saved_secret ? "••••••••••••••••" : t.secretPlaceholder
                          }
                        />
                      </Field>
                    )}
                  </div>
                </div>

                {activeSchema && activeSchema.fields.length > 0 && (
                  <div className="rounded-lg border border-line bg-bg p-3.5 space-y-3">
                    <div className="text-xs font-medium text-fg-2">{t.adapterParams}</div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {activeSchema.fields.map((field) => {
                        const val = field.is_secret
                          ? extraSecrets[field.key] ?? ""
                          : adapterConfig[field.key] ?? field.default_value ?? "";
                        return (
                          <Field
                            key={field.key}
                            label={field.label}
                            help={field.help || undefined}
                            className={field.field_type === "textarea" ? "sm:col-span-2" : undefined}
                          >
                            {field.field_type === "select" ? (
                              <Select
                                value={String(val)}
                                onChange={(v) => setCfg({ [field.key]: v })}
                                options={field.options.map((opt) => ({
                                  value: opt.value,
                                  label: opt.label,
                                }))}
                              />
                            ) : field.field_type === "textarea" ? (
                              <Textarea
                                rows={2}
                                mono
                                value={String(val)}
                                placeholder={field.placeholder}
                                onChange={(e) => setCfg({ [field.key]: e.target.value })}
                              />
                            ) : (
                              <Input
                                type={
                                  field.is_secret
                                    ? "password"
                                    : field.field_type === "number"
                                      ? "number"
                                      : "text"
                                }
                                step="any"
                                mono
                                value={String(val)}
                                placeholder={
                                  field.is_secret && editing?.has_extra_secrets
                                    ? t.secretSavedHint
                                    : field.placeholder
                                }
                                onChange={(e) => {
                                  const nextVal = e.target.value;
                                  if (field.is_secret) {
                                    setExtraSecrets((prev) => ({
                                      ...prev,
                                      [field.key]: nextVal,
                                    }));
                                  } else {
                                    setCfg({
                                      [field.key]:
                                        field.field_type === "number" ? Number(nextVal) : nextVal,
                                    });
                                  }
                                }}
                              />
                            )}
                          </Field>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            )}

            {section === "billing" && (
              <div className="space-y-4">
                {/* 计费算法 */}
                <div className="space-y-2.5">
                  <div className="flex items-baseline justify-between">
                    <span className="text-xs font-medium text-fg-2">{t.algoTitle}</span>
                    <span className="text-2xs text-fg-3">{t.algoHint}</span>
                  </div>
                  <div className="grid grid-cols-2 gap-2.5">
                    <button
                      type="button"
                      onClick={() => setCfg({ billing_algo: "balance" })}
                      className={cn(
                        "rounded-lg p-3 text-left border transition-colors",
                        billingAlgo !== "periodic"
                          ? "bg-amber-dim border-amber/45 text-fg"
                          : "bg-bg border-line text-fg-2 hover:border-line-2"
                      )}
                    >
                      <div className="text-sm font-medium">{t.algoBalanceTitle}</div>
                      <div className="text-2xs text-fg-3 mt-0.5 leading-relaxed">
                        {t.algoBalanceDesc}
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setCfg({
                          billing_algo: "periodic",
                          cycle_type: adapterConfig.cycle_type || "monthly_day",
                          cycle_day: adapterConfig.cycle_day ?? 2,
                          cycle_rollover: adapterConfig.cycle_rollover || "reset",
                        })
                      }
                      className={cn(
                        "rounded-lg p-3 text-left border transition-colors",
                        billingAlgo === "periodic"
                          ? "bg-amber-dim border-amber/45 text-fg"
                          : "bg-bg border-line text-fg-2 hover:border-line-2"
                      )}
                    >
                      <div className="text-sm font-medium">{t.algoPeriodicTitle}</div>
                      <div className="text-2xs text-fg-3 mt-0.5 leading-relaxed">
                        {t.algoPeriodicDesc}
                      </div>
                    </button>
                  </div>

                  {billingAlgo === "periodic" && (
                    <div className="rounded-lg border border-line bg-bg p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <Field label={t.cycleTypeLabel}>
                        <Select
                          value={cycleType}
                          onChange={(v) => setCfg({ cycle_type: v })}
                          options={[
                            { value: "monthly_day", label: t.cycleMonthlyDay },
                            { value: "calendar_month", label: t.cycleCalendarMonth },
                            { value: "daily", label: t.cycleDaily },
                            { value: "weekly", label: t.cycleWeekly },
                            { value: "interval_days", label: t.cycleInterval },
                          ]}
                        />
                      </Field>

                      {(cycleType === "monthly_day" ||
                        cycleType === "weekly" ||
                        cycleType === "interval_days") && (
                        <Field
                          label={
                            cycleType === "monthly_day"
                              ? t.cycleDayMonthly
                              : cycleType === "weekly"
                                ? t.cycleDayWeekly
                                : t.cycleDayInterval
                          }
                        >
                          <Input
                            type="number"
                            mono
                            min={1}
                            max={cycleType === "monthly_day" ? 31 : cycleType === "weekly" ? 7 : 365}
                            value={cycleDay}
                            onChange={(e) =>
                              setCfg({ cycle_day: Math.max(1, Number(e.target.value) || 1) })
                            }
                          />
                        </Field>
                      )}

                      <Field label={`${t.cycleQuotaLabel} (${unitName})`}>
                        <Input
                          type="number"
                          step="any"
                          mono
                          value={cycleQuotaRaw}
                          placeholder="200000"
                          onChange={(e) =>
                            setCfg({
                              cycle_quota_raw:
                                e.target.value.trim() === "" ? null : Number(e.target.value),
                            })
                          }
                        />
                      </Field>

                      <Field label={t.cycleRolloverLabel}>
                        <Select
                          value={cycleRollover}
                          onChange={(v) => setCfg({ cycle_rollover: v })}
                          options={[
                            { value: "reset", label: t.rolloverReset },
                            { value: "accumulate", label: t.rolloverAcc },
                          ]}
                        />
                      </Field>

                      {cycleType === "interval_days" && (
                        <Field label={t.cycleAnchorLabel} className="sm:col-span-2">
                          <Input
                            type="date"
                            mono
                            value={cycleAnchorDate}
                            onChange={(e) => setCfg({ cycle_anchor_date: e.target.value })}
                          />
                        </Field>
                      )}
                    </div>
                  )}
                </div>

                {/* 单位与换算 */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <Field label={t.unitLabel}>
                    <Input
                      mono
                      value={unitName}
                      onChange={(e) => setUnitName(e.target.value)}
                      placeholder="pts / USD / CNY"
                    />
                  </Field>
                  <Field label={t.convRuleLabel}>
                    <Select
                      value={conversionMode}
                      onChange={setConversionMode}
                      options={[
                        { value: "native_cny", label: t.convNative },
                        { value: "divide_by", label: t.convDivide },
                        { value: "multiply_fixed", label: t.convFixed },
                        { value: "usd_live_discount", label: t.convLive },
                        { value: "custom_formula", label: t.convFormula },
                        { value: "points_only", label: t.convPointsOnly },
                      ]}
                    />
                  </Field>
                  <Field label={factorLabel}>
                    <Input
                      type="number"
                      step="any"
                      mono
                      disabled={
                        conversionMode === "native_cny" || conversionMode === "points_only"
                      }
                      value={conversionFactor}
                      onChange={(e) => setConversionFactor(e.target.value)}
                    />
                  </Field>
                </div>

                {conversionMode === "custom_formula" && (
                  <div className="rounded-lg border border-amber/25 bg-amber-dim/40 p-3.5 space-y-3">
                    <Field label={t.formulaExprLabel} help={t.formulaHelp}>
                      <Input
                        mono
                        value={conversionFormula}
                        onChange={(e) => {
                          setCfg({ conversion_formula: e.target.value });
                          setFormulaPreview(null);
                        }}
                        placeholder="raw <= 100 ? raw * 2 : 200 + (raw - 100) * 1.5"
                      />
                    </Field>
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs text-fg-2">{t.formulaSampleLabel}:</span>
                      <Input
                        type="number"
                        step="any"
                        mono
                        value={sampleRaw}
                        onChange={(e) => setSampleRaw(e.target.value)}
                        className="w-28 h-7 text-xs"
                      />
                      <Button size="sm" variant="secondary" onClick={handleFormulaPreview}>
                        {t.formulaTestBtn}
                      </Button>
                      {formulaPreview && (
                        <span
                          className={cn(
                            "text-xs num",
                            formulaPreview.ok ? "text-amber" : "text-danger"
                          )}
                        >
                          {formulaPreview.ok
                            ? `= ¥${formulaPreview.cny?.toFixed(4)} (usd_cny=${formulaPreview.usd_cny.toFixed(3)})`
                            : formulaPreview.error}
                        </span>
                      )}
                    </div>
                  </div>
                )}

                {/* 电量条满格金额（家主确认：由用户在站点配置里自填） */}
                <div className="rounded-lg border border-line bg-bg p-3.5">
                  <Field
                    label={`${t.gaugeFullLabel} (${conversionMode === "points_only" ? unitName : "¥"})`}
                    help={t.gaugeFullHelp}
                  >
                    <Input
                      type="number"
                      step="any"
                      mono
                      value={gaugeFull}
                      placeholder={conversionMode === "points_only" ? "10000" : "500"}
                      onChange={(e) =>
                        setCfg({
                          gauge_full:
                            e.target.value.trim() === "" ? null : Number(e.target.value),
                        })
                      }
                    />
                  </Field>
                </div>
              </div>
            )}

            {section === "network" && (
              <div className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label={t.proxyPolicyLabel}>
                    <Select
                      value={proxyMode}
                      onChange={setProxyMode}
                      options={[
                        { value: "direct", label: t.proxyDirectOpt },
                        { value: "system", label: t.proxySystemOpt },
                        { value: "custom", label: t.proxyCustomOpt },
                      ]}
                    />
                  </Field>
                  <Field label={t.customProxyLabel}>
                    <Input
                      mono
                      disabled={proxyMode !== "custom"}
                      value={proxyUrl}
                      onChange={(e) => setProxyUrl(e.target.value)}
                      placeholder="http://127.0.0.1:7890"
                    />
                  </Field>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label={t.alertCnyLabel}>
                    <Input
                      type="number"
                      step="any"
                      mono
                      value={alertCny}
                      onChange={(e) => setAlertCny(e.target.value)}
                      placeholder="30"
                    />
                  </Field>
                  <Field label={`${t.alertRawLabel} (${unitName})`}>
                    <Input
                      type="number"
                      step="any"
                      mono
                      value={alertRaw}
                      onChange={(e) => setAlertRaw(e.target.value)}
                      placeholder="100000"
                    />
                  </Field>
                </div>
              </div>
            )}

            {section === "icon" && (
              <IconManager
                providerId={editing?.id ?? null}
                name={name}
                lang={lang}
                pending={pendingIcon}
                onPendingChange={setPendingIcon}
              />
            )}
          </div>

          {/* 底部状态条：测试结果与错误 */}
          {(testResult || err) && (
            <div className="px-5 py-2.5 border-t border-line bg-bg/80 space-y-2">
              {testResult && (
                <div
                  className={cn(
                    "rounded-lg px-3 py-2 border text-xs",
                    testResult.ok
                      ? "bg-amber-dim border-amber/30 text-fg"
                      : "bg-danger-dim border-danger/30 text-danger"
                  )}
                >
                  <div className="flex items-center gap-2 font-medium">
                    {testResult.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-amber shrink-0" />
                    ) : (
                      <XCircle className="w-4 h-4 text-danger shrink-0" />
                    )}
                    <span className="truncate">{testResult.message}</span>
                    {testResult.latency_ms > 0 && (
                      <span className="ml-auto num text-fg-3 shrink-0">
                        {testResult.latency_ms} ms
                      </span>
                    )}
                  </div>
                  {testResult.raw_balance !== null && (
                    <div className="mt-1 num text-fg-2 flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span>
                        {formatRaw(testResult.raw_balance, testResult.unit_name)} →{" "}
                        <span className="text-fg font-semibold">
                          {formatCny(testResult.cny_balance)}
                        </span>
                      </span>
                      {typeof testResult.breakdown?.node === "string" && (
                        <span className="text-fg-3">
                          {t.hitNodeLabel}: {testResult.breakdown.node}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              )}
              {err && (
                <div className="rounded-lg px-3 py-2 bg-danger-dim border border-danger/30 text-xs text-danger break-all">
                  {err}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </Drawer>
  );
};
