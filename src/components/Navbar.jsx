import React from 'react';
import { 
  Activity,
  BarChart3,
  ClipboardList,
  Gauge,
  LineChart,
  LockKeyhole,
  Search,
  Settings2,
  ShieldAlert,
  ShieldCheck,
  Truck,
  XCircle,
  AlertTriangle
} from 'lucide-react';

export default function Navbar({
  activeTab,
  setActiveTab,
  circuitBreakerStatus,
  onOpenDatasetExplorer,
  onOpenUsageHistory,
  usageCount = 0
}) {
  const navItems = [
    { id: 'dashboard', label: 'Dashboard', icon: BarChart3 },
    { id: 'forecasting', label: 'Forecasting', icon: LineChart },
    { id: 'analytics', label: 'Analytics', icon: Gauge },
    { id: 'provenance', label: 'Provenance', icon: Truck },
    { id: 'audit', label: 'Verification', icon: ShieldCheck },
    { id: 'reports', label: 'Reports', icon: ClipboardList },
    { id: 'settings', label: 'Settings', icon: Settings2 }
  ];

  const getStatus = () => {
    if (circuitBreakerStatus === 'HALTED') return { label: 'Security halt', icon: XCircle, tone: 'system-danger' };
    if (circuitBreakerStatus === 'WARNING') return { label: 'Review required', icon: AlertTriangle, tone: 'system-warning' };
    return { label: 'Operational', icon: ShieldCheck, tone: 'system-ok' };
  };

  const status = getStatus();
  const StatusIcon = status.icon;

  return (
    <aside className="app-sidebar theme-surface">
      <div className="sidebar-brand">
        <div className="sidebar-logo"><img src="/AGRI.png" alt="" /></div>
        <div><strong>AgriTrace</strong><span>P-256 Provenance</span></div>
      </div>

      <div className="sidebar-section-label">WORKSPACE</div>
      <nav className="sidebar-nav" aria-label="Main navigation">
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveTab(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`sidebar-link ${isActive ? 'sidebar-link-active' : ''}`}
            >
              <Icon size={17} strokeWidth={1.8} />
              <span>{item.label}</span>
              {isActive && <i />}
            </button>
          );
        })}
      </nav>

      <div className="sidebar-tools">
        <button type="button" className="sidebar-utility" onClick={onOpenDatasetExplorer} title="Search datasets (Ctrl+K)">
          <Search size={16} /><span>Dataset explorer</span><kbd>Ctrl K</kbd>
        </button>
        <button type="button" className="sidebar-utility" onClick={onOpenUsageHistory} title="Recent activity">
          <Activity size={16} /><span>Activity history</span><span className="utility-count">{usageCount}</span>
        </button>
      </div>

      <div className="sidebar-bottom">
        <div className={`system-status ${status.tone}`}>
          <span className="system-status-icon"><StatusIcon size={16} /></span>
          <span><small>SYSTEM STATUS</small><strong>{status.label}</strong></span>
          <i />
        </div>
        <div className="sidebar-caption"><LockKeyhole size={13} /><span>Integrity checks are demonstrative</span></div>
      </div>
    </aside>
  );
}
