import React, { useEffect, useState } from "react";
import { Check, Copy } from "lucide-react";
import { api } from "../api";
import { getI18n, type Lang } from "../i18n";
import { Button } from "../ui/Button";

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
      <div className="flex items-center justify-between gap-4">
        <div>
          <h2 className="text-sm font-semibold text-fg">{t.guideTitle}</h2>
          <p className="text-xs text-fg-3 mt-0.5">{t.guideSub}</p>
        </div>
        <Button
          size="sm"
          variant="secondary"
          icon={copied ? <Check className="text-amber" /> : <Copy />}
          onClick={copyAll}
        >
          {copied ? t.copiedGuide : t.copyGuide}
        </Button>
      </div>

      <pre className="rounded-xl bg-surface border border-line p-5 text-xs leading-relaxed text-fg-2 font-mono whitespace-pre-wrap select-text overflow-x-auto max-h-[calc(100vh-190px)] overflow-y-auto">
        {content}
      </pre>
    </div>
  );
};
