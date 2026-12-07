import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export default function CnxDisclosure({ headline, children, className = "", print = false }: {
  headline: ReactNode;
  children: ReactNode;
  className?: string;
  print?: boolean;
}) {
  return (
    <details data-print-detail={print || undefined} className={`group/disclosure border-b border-[var(--line)] ${className}`}>
      <summary className="grid min-h-11 cursor-pointer list-none grid-cols-[minmax(0,1fr)_auto] items-center gap-2 py-2 text-sm leading-snug text-[var(--ink)] [&::-webkit-details-marker]:hidden">
        <span className="min-w-0 [overflow-wrap:anywhere]">{headline}</span>
        <ChevronDown aria-hidden="true" className="h-4 w-4 text-[var(--dim)] group-open/disclosure:rotate-180 print:hidden" />
      </summary>
      <div className="pb-2">{children}</div>
    </details>
  );
}
