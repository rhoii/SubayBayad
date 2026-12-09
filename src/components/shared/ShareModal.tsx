import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Download,
  ExternalLink,
  Printer,
  X,
} from 'lucide-react';
import type { ExpenseGroup } from '../../domain/types';
import { useAppState } from '../../state/AppStateContext';
import { exportGroupToJson } from '../../storage/localStore';
import { encodeSharePayload } from '../../storage/shareCodec';
import { copyToClipboard } from '../../utils/clipboard';
import { generateChatSummary } from '../../utils/textSummary';

interface ShareModalProps {
  group: ExpenseGroup;
  onClose: () => void;
}

export function ShareModal({ group, onClose }: ShareModalProps) {
  const { openSharePreview, addToast } = useAppState();
  const [copiedLink, setCopiedLink] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);
  const [includeLinkInSummary, setIncludeLinkInSummary] = useState(false);

  const encoded = useMemo(
    () => encodeSharePayload(group, undefined, { compact: true }),
    [group],
  );
  const chatSummary = useMemo(
    () => generateChatSummary(group, includeLinkInSummary ? encoded.url : undefined),
    [group, includeLinkInSummary, encoded.url],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const handleCopyLink = async () => {
    const res = await copyToClipboard(encoded.url);
    if (res.ok) {
      setCopiedLink(true);
      addToast('Link copied', 'success');
      window.setTimeout(() => setCopiedLink(false), 2000);
    } else {
      addToast('Could not copy link. Select the link field and copy manually.', 'warning');
    }
  };

  const handleCopySummary = async () => {
    const res = await copyToClipboard(chatSummary);
    if (res.ok) {
      setCopiedSummary(true);
      addToast('Summary copied', 'success');
      window.setTimeout(() => setCopiedSummary(false), 2000);
    } else {
      addToast('Could not copy summary.', 'warning');
    }
  };

  const handleExportJson = () => {
    const json = exportGroupToJson(group);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const slug = group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40) || 'subaybayad';
    a.href = url;
    a.download = `${slug}.subaybayad.json`;
    a.click();
    URL.revokeObjectURL(url);
    addToast('Exported JSON', 'success');
  };

  return (
    <div
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-xl border border-slate-200 bg-white shadow-2xl sm:rounded-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
          <h2
            id="share-modal-title"
            className="text-sm font-bold text-slate-900"
          >
            Share {group.name}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Share Link */}
          <div className="space-y-2">
            <label
              htmlFor="share-url-input"
              className="block text-xs font-medium text-slate-700"
            >
              Share link
            </label>
            <div className="flex gap-2">
              <input
                id="share-url-input"
                type="text"
                readOnly
                value={encoded.url}
                onFocus={(e) => e.currentTarget.select()}
                className="h-9 min-w-0 flex-1 truncate rounded-lg border border-slate-300 bg-slate-50 px-3 font-mono text-xs text-slate-600"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg bg-emerald-600 px-3.5 text-xs font-semibold text-white transition hover:bg-emerald-700"
              >
                {copiedLink ? (
                  <>
                    <Check className="h-3.5 w-3.5" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                    Copy link
                  </>
                )}
              </button>
            </div>

            {encoded.isLong && (
              <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <div className="flex-1">
                  <p>
                    This link is long ({encoded.charLength.toLocaleString()} chars) and may be
                    cut off in some chat apps. Export JSON instead if needed.
                  </p>
                  <button
                    type="button"
                    onClick={handleExportJson}
                    className="mt-1.5 inline-flex items-center gap-1 font-semibold underline"
                  >
                    <Download className="h-3 w-3" aria-hidden="true" />
                    Export JSON
                  </button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  openSharePreview(encoded.token);
                }}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Preview shared view
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print
              </button>
            </div>
          </div>

          {/* Text Summary */}
          <div className="space-y-2 border-t border-slate-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="chat-summary-text"
                className="text-xs font-medium text-slate-700"
              >
                Text summary
              </label>
              <div className="flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-slate-600">
                  <input
                    type="checkbox"
                    checked={includeLinkInSummary}
                    onChange={(e) => setIncludeLinkInSummary(e.target.checked)}
                    className="h-3.5 w-3.5 rounded border-slate-400 accent-emerald-600 focus:ring-emerald-500"
                  />
                  Include link
                </label>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="inline-flex h-7 items-center gap-1 rounded-md border border-slate-300 bg-white px-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
                >
                  {copiedSummary ? (
                    <>
                      <Check className="h-3 w-3" aria-hidden="true" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      Copy text
                    </>
                  )}
                </button>
              </div>
            </div>
            <textarea
              id="chat-summary-text"
              readOnly
              rows={7}
              value={chatSummary}
              className="w-full rounded-lg border border-slate-300 bg-slate-50 p-3 font-mono text-xs text-slate-800"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
