import React from 'react';
import i18n from '../../i18n';
import { useTranslation } from 'react-i18next';
import { AlertCircle, CheckCircle2, Globe, Info, Lock, X } from 'lucide-react';
import { useApp } from '../../services/appContext';

// Domain/services return English reason strings (some are compared in logic,
// e.g. approval-limit checks), so translate known reasons at display time only.
const REASON_MESSAGE_KEYS: Record<string, string> = {
  'Not authenticated': 'ui.reasonNotAuthenticated',
  'No active role assigned': 'ui.reasonNoActiveRole',
  'Cross-tenant access denied': 'ui.reasonCrossTenant',
  'Maker-checker policy prevents self-approval': 'ui.reasonMakerCheckerSelf',
  'Outside assigned cluster scope': 'ui.reasonOutsideCluster',
  'Outside assigned SHG scope': 'ui.reasonOutsideShg',
  'Members can only access their own record': 'ui.reasonOwnRecordOnly',
  'Exceeds role approval amount limit': 'ui.reasonExceedsApprovalLimit',
  'Exceeds role transaction amount limit': 'ui.reasonExceedsTxLimit',
  'Your role does not have export permission for this data.': 'ui.reasonNoExportPermission',
};

export const translateReasonMessage = (message: string): string => {
  const key = REASON_MESSAGE_KEYS[message];
  return key ? i18n.t(key) : message;
};

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & {
    variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'danger' | 'success';
    size?: 'sm' | 'md' | 'lg';
  }
> = ({ variant = 'primary', size = 'md', className = '', children, ...props }) => {
  const base =
    'inline-flex items-center justify-center gap-2 font-medium rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-navy-500/40 disabled:opacity-50 disabled:cursor-not-allowed whitespace-nowrap';
  const variants = {
    primary: 'bg-navy-800 text-white hover:bg-navy-900 shadow-sm',
    secondary: 'bg-navy-100 text-navy-800 hover:bg-navy-200',
    outline: 'border border-surface-border bg-white text-navy-800 hover:bg-navy-50',
    ghost: 'text-navy-700 hover:bg-navy-100/70',
    danger: 'bg-rose-600 text-white hover:bg-rose-700',
    success: 'bg-emerald-700 text-white hover:bg-emerald-800',
  };
  const sizes = {
    sm: 'text-xs px-2.5 py-1.5',
    md: 'text-sm px-3.5 py-2',
    lg: 'text-sm px-5 py-2.5',
  };
  return (
    <button className={`${base} ${variants[variant]} ${sizes[size]} ${className}`} {...props}>
      {children}
    </button>
  );
};

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  title?: string;
  subtitle?: string;
  action?: React.ReactNode;
}> = ({ children, className = '', title, subtitle, action }) => (
  <div className={`bg-white border border-surface-border rounded-xl shadow-card print-card ${className}`}>
    {(title || action) && (
      <div className="flex flex-wrap items-center justify-between gap-2 px-5 py-4 border-b border-surface-border">
        <div>
          {title && <h3 className="text-sm font-semibold text-navy-900">{title}</h3>}
          {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
        </div>
        {action && <div className="flex items-center gap-2 no-print">{action}</div>}
      </div>
    )}
    <div className="p-5">{children}</div>
  </div>
);

export const StatCard: React.FC<{
  label: string;
  value: string | number;
  sublabel?: string;
  icon?: React.ReactNode;
  tone?: 'navy' | 'emerald' | 'amber' | 'rose' | 'blue';
}> = ({ label, value, sublabel, icon, tone = 'navy' }) => {
  const tones = {
    navy: 'bg-navy-50 text-navy-800 border-navy-100',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-100',
    amber: 'bg-amber-50 text-amber-700 border-amber-100',
    rose: 'bg-rose-50 text-rose-700 border-rose-100',
    blue: 'bg-sky-50 text-sky-700 border-sky-100',
  };
  return (
    <div className="bg-white border border-surface-border rounded-xl p-4 shadow-card hover:border-navy-200 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-slate-500 truncate">{label}</p>
          <p className="text-xl font-bold text-navy-900 mt-1 tabular-nums truncate">{value}</p>
          {sublabel && <p className="text-[11px] text-slate-500 mt-1 truncate">{sublabel}</p>}
        </div>
        {icon && <div className={`p-2.5 rounded-lg border shrink-0 ${tones[tone]}`}>{icon}</div>}
      </div>
    </div>
  );
};

export const Badge: React.FC<{
  children: React.ReactNode;
  tone?: 'navy' | 'green' | 'amber' | 'red' | 'slate' | 'blue';
}> = ({ children, tone = 'slate' }) => {
  const map = {
    navy: 'bg-navy-100 text-navy-800 border-navy-200',
    green: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    amber: 'bg-amber-50 text-amber-800 border-amber-200',
    red: 'bg-rose-50 text-rose-800 border-rose-200',
    slate: 'bg-slate-100 text-slate-700 border-slate-200',
    blue: 'bg-sky-50 text-sky-800 border-sky-200',
  };
  return (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-[11px] font-medium border ${map[tone]}`}>
      {children}
    </span>
  );
};

export const StatusBadge: React.FC<{ status: string }> = ({ status }) => {
  const { t } = useTranslation();
  const toneMap: Record<string, 'green' | 'amber' | 'red' | 'blue' | 'slate' | 'navy'> = {
    active: 'green',
    approved: 'green',
    posted: 'green',
    distributed: 'green',
    pending: 'amber',
    pending_review: 'amber',
    pending_approval: 'amber',
    under_review: 'amber',
    submitted: 'blue',
    matured: 'blue',
    rejected: 'red',
    suspended: 'red',
    overdue: 'red',
    reversed: 'slate',
    closed: 'slate',
    inactive: 'slate',
    dormant: 'slate',
    draft: 'slate',
    accepted: 'green',
    confirmed: 'green',
    delivered: 'green',
    completed: 'green',
    paid: 'green',
    processing: 'blue',
    ready_for_delivery: 'blue',
    dispatched: 'blue',
    order_submitted: 'blue',
    seller_review: 'amber',
    partially_fulfilled: 'amber',
    partial: 'amber',
    cancelled: 'red',
    past_due: 'red',
    refunded: 'slate',
    trial: 'blue',
    open: 'green',
    premature_closed: 'slate',
  };
  return <Badge tone={toneMap[status] || 'slate'}>{t(`status.${status}`, status)}</Badge>;
};

export const Modal: React.FC<{
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  children: React.ReactNode;
}> = ({ open, onClose, title, subtitle, size = 'md', children }) => {
  if (!open) return null;
  const sizes = {
    sm: 'max-w-md',
    md: 'max-w-xl',
    lg: 'max-w-3xl',
    xl: 'max-w-5xl',
  };
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-navy-950/50 backdrop-blur-[1px]">
      <div className={`bg-white rounded-xl border border-surface-border shadow-elevated w-full ${sizes[size]} max-h-[90vh] flex flex-col`}>
        <div className="flex items-start justify-between px-5 py-4 border-b border-surface-border">
          <div>
            <h2 className="text-base font-semibold text-navy-900">{title}</h2>
            {subtitle && <p className="text-xs text-slate-500 mt-0.5">{subtitle}</p>}
          </div>
          <button
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-navy-800 hover:bg-slate-100"
            aria-label={i18n.t('app.close')}>
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-5 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
};

export const FormField: React.FC<{
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  children: React.ReactNode;
}> = ({ label, required, error, hint, children }) => (
  <label className="block space-y-1">
    <span className="text-xs font-medium text-navy-800">
      {label} {required && <span className="text-rose-600">*</span>}
    </span>
    {children}
    {hint && !error && <span className="block text-[11px] text-slate-500">{hint}</span>}
    {error && <span className="block text-[11px] text-rose-600">{error}</span>}
  </label>
);

export const inputCls =
  'w-full rounded-lg border border-surface-border bg-white px-3 py-2 text-sm text-navy-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-navy-500/30 focus:border-navy-600 transition-colors';

export const PageHeader: React.FC<{
  title: string;
  subtitle?: string;
  badge?: React.ReactNode;
  actions?: React.ReactNode;
}> = ({ title, subtitle, badge, actions }) => (
  <div className="flex flex-wrap items-start justify-between gap-3 mb-5">
    <div>
      <div className="flex flex-wrap items-center gap-2">
        <h1 className="text-xl font-bold text-navy-900 tracking-tight">{title}</h1>
        {badge}
      </div>
      {subtitle && <p className="text-xs sm:text-sm text-slate-500 mt-0.5">{subtitle}</p>}
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div>}
  </div>
);

export const LanguageToggle: React.FC<{ compact?: boolean }> = ({ compact }) => {
  const { language, setLanguage } = useApp();
  return (
    <div className="inline-flex items-center rounded-lg border border-surface-border bg-white p-0.5 text-xs font-medium">
      {!compact && <Globe className="w-3.5 h-3.5 text-slate-400 ml-1.5 mr-1" />}
      <button
        type="button"
        onClick={() => setLanguage('en')}
        className={`px-2 py-1 rounded-md transition-colors ${
          language === 'en' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:text-navy-900'
        }`}
      >
        EN
      </button>
      <button
        type="button"
        onClick={() => setLanguage('mr')}
        className={`px-2 py-1 rounded-md transition-colors ${
          language === 'mr' ? 'bg-navy-800 text-white' : 'text-slate-600 hover:text-navy-900'
        }`}
      >
        मराठी
      </button>
    </div>
  );
};

export const AccessRestricted: React.FC<{ reason?: string }> = ({ reason }) => {
  const { t } = useTranslation();
  return (
    <div className="bg-white border border-amber-200 rounded-xl p-8 text-center max-w-lg mx-auto mt-10">
      <div className="w-12 h-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center mx-auto mb-3 border border-amber-200">
        <Lock className="w-5 h-5" />
      </div>
      <h2 className="text-base font-semibold text-navy-900">{t('app.restricted')}</h2>
      <p className="text-sm text-slate-600 mt-1">{reason ? translateReasonMessage(reason) : t('app.restrictedDesc')}</p>
    </div>
  );
};

export const ToastContainer: React.FC = () => {
  const { toasts, dismissToast } = useApp();
  if (toasts.length === 0) return null;
  const styles = {
    success: 'bg-emerald-900 text-white border-emerald-700',
    error: 'bg-rose-900 text-white border-rose-700',
    warning: 'bg-amber-900 text-white border-amber-700',
    info: 'bg-navy-900 text-white border-navy-700',
  };
  const icons = {
    success: <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />,
    error: <AlertCircle className="w-4 h-4 text-rose-300 shrink-0" />,
    warning: <AlertCircle className="w-4 h-4 text-amber-300 shrink-0" />,
    info: <Info className="w-4 h-4 text-sky-300 shrink-0" />,
  };
  return (
    <div className="fixed bottom-4 right-4 z-[60] flex flex-col gap-2 max-w-sm w-full pointer-events-none no-print">
      {toasts.map((toast) => (
        <div
          key={toast.id}
          className={`pointer-events-auto flex items-center gap-2.5 px-4 py-3 rounded-lg border shadow-elevated text-xs font-medium ${styles[toast.type]}`}
        >
          {icons[toast.type]}
          <span className="flex-1">{translateReasonMessage(toast.message)}</span>
          <button onClick={() => dismissToast(toast.id)} className="opacity-70 hover:opacity-100">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
    </div>
  );
};

export const Tabs: React.FC<{
  tabs: { id: string; label: string; count?: number }[];
  activeId: string;
  onChange: (id: string) => void;
}> = ({ tabs, activeId, onChange }) => (
  <div className="flex flex-wrap gap-1 border-b border-surface-border mb-4 no-print">
    {tabs.map((tab) => (
      <button
        key={tab.id}
        type="button"
        onClick={() => onChange(tab.id)}
        className={`px-3.5 py-2 text-xs sm:text-sm font-medium border-b-2 transition-colors flex items-center gap-1.5 ${
          activeId === tab.id
            ? 'border-navy-800 text-navy-900'
            : 'border-transparent text-slate-500 hover:text-navy-800'
        }`}
      >
        <span>{tab.label}</span>
        {tab.count !== undefined && (
          <span
            className={`px-1.5 py-0.5 rounded-full text-[10px] ${
              activeId === tab.id ? 'bg-navy-800 text-white' : 'bg-slate-100 text-slate-600'
            }`}
          >
            {tab.count}
          </span>
        )}
      </button>
    ))}
  </div>
);
