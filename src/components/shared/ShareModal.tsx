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
import { encodeSharePayload, stripPaymentMethods } from '../../storage/shareCodec';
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
  const [includePaymentDetails, setIncludePaymentDetails] = useState(true);

  const hasPaymentDetails = useMemo(
    () => group.participants.some((p) => p.paymentMethods.length > 0),
    [group.participants],
  );
  const shareableGroup = useMemo(
    () => (includePaymentDetails ? group : stripPaymentMethods(group)),
    [group, includePaymentDetails],
  );
  const encoded = useMemo(
    () => encodeSharePayload(shareableGroup, undefined, { compact: true }),
    [shareableGroup],
  );
  const chatSummary = useMemo(
    () => generateChatSummary(shareableGroup, includeLinkInSummary ? encoded.url : undefined),
    [shareableGroup, includeLinkInSummary, encoded.url],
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
      className="no-print fixed inset-0 z-50 flex items-end justify-center bg-[#1F2433]/35 p-0 sm:items-center sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="share-modal-title"
    >
      <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-t-[6px] border border-[#D8D4C8] bg-[#FCFCFA] shadow-[0_14px_34px_rgba(31,36,51,0.22)] sm:rounded-[6px]">
        <div className="flex items-center justify-between border-b border-[#DCE5F4] px-5 py-3">
          <h2
            id="share-modal-title"
            className="font-hand text-[24px] leading-tight text-[#1F2433]"
          >
            Share {group.name}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="rounded p-1.5 text-[#62666F] transition hover:bg-[#FBF1C7]/60 hover:text-[#1F2433] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2433]"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        <div className="book-scroll flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {/* Share Link */}
          <div className="space-y-2">
            <label
              htmlFor="share-url-input"
              className="block text-[13px] font-medium text-[#1F2433]"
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
                className="h-10 min-w-0 flex-1 truncate rounded-[4px] border border-[#D8D4C8] bg-[#FAF6EE] px-3 font-mono text-xs text-[#1F2433] focus:border-[#1F2433] focus:outline-none"
              />
              <button
                type="button"
                onClick={handleCopyLink}
                className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[4px] bg-[#1F4231] px-3.5 text-[13px] font-medium text-white transition hover:bg-[#173325] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F4231] focus-visible:ring-offset-1"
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

            {hasPaymentDetails && (
              <label className="inline-flex cursor-pointer items-center gap-2 pt-0.5 text-[12px] text-[#1F2433]">
                <input
                  type="checkbox"
                  checked={includePaymentDetails}
                  onChange={(e) => setIncludePaymentDetails(e.target.checked)}
                  className="h-3.5 w-3.5 accent-[#1F4231]"
                />
                <span>Include payment details (GCash, Maya, bank)</span>
              </label>
            )}

            <p className="text-[12px] text-[#62666F]">
              Anyone with this link can view all expenses and balances in this group
              {hasPaymentDetails && includePaymentDetails
                ? ', including payment account details.'
                : hasPaymentDetails
                  ? '. Payment account details are excluded.'
                  : '.'}
            </p>

            {encoded.isLong && (
              <div className="flex items-start gap-2 rounded-[4px] border border-[#D8D4C8] bg-[#FBF1C7] p-2.5 text-xs text-[#1F2433]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#A93A32]" aria-hidden="true" />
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
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#D8D4C8] bg-[#FCFCFA] px-3 text-[13px] text-[#1F2433] hover:bg-[#FBF1C7]/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2433]"
              >
                <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                Preview shared view
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-[#D8D4C8] bg-[#FCFCFA] px-3 text-[13px] text-[#1F2433] hover:bg-[#FBF1C7]/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2433]"
              >
                <Printer className="h-3.5 w-3.5" aria-hidden="true" />
                Print
              </button>
            </div>
          </div>

          {/* Text Summary */}
          <div className="space-y-2 border-t border-[#DCE5F4] pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label
                htmlFor="chat-summary-text"
                className="text-[13px] font-medium text-[#1F2433]"
              >
                Text summary
              </label>
              <div className="flex items-center gap-3">
                <label className="inline-flex cursor-pointer items-center gap-1.5 text-[13px] text-[#62666F]">
                  <input
                    type="checkbox"
                    checked={includeLinkInSummary}
                    onChange={(e) => setIncludeLinkInSummary(e.target.checked)}
                    className="h-3.5 w-3.5 accent-[#1F4231]"
                  />
                  Include link
                </label>
                <button
                  type="button"
                  onClick={handleCopySummary}
                  className="inline-flex h-8 items-center gap-1 rounded-[4px] border border-[#D8D4C8] bg-[#FCFCFA] px-2.5 text-xs font-medium text-[#1F2433] hover:bg-[#FBF1C7]/50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#1F2433]"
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
              className="book-scroll w-full rounded-[4px] border border-[#D8D4C8] bg-[#FAF6EE] p-3 font-mono text-xs text-[#1F2433] focus:border-[#1F2433] focus:outline-none"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
