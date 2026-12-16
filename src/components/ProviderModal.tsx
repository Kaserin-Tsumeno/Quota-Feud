import React, { useMemo, useState } from "react";
import { CheckCircle2, FlaskConical, ShieldCheck, X, XCircle } from "lucide-react";
import { api, formatCny, formatRaw } from "../api";
import { getI18n, type Lang } from "../i18n";
import type {
  AdapterSchema,
  DashboardBundle,
  FormulaPreviewResult,
  ProviderInput,
  ProviderView,
  TestConnectionResult,
} from "../types";

interface Props {
  schemas: AdapterSchema[];
  editing: ProviderView | null;
  defaultProxyUrl: string;
  lang?: Lang;
  onClose: () => void;
  onSaved: (bundle: DashboardBundle) => void;
}

export const ProviderModal: React.FC<Props> = ({
  schemas,
  editing,
  defaultProxyUrl,
  lang = "zh",
  onClose,
  onSaved,
}) => {
  const t = getI18n(lang);
  const initialSchema =
    schemas.find((s) => s.adapter_type === (editing?.adapter_type || "oneapi_newapi")) ||
    schemas[0];

  const [adapterType, setAdapterType] = useState(
    editing?.adapter_type || initialSchema?.adapter_type || "oneapi_newapi"
  );
  const [name, setName] = useState(editing?.name || "");
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [baseUrl, setBaseUrl] = useState(
    editing?.base_url ?? initialSchema?.default_base_url ?? ""
  );
  const [fallbackText, setFallbackText] = useState(
    (editing?.fallback_urls ?? initialSchema?.default_fallback_urls ?? []).join("\n")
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
  const [proxyUrl, setProxyUrl] = useState(
    editing?.proxy_url || defaultProxyUrl || ""
  );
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

  // Billing algorithm fields (stored cleanly inside adapter_config)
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

  const setCfg = (patch: Record<string, unknown>) =>
    setAdapterConfig((prev) => ({ ...prev, ...patch }));

  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);
  const [sampleRaw, setSampleRaw] = useState("100");
  const [formulaPreview, setFormulaPreview] = useState<FormulaPreviewResult | null>(null);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");

  const conversionFormula = String(
    adapterConfig.conversion_formula ?? "raw * usd_cny * factor"
  );

  const handleFormulaPreview = async () => {
    const res = await api.previewFormula(
      conversionFormula,
      Number(sampleRaw) || 0,
      Number(conversionFactor) || 1.0
    );
    setFormulaPreview(res);
  };

  const activeSchema = useMemo(
    () => schemas.find((s) => s.adapter_type === adapterType) || schemas[0],
    [schemas, adapterType]
  );

  const handleTemplateChange = (nextType: string) => {
    setAdapterType(nextType);
    setTestResult(null);
    if (editing) return;
    const sc = schemas.find((s) => s.adapter_type === nextType);
    if (!sc) return;
    setBaseUrl(sc.default_base_url);
    setFallbackText(sc.default_fallback_urls.join("\n"));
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

  const buildPayload = (): ProviderInput => {
    const cleanExtra: Record<string, string> = {};
    Object.entries(extraSecrets).forEach(([k, v]) => {
      if (v.trim()) cleanExtra[k] = v.trim();
    });

    return {
      id: editing?.id ?? null,
      name: name.trim() || activeSchema?.display_name || "未命名站点",
      adapter_type: adapterType,
      enabled,
      sort_order: editing?.sort_order ?? null,
      base_url: baseUrl.trim(),
      fallback_urls: fallbackText
        .split("\n")
        .map((s) => s.trim())
        .filter(Boolean),
      auth_mode: authMode,
      auth_env_var: authEnvVar.trim(),
      auth_secret_plain: authSecretPlain.trim() || null,
      extra_secrets_plain: Object.keys(cleanExtra).length > 0 ? cleanExtra : null,
      adapter_config: adapterConfig,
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

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr("");
    try {
      const updated = await api.saveProvider(buildPayload());
      onSaved(updated);
    } catch (error) {
      setErr(String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="w-full max-w-2xl max-h-[88vh] flex flex-col rounded-2xl bg-slate-900 border border-white/10 shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-white">
              {editing ? `${t.editProviderTitle}：${editing.name}` : t.addProviderTitle}
            </h3>
            <p className="text-[11px] text-slate-400">
              {activeSchema?.description}
            </p>
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg hover:bg-white/10 text-slate-400"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Form */}
        <form onSubmit={handleSave} className="flex-1 overflow-y-auto p-5 space-y-4 text-xs">
          {/* Template & Name */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">{t.templateLabel}</label>
              <select
                value={adapterType}
                disabled={Boolean(editing)}
                onChange={(e) => handleTemplateChange(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 disabled:opacity-60 focus:outline-none focus:border-cyan-400"
              >
                {schemas.map((s) => (
                  <option key={s.adapter_type} value={s.adapter_type}>
                    {s.display_name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">{t.displayName}</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="My API Provider"
                required
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Endpoint & Fallback URLs */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">{t.baseUrlLabel}</label>
              <input
                type="text"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
                placeholder="https://api.example.com"
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">{t.fallbackLabel}</label>
              <textarea
                rows={2}
                value={fallbackText}
                onChange={(e) => setFallbackText(e.target.value)}
                placeholder="https://backup.example.com"
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {/* Auth Section */}
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5 space-y-3">
            <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
              <ShieldCheck className="w-4 h-4" />
              <span>{t.securityBanner}</span>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label className="block text-slate-300 mb-1">{t.authModeLabel}</label>
                <select
                  value={authMode}
                  onChange={(e) => setAuthMode(e.target.value)}
                  className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
                >
                  <option value="env">{t.authEnvOpt}</option>
                  <option value="dpapi">{t.authDpapiOpt}</option>
                  <option value="none">{t.authNoneOpt}</option>
                </select>
              </div>
              {authMode === "env" && (
                <div>
                  <label className="block text-slate-300 mb-1">{t.envVarLabel}</label>
                  <input
                    type="text"
                    value={authEnvVar}
                    onChange={(e) => setAuthEnvVar(e.target.value)}
                    placeholder="MY_API_KEY"
                    className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              )}
              {authMode === "dpapi" && (
                <div>
                  <label className="block text-slate-300 mb-1">
                    API Key {editing?.has_saved_secret ? "（已加密保存，留空保持不变）" : ""}
                  </label>
                  <input
                    type="password"
                    value={authSecretPlain}
                    onChange={(e) => setAuthSecretPlain(e.target.value)}
                    placeholder={
                      editing?.has_saved_secret
                        ? "••••••••••••••••"
                        : "粘贴 sk-... 密钥"
                    }
                    className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                  />
                </div>
              )}
            </div>
          </div>

          {/* Schema-driven Dynamic Adapter Fields */}
          {activeSchema && activeSchema.fields.length > 0 && (
            <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5 space-y-3">
              <div className="font-medium text-cyan-300">{t.adapterParams}</div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {activeSchema.fields.map((field) => {
                  const val = field.is_secret
                    ? extraSecrets[field.key] ?? ""
                    : adapterConfig[field.key] ?? field.default_value ?? "";
                  return (
                    <div
                      key={field.key}
                      className={field.field_type === "textarea" ? "md:col-span-2" : ""}
                    >
                      <label className="block text-slate-300 mb-1">{field.label}</label>
                      {field.field_type === "select" ? (
                        <select
                          value={String(val)}
                          onChange={(e) =>
                            setAdapterConfig((prev) => ({
                              ...prev,
                              [field.key]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
                        >
                          {field.options.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      ) : field.field_type === "textarea" ? (
                        <textarea
                          rows={2}
                          value={String(val)}
                          placeholder={field.placeholder}
                          onChange={(e) =>
                            setAdapterConfig((prev) => ({
                              ...prev,
                              [field.key]: e.target.value,
                            }))
                          }
                          className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-1.5 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                        />
                      ) : (
                        <input
                          type={
                            field.is_secret
                              ? "password"
                              : field.field_type === "number"
                                ? "number"
                                : "text"
                          }
                          step="any"
                          value={String(val)}
                          placeholder={
                            field.is_secret && editing?.has_extra_secrets
                              ? "已加密保存，留空保持不变"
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
                              setAdapterConfig((prev) => ({
                                ...prev,
                                [field.key]:
                                  field.field_type === "number"
                                    ? Number(nextVal)
                                    : nextVal,
                              }));
                            }
                          }}
                          className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                        />
                      )}
                      {field.help && (
                        <p className="text-[10px] text-slate-500 mt-1">{field.help}</p>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Billing Algorithm: Balance vs Periodic Reset */}
          <div className="rounded-xl bg-white/[0.03] border border-white/[0.06] p-3.5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-medium text-indigo-300">{t.algoTitle}</span>
              <span className="text-[10px] text-slate-400">{t.algoHint}</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => setCfg({ billing_algo: "balance" })}
                className={`rounded-xl p-2.5 text-left border transition ${
                  billingAlgo !== "periodic"
                    ? "bg-cyan-500/15 border-cyan-400/40 text-white"
                    : "bg-slate-950/60 border-white/10 text-slate-400 hover:text-slate-200"
                }`}
              >
                <div className="font-semibold text-xs">{t.algoBalanceTitle}</div>
                <div className="text-[10px] opacity-75 mt-0.5">{t.algoBalanceDesc}</div>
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
                className={`rounded-xl p-2.5 text-left border transition ${
                  billingAlgo === "periodic"
                    ? "bg-indigo-500/20 border-indigo-400/45 text-white"
                    : "bg-slate-950/60 border-white/10 text-slate-400 hover:text-slate-200"
                }`}
              >
                <div className="font-semibold text-xs">{t.algoPeriodicTitle}</div>
                <div className="text-[10px] opacity-75 mt-0.5">{t.algoPeriodicDesc}</div>
              </button>
            </div>

            {billingAlgo === "periodic" && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-slate-300 mb-1">{t.cycleTypeLabel}</label>
                  <select
                    value={cycleType}
                    onChange={(e) => setCfg({ cycle_type: e.target.value })}
                    className="w-full rounded-lg bg-slate-950 border border-white/10 px-2.5 py-2 text-slate-100 focus:outline-none focus:border-indigo-400"
                  >
                    <option value="monthly_day">{t.cycleMonthlyDay}</option>
                    <option value="calendar_month">{t.cycleCalendarMonth}</option>
                    <option value="daily">{t.cycleDaily}</option>
                    <option value="weekly">{t.cycleWeekly}</option>
                    <option value="interval_days">{t.cycleInterval}</option>
                  </select>
                </div>

                {(cycleType === "monthly_day" ||
                  cycleType === "weekly" ||
                  cycleType === "interval_days") && (
                  <div>
                    <label className="block text-slate-300 mb-1">
                      {cycleType === "monthly_day"
                        ? "每月更新日（1 – 31 号）"
                        : cycleType === "weekly"
                          ? "每周几更新（1=周一 … 7=周日）"
                          : "周期天数（每 N 天）"}
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={cycleType === "monthly_day" ? 31 : cycleType === "weekly" ? 7 : 365}
                      value={cycleDay}
                      onChange={(e) =>
                        setCfg({ cycle_day: Math.max(1, Number(e.target.value) || 1) })
                      }
                      className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-400"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-slate-300 mb-1">
                    {t.cycleQuotaLabel} ({unitName})
                  </label>
                  <input
                    type="number"
                    step="any"
                    value={cycleQuotaRaw}
                    onChange={(e) =>
                      setCfg({
                        cycle_quota_raw:
                          e.target.value.trim() === "" ? null : Number(e.target.value),
                      })
                    }
                    placeholder="例如 204505（到更新日自动重置并显示进度条）"
                    className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-400"
                  />
                </div>

                <div>
                  <label className="block text-slate-300 mb-1">{t.cycleRolloverLabel}</label>
                  <select
                    value={cycleRollover}
                    onChange={(e) => setCfg({ cycle_rollover: e.target.value })}
                    className="w-full rounded-lg bg-slate-950 border border-white/10 px-2.5 py-2 text-slate-100 focus:outline-none focus:border-indigo-400"
                  >
                    <option value="reset">{t.rolloverReset}</option>
                    <option value="accumulate">{t.rolloverAcc}</option>
                  </select>
                </div>

                {cycleType === "interval_days" && (
                  <div className="md:col-span-2">
                    <label className="block text-slate-300 mb-1">起始锚定日期 (YYYY-MM-DD)</label>
                    <input
                      type="date"
                      value={cycleAnchorDate}
                      onChange={(e) => setCfg({ cycle_anchor_date: e.target.value })}
                      className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-indigo-400"
                    />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Conversion & Proxy & Alert */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">{t.unitLabel}</label>
              <input
                type="text"
                value={unitName}
                onChange={(e) => setUnitName(e.target.value)}
                placeholder="pts / USD / CNY"
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">{t.convRuleLabel}</label>
              <select
                value={conversionMode}
                onChange={(e) => setConversionMode(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-2.5 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
              >
                <option value="native_cny">{t.convNative}</option>
                <option value="divide_by">{t.convDivide}</option>
                <option value="multiply_fixed">{t.convFixed}</option>
                <option value="usd_live_discount">{t.convLive}</option>
                <option value="custom_formula">{t.convFormula}</option>
                <option value="points_only">{t.convPointsOnly}</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">
                {conversionMode === "divide_by"
                  ? "除数 / Divisor (e.g. 1000)"
                  : conversionMode === "multiply_fixed"
                    ? "固定单价 / Rate (e.g. 2.0)"
                    : conversionMode === "custom_formula"
                      ? "公式变量 factor (可选)"
                      : conversionMode === "points_only"
                        ? "不参与换算 / N/A"
                        : "折扣系数 / Discount (e.g. 1.0)"}
              </label>
              <input
                type="number"
                step="any"
                disabled={conversionMode === "native_cny" || conversionMode === "points_only"}
                value={conversionFactor}
                onChange={(e) => setConversionFactor(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono disabled:opacity-40 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          {conversionMode === "custom_formula" && (
            <div className="rounded-xl bg-cyan-500/[0.05] border border-cyan-400/25 p-3.5 space-y-2.5">
              <div>
                <label className="block text-cyan-200 font-medium mb-1">
                  {t.formulaExprLabel}
                </label>
                <input
                  type="text"
                  value={conversionFormula}
                  onChange={(e) => {
                    setCfg({ conversion_formula: e.target.value });
                    setFormulaPreview(null);
                  }}
                  placeholder="raw <= 100 ? raw * 2 : 200 + (raw - 100) * 1.5"
                  className="w-full rounded-lg bg-slate-950 border border-white/15 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
                />
                <p className="text-[10px] text-slate-400 mt-1">{t.formulaHelp}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-[11px] text-slate-400">{t.formulaSampleLabel}:</span>
                <input
                  type="number"
                  step="any"
                  value={sampleRaw}
                  onChange={(e) => setSampleRaw(e.target.value)}
                  className="w-28 rounded-lg bg-slate-950 border border-white/10 px-2.5 py-1 text-slate-100 font-mono text-xs"
                />
                <button
                  type="button"
                  onClick={handleFormulaPreview}
                  className="px-3 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/30 text-cyan-200 text-xs font-medium transition"
                >
                  {t.formulaTestBtn}
                </button>
                {formulaPreview && (
                  <span
                    className={`text-xs font-mono ${
                      formulaPreview.ok ? "text-emerald-300" : "text-rose-300"
                    }`}
                  >
                    {formulaPreview.ok
                      ? `= ¥${formulaPreview.cny?.toFixed(4)} (usd_cny=${formulaPreview.usd_cny.toFixed(3)})`
                      : formulaPreview.error}
                  </span>
                )}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="block text-slate-300 mb-1">{t.proxyPolicyLabel}</label>
              <select
                value={proxyMode}
                onChange={(e) => setProxyMode(e.target.value)}
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 focus:outline-none focus:border-cyan-400"
              >
                <option value="direct">{t.proxyDirectOpt}</option>
                <option value="system">{t.proxySystemOpt}</option>
                <option value="custom">{t.proxyCustomOpt}</option>
              </select>
            </div>
            <div>
              <label className="block text-slate-300 mb-1">{t.customProxyLabel}</label>
              <input
                type="text"
                disabled={proxyMode !== "custom"}
                value={proxyUrl}
                onChange={(e) => setProxyUrl(e.target.value)}
                placeholder="http://127.0.0.1:7890"
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono disabled:opacity-40 focus:outline-none focus:border-cyan-400"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
            <div>
              <label className="block text-slate-300 mb-1">{t.alertCnyLabel}</label>
              <input
                type="number"
                step="any"
                value={alertCny}
                onChange={(e) => setAlertCny(e.target.value)}
                placeholder="10"
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
            <div>
              <label className="block text-slate-300 mb-1">
                {t.alertRawLabel} ({unitName})
              </label>
              <input
                type="number"
                step="any"
                value={alertRaw}
                onChange={(e) => setAlertRaw(e.target.value)}
                placeholder="100000"
                className="w-full rounded-lg bg-slate-950 border border-white/10 px-3 py-2 text-slate-100 font-mono focus:outline-none focus:border-cyan-400"
              />
            </div>
            <label className="flex items-center gap-2 py-2 cursor-pointer">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => setEnabled(e.target.checked)}
                className="rounded border-white/20 bg-slate-950 text-cyan-500"
              />
              <span className="text-slate-200">{t.enableSiteLabel}</span>
            </label>
          </div>

          {/* Test Result Box */}
          {testResult && (
            <div
              className={`rounded-xl p-3 border text-xs ${
                testResult.ok
                  ? "bg-emerald-500/10 border-emerald-400/30 text-emerald-200"
                  : "bg-rose-500/10 border-rose-400/30 text-rose-200"
              }`}
            >
              <div className="flex items-center gap-2 font-medium">
                {testResult.ok ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                ) : (
                  <XCircle className="w-4 h-4 text-rose-400" />
                )}
                <span>{testResult.message}</span>
                {testResult.latency_ms > 0 && (
                  <span className="ml-auto text-[10px] opacity-75">
                    {testResult.latency_ms} ms
                  </span>
                )}
              </div>
              {testResult.raw_balance !== null && (
                <div className="mt-1.5 font-mono text-white">
                  提取余额: {formatRaw(testResult.raw_balance, testResult.unit_name)} → 折合{" "}
                  <span className="text-emerald-300 font-bold">
                    {formatCny(testResult.cny_balance)}
                  </span>
                </div>
              )}
            </div>
          )}

          {err && (
            <div className="rounded-xl p-3 bg-rose-500/15 border border-rose-400/30 text-rose-200">
              {err}
            </div>
          )}
        </form>

        {/* Footer Actions */}
        <div className="px-5 py-3 border-t border-white/10 bg-slate-950/60 flex items-center justify-between">
          <button
            type="button"
            onClick={handleTest}
            disabled={testing}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-cyan-200 text-xs font-medium disabled:opacity-50"
          >
            <FlaskConical className="w-3.5 h-3.5" />
            {testing ? t.testing : t.testConn}
          </button>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-3.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-xs"
            >
              {t.cancel}
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="px-4 py-1.5 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-semibold text-xs disabled:opacity-50"
            >
              {saving ? t.savingRefresh : t.saveConfig}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
