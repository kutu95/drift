import { useEffect } from 'react';
import { Layout } from './components/Layout';
import { DashboardPage } from './pages/DashboardPage';
import { ImagesPage } from './pages/ImagesPage';
import { AxesPage } from './pages/AxesPage';
import { PresentationsPage } from './pages/PresentationsPage';
import { TransitionsPage } from './pages/TransitionsPage';
import { LiveMonitorPage } from './pages/LiveMonitorPage';
import { PresentationPage } from './pages/PresentationPage';
import { SettingsPage } from './pages/SettingsPage';
import { useAppStore } from './store/appStore';
import { desktopApi } from './lib/desktopApi';

function SaveStatusBadge() {
  const saveStatus = useAppStore((s) => s.saveStatus);
  const labels = {
    saved: 'Saved',
    dirty: 'Unsaved changes',
    saving: 'Saving…',
    error: 'Save failed'
  } as const;
  return <span className={`save-status save-status--${saveStatus}`}>{labels[saveStatus]}</span>;
}

export default function App() {
  const { load, loaded, activeTab, save, data, flushAutosave } = useAppStore();
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const unsub = desktopApi.onAdminShow?.(() => {
      useAppStore.setState((state) => ({
        data: state.data ? { ...state.data, config: { ...state.data.config, exhibitionMode: false } } : state.data,
        activeTab: 'dashboard'
      }));
    });
    return () => unsub?.();
  }, []);
  useEffect(() => {
    const unsub = desktopApi.onPrepareQuit?.(() => flushAutosave());
    return () => unsub?.();
  }, [flushAutosave]);
  useEffect(() => {
    const awake = Boolean(data?.config.exhibitionMode);
    void desktopApi.setPresentationAwake(awake);
    return () => {
      void desktopApi.setPresentationAwake(false);
    };
  }, [data?.config.exhibitionMode]);
  if (!loaded) return <div className='loading'>Loading local data...</div>;
  if (data?.config.exhibitionMode) return <PresentationPage />;
  return (
    <Layout>
      <div className='row end gap save-toolbar'>
        <SaveStatusBadge />
        <button onClick={() => void save()}>Save All</button>
      </div>
      {activeTab === 'dashboard' && <DashboardPage />}
      {activeTab === 'images' && <ImagesPage />}
      {activeTab === 'axes' && <AxesPage />}
      {activeTab === 'presentations' && <PresentationsPage />}
      {activeTab === 'transitions' && <TransitionsPage />}
      {activeTab === 'monitor' && <LiveMonitorPage />}
      {activeTab === 'settings' && <SettingsPage />}
      {activeTab === 'exhibition' && <PresentationPage />}
    </Layout>
  );
}
