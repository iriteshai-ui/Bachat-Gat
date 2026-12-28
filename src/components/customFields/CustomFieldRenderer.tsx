import React from 'react';
import type { CustomFieldDefinition, CustomFieldEntity } from '../../domain/types';
import { useApp } from '../../services/appContext';
import { FormField, inputCls } from '../ui';

interface Props {
  entityType: CustomFieldEntity;
  values: Record<string, string | number | boolean | string[]>;
  onChange: (key: string, value: string | number | boolean | string[]) => void;
}

export const CustomFieldsSection: React.FC<Props> = ({ entityType, values, onChange }) => {
  const { db, currentOrg, language, session } = useApp();
  if (!currentOrg) return null;

  const fields = db.customFields
    .filter(
      (f: CustomFieldDefinition) =>
        f.organizationId === currentOrg.id &&
        f.entityType === entityType &&
        f.active &&
        (f.visibleToRoles.length === 0 || (session.activeRoleCode && f.visibleToRoles.includes(session.activeRoleCode)))
    )
    .sort((a, b) => a.sortOrder - b.sortOrder);

  if (fields.length === 0) return null;

  return (
    <div className="pt-3 mt-3 border-t border-surface-border">
      <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-2.5">
        {language === 'mr' ? 'सानुकूल माहिती (Custom Fields)' : 'Custom Fields'}
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {fields.map((f) => {
          const label = language === 'mr' ? f.labelMr || f.labelEn : f.labelEn;
          const val = values[f.key] ?? f.defaultValue ?? '';
          const disabled =
            f.editableByRoles.length > 0 &&
            session.activeRoleCode !== null &&
            !f.editableByRoles.includes(session.activeRoleCode);

          if (f.fieldType === 'checkbox') {
            return (
              <label key={f.id} className="flex items-center gap-2 pt-5 text-sm text-navy-800">
                <input
                  type="checkbox"
                  disabled={disabled}
                  checked={Boolean(val)}
                  onChange={(e) => onChange(f.key, e.target.checked)}
                  className="rounded border-surface-border text-navy-800"
                />
                <span>{label}</span>
              </label>
            );
          }

          return (
            <FormField key={f.id} label={label} required={f.required}>
              {f.fieldType === 'dropdown' ? (
                <select
                  className={inputCls}
                  disabled={disabled}
                  value={String(val)}
                  onChange={(e) => onChange(f.key, e.target.value)}
                >
                  <option value="">-- Select --</option>
                  {(f.options || []).map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {language === 'mr' ? opt.labelMr || opt.labelEn : opt.labelEn}
                    </option>
                  ))}
                </select>
              ) : f.fieldType === 'textarea' ? (
                <textarea
                  rows={2}
                  disabled={disabled}
                  className={inputCls}
                  value={String(val)}
                  onChange={(e) => onChange(f.key, e.target.value)}
                />
              ) : (
                <input
                  type={
                    f.fieldType === 'number' || f.fieldType === 'decimal'
                      ? 'number'
                      : f.fieldType === 'date'
                        ? 'date'
                        : f.fieldType === 'email'
                          ? 'email'
                          : 'text'
                  }
                  step={f.fieldType === 'decimal' ? '0.01' : undefined}
                  disabled={disabled}
                  className={inputCls}
                  value={String(val)}
                  onChange={(e) => onChange(f.key, e.target.value)}
                />
              )}
            </FormField>
          );
        })}
      </div>
    </div>
  );
};
