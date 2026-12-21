import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import AdminAuthGate, { useAdminAuth } from './components/AdminAuthGate';
import { adminHeaders } from './lib/adminApi';
import AdsFundingPanel from './components/AdsFundingPanel';
import AdminShell from './components/AdminShell';
import MasterAdminPage from './pages/MasterAdminPage';
import AdminMissionControlPage from './pages/AdminMissionControlPage';
import AdminGlobalChatPage from './pages/AdminGlobalChatPage';
import AdminRefundsPage from './pages/AdminRefundsPage';
import AdminVideoAssetsPage from './pages/AdminVideoAssetsPage';
import ChatHistoryPage from './pages/ChatHistoryPage';
import AdminSchedulerPage from './pages/AdminSchedulerPage';
import AdminAgentSwarmPage from './pages/AdminAgentSwarmPage';
import AdminPlansPage from './pages/AdminPlansPage';
import AdminSystemHealthPage from './pages/AdminSystemHealth';
import FinancialPage from './pages/FinancialPage';
import { LangProvider } from './i18n/LangContext';
import './index.css';
import './styles/tokens.css';
import './admin-master.css';
import './components/AdsFundingPanel.css';

document.documentElement.classList.add('dark');
document.documentElement.dataset.theme = 'dark';
document.documentElement.style.colorScheme = 'dark';

function MasterWithAdvertising() {
  const { password, ownerMode, ownerPassword } = useAdminAuth();
  return (
    <>
      <details className="ad-section" open={window.location.hash === '#advertising'}>
        <summary>Advertising budget · All channels</summary>
        <AdsFundingPanel
          adminHeaders={adminHeaders}
          password={password}
          ownerPassword={ownerMode ? ownerPassword : undefined}
        />
      </details>
      <MasterAdminPage />
    </>
  );
}

function AdminApp() {
  return (
    <LangProvider>
      <BrowserRouter>
        <Routes>
          <Route element={<AdminAuthGate />}>
            <Route element={<AdminShell />}>
              <Route path="/admin/master" element={<MasterWithAdvertising />} />
              <Route path="/admin/mission-control" element={<AdminMissionControlPage />} />
              <Route path="/admin/global-chat" element={<AdminGlobalChatPage />} />
              <Route path="/admin/financials" element={<FinancialPage />} />
              <Route path="/admin/refunds" element={<AdminRefundsPage />} />
              <Route path="/admin/videos" element={<AdminVideoAssetsPage />} />
              <Route path="/admin/chat-history" element={<ChatHistoryPage />} />
              <Route path="/admin/scheduler" element={<AdminSchedulerPage />} />
              <Route path="/admin/agent-swarm" element={<AdminAgentSwarmPage />} />
              <Route path="/admin/plans" element={<AdminPlansPage />} />
              <Route path="/admin" element={<Navigate to="/admin/master" replace />} />
              <Route path="/bossmind" element={<Navigate to="/admin/master" replace />} />
            </Route>
            <Route path="/admin/system-health" element={<AdminSystemHealthPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/admin/master" replace />} />
        </Routes>
      </BrowserRouter>
    </LangProvider>
  );
}

const el = document.getElementById('admin-root');
if (el) {
  createRoot(el).render(
    <StrictMode>
      <AdminApp />
    </StrictMode>
  );
}
