import type { PropsWithChildren } from 'react';
import { useAppStore } from '../store/appStore';

const tabs = [
  ['dashboard', 'Dashboard'],
  ['images', 'Images'],
  ['axes', 'Axes'],
  ['presentations', 'Presentations'],
  ['transitions', 'Transitions'],
  ['monitor', 'Live Monitor'],
  ['settings', 'Settings'],
  ['exhibition', 'Exhibition']
] as const;

export function Layout({ children }: PropsWithChildren) {
  const { activeTab, setTab, dataPaths, data, updateData } = useAppStore();
  const collapsed = data?.config.adminSidebarCollapsed ?? false;

  const toggleSidebar = () => {
    updateData((d) => {
      d.config.adminSidebarCollapsed = !d.config.adminSidebarCollapsed;
    });
  };

  return (
    <div className={`app-shell${collapsed ? ' sidebar-collapsed' : ''}`}>
      <aside className='sidebar' aria-hidden={collapsed}>
        <div className='sidebar-header'>
          <h1>Drift v1</h1>
          <button type='button' className='sidebar-hide-btn' onClick={toggleSidebar} title='Hide menu'>
            Hide
          </button>
        </div>
        <p className='muted'>Interactive exhibition system</p>
        {tabs.map(([id, label]) => (
          <button key={id} className={activeTab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
        <div className='muted small sidebar-path'>Data: {dataPaths?.dataDir ?? 'Loading...'}</div>
      </aside>
      {collapsed && (
        <button type='button' className='sidebar-show-btn' onClick={toggleSidebar} title='Show menu'>
          Menu
        </button>
      )}
      <main className='main'>{children}</main>
    </div>
  );
}
