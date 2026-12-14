import hljs from 'highlight.js/lib/core';
import cpp from 'highlight.js/lib/languages/cpp';
import { Check, Code2, Copy } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';

hljs.registerLanguage('cpp', cpp);

type Props = {
  code: string;
  /** Carries on from this code by hand: it becomes a C++ project of its own. */
  onOpenAsCpp?: () => void;
};

export function CodePanel({ code, onOpenAsCpp }: Props) {
  const [copied, setCopied] = useState(false);
  const html = useMemo(() => hljs.highlight(code, { language: 'cpp' }).value, [code]);

  async function copy() {
    await navigator.clipboard.writeText(code);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }

  return (
    <div className="relative h-full">
      <div className="absolute top-1 right-2 z-10 flex gap-0.5">
        {onOpenAsCpp && (
          <Button variant="ghost" size="sm" onClick={onOpenAsCpp} title="Copies this code into a new C++ project that you can change by hand. This blocks project stays as it is.">
            <Code2 />
            Clone as C++ project
          </Button>
        )}
        <Button variant="ghost" size="sm" onClick={copy}>
          {copied ? <Check /> : <Copy />}
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
      <pre className="code-view h-full overflow-auto px-4 pt-2 pb-4 font-mono text-xs leading-relaxed select-text">
        <code dangerouslySetInnerHTML={{ __html: html }} />
      </pre>
    </div>
  );
}
