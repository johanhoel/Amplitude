import { ICON_KEYS } from '@folio/shared/icons';
import { useId, useState, type ReactNode } from 'react';
import { useT } from '../app/i18n';
import { FieldSet } from './Field';
import fieldStyles from './Field.module.css';
import styles from './Controls.module.css';
import { iconFor, iconLabel } from './icons';
import { TextInput } from './TextInput';

export interface IconPickerProps {
  legend: ReactNode;
  /** An IconKey, or '' for none. */
  value: string;
  onChange(value: string): void;
  help?: ReactNode;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  /** The id of the filter field, the first control (an ErrorSummary link moves focus there). */
  id?: string;
}

/**
 * The icon field of 9.5: the admin icons as radio buttons, each named in text, with a filter. The chosen icon stays
 * listed while the filter hides others.
 */
export function IconPicker({ legend, value, onChange, help, error, required = false, disabled, id }: IconPickerProps) {
  const t = useT();
  const base = `fo-icon-${useId()}`;
  const filterId = id ?? `${base}-filter`;
  const [filter, setFilter] = useState('');
  const query = filter.trim().toLowerCase();
  const keys = ICON_KEYS.filter((key) => key === value || query === '' || key.includes(query) || iconLabel(key).toLowerCase().includes(query));
  return (
    <FieldSet legend={legend} help={help} error={error} required={required} id={`${base}-group`} role="radiogroup">
      <div className={styles.iconFilter}>
        <label className={fieldStyles.label} htmlFor={filterId}>
          {t('shell.icon.filter')}
        </label>
        <TextInput id={filterId} type="search" value={filter} disabled={disabled} onChange={(event) => setFilter(event.target.value)} />
      </div>
      <div className={styles.icons}>
        {required ? null : (
          <label className={styles.iconChoice}>
            <input type="radio" name={base} value="" checked={value === ''} disabled={disabled} onChange={() => onChange('')} />
            <span className={styles.iconBox}>{t('shell.icon.none')}</span>
          </label>
        )}
        {keys.map((key) => {
          const Icon = iconFor(key);
          return (
            <label key={key} className={styles.iconChoice}>
              <input type="radio" name={base} value={key} checked={value === key} disabled={disabled} onChange={() => onChange(key)} />
              <span className={styles.iconBox}>
                {Icon ? <Icon size={20} aria-hidden="true" focusable="false" /> : null}
                <span className={styles.iconName}>{iconLabel(key)}</span>
              </span>
            </label>
          );
        })}
      </div>
      {keys.length === 0 ? <p className={fieldStyles.help}>{t('shell.icon.no_match')}</p> : null}
    </FieldSet>
  );
}
