import React, { useCallback, useEffect, useState } from 'react';
import { api } from './api/client';
import { Sidebar, type NavTab } from './components/Sidebar';
import { ToastProvider } from './components/Toast';
import { DashboardPage } from './pages/DashboardPage';
import { KnowledgeBasePage } from './pages/KnowledgeBasePage';
import { ChatPage } from './pages/ChatPage';
import { WorkflowPage } from './pages/WorkflowPage';
import { SettingsPage } from './pages/SettingsPage';
import type { HealthResponse, Settings } from './types/api';

const VALID_TABS: NavTab[] = ['dashboard', 'knowledge', 'chat', 'workflows', 'settings'];

function AppShell() {
  const [activeTab, setActiveTab] = useState<NavTab>('dashboard');
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthStatus, setHealthStatus] = useState<'loading' | 'online' | 'offline'>('loading');
  const [settings, setSettings] = useState<Settings | null>(null);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);

  const fetchSystemState = useCallback(async () => {
    try {
      const [h, s] = await Promise.all([api.getHealth(), api.getSettings()]);
      setHealth(h);
      setSettings(s);
      setHealthStatus('online');
    } catch {
      setHealthStatus('offline');
    }
  }, []);

  useEffect(() => {
    void fetchSystemState();
  }, [fetchSystemState]);

  const handleNavigate = useCallback(
    (tab: string) => {
      if (!VALID_TABS.includes(tab as NavTab)) return;
      const nextTab = tab as NavTab;
      if (nextTab === activeTab) return;
      if (hasUnsavedChanges) {
        const confirmed = window.confirm('当前页面有未保存的修改，切换页面将丢失这些修改，确定要继续吗？');
        if (!confirmed) return;
        setHasUnsavedChanges(false);
      }
      setActiveTab(nextTab);
      if (nextTab === 'dashboard') {
        void fetchSystemState();
      }
    },
    [activeTab, fetchSystemState, hasUnsavedChanges],
  );

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-[#0B0F17] text-slate-100">
      <Sidebar
        activeTab={activeTab}
        onSelectTab={(tab) => handleNavigate(tab)}
        health={health}
        healthStatus={healthStatus}
        settings={settings}
        onRetryHealth={() => {
          setHealthStatus('loading');
          void fetchSystemState();
        }}
      />

      <main className="flex h-screen min-w-0 flex-1 flex-col overflow-hidden bg-[#0B0F17]">
        {activeTab === 'dashboard' && (
          <DashboardPage
            onNavigate={handleNavigate}
            health={health}
            settings={settings}
            onRefreshSystem={fetchSystemState}
          />
        )}
        {activeTab === 'knowledge' && (
          <KnowledgeBasePage onNavigate={handleNavigate} onDataChanged={fetchSystemState} />
        )}
        {activeTab === 'chat' && <ChatPage />}
        {activeTab === 'workflows' && (
          <WorkflowPage
            onDirtyChange={setHasUnsavedChanges}
            onDataChanged={fetchSystemState}
          />
        )}
        {activeTab === 'settings' && (
          <SettingsPage
            onSettingsUpdated={setSettings}
            onDirtyChange={setHasUnsavedChanges}
          />
        )}
      </main>
    </div>
  );
}

export function App() {
  return (
    <ToastProvider>
      <AppShell />
    </ToastProvider>
  );
}

export default App;
