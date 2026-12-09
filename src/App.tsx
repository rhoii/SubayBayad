import { useState } from 'react';
import { Receipt } from 'lucide-react';
import { Dashboard } from './components/classic/Dashboard';
import { GroupWorkspace } from './components/classic/GroupWorkspace';
import { SettlementsPanel } from './components/classic/SettlementsPanel';
import { ListahanNotebookPreview } from './components/notebook/ListahanNotebookPreview';
import { ShareModal } from './components/shared/ShareModal';
import { ShareView } from './components/shared/ShareView';
import { ToastContainer } from './components/shared/ToastContainer';
import { useAppState } from './state/AppStateContext';
import { AppStateProvider } from './state/AppStateProvider';

function AppShell() {
  const { activeGroup, shareToken, clearShareHash, setActiveGroupId } =
    useAppState();
  const [shareModalOpen, setShareModalOpen] = useState(false);

  const isClassicView =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('view') === 'classic';

  if (shareToken !== null) {
    return (
      <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900">
        <main className="mx-auto max-w-4xl px-4 py-5 sm:py-6">
          <ShareView token={shareToken} />
        </main>
        <ToastContainer />
      </div>
    );
  }

  if (!isClassicView) {
    return (
      <>
        <ListahanNotebookPreview />
        <ToastContainer />
      </>
    );
  }

  const handleGoHome = () => {
    clearShareHash();
    setActiveGroupId(null);
  };

  return (
    <div className="min-h-screen overflow-x-hidden bg-slate-50 text-slate-900">
      <header className="no-print sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-4xl items-center justify-between px-4">
          <button
            type="button"
            onClick={handleGoHome}
            className="flex items-center gap-2 rounded-lg text-left focus:outline-none focus:ring-2 focus:ring-emerald-600"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-slate-900 text-white">
              <Receipt className="h-4 w-4" aria-hidden="true" />
            </span>
            <h1 className="text-sm font-bold tracking-tight text-slate-900">
              SubayBayad
            </h1>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl px-4 py-5 sm:py-6">
        {shareToken !== null ? (
          <ShareView token={shareToken} />
        ) : activeGroup ? (
          <>
            <GroupWorkspace
              group={activeGroup}
              onOpenShare={() => setShareModalOpen(true)}
              settlementsSlot={<SettlementsPanel group={activeGroup} />}
            />
            {shareModalOpen && (
              <ShareModal
                group={activeGroup}
                onClose={() => setShareModalOpen(false)}
              />
            )}
          </>
        ) : (
          <Dashboard />
        )}
      </main>

      <ToastContainer />
    </div>
  );
}

export function App() {
  return (
    <AppStateProvider>
      <AppShell />
    </AppStateProvider>
  );
}
