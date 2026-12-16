import React, { useEffect, useState } from "react";
import { BookOpen, Check, Copy } from "lucide-react";
import { api } from "../api";
import { getI18n, type Lang } from "../i18n";

interface Props {
  lang: Lang;
}

export const AgentGuideView: React.FC<Props> = ({ lang }) => {
  const t = getI18n(lang);
  const [content, setContent] = useState<string>(t.loading);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    api.readAgentGuide(lang).then(setContent).catch((e) => setContent(String(e)));
  }, [lang]);

  const copyAll = async () => {
    await navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <BookOpen className="w-4 h-4 text-cyan-400" />
          <div>
            <h2 className="text-sm font-semibold text-white">{t.guideTitle}</h2>
            <p className="text-xs text-slate-400">{t.guideSub}</p>
          </div>
        </div>
        <button
          onClick={copyAll}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-xs text-slate-200 transition"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-emerald-400" />
              {t.copiedGuide}
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              {t.copyGuide}
            </>
          )}
        </button>
      </div>

      <pre className="rounded-2xl bg-slate-950/90 border border-white/[0.08] p-5 text-xs leading-relaxed text-slate-200 font-mono whitespace-pre-wrap select-text overflow-x-auto max-h-[540px] overflow-y-auto">
        {content}
      </pre>
    </div>
  );
};
