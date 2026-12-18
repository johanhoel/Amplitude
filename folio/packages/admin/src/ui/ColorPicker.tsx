import { useId, useState, type ReactNode } from 'react';
import { useT } from '../app/i18n';
import { Button } from './Button';
import { FieldSet } from './Field';
import fieldStyles from './Field.module.css';
import styles from './Controls.module.css';

/** A colour of the active theme's palette (8.6.2 tokens.palette). */
export interface PaletteColor {
  slug: string;
  /** Translated name. */
  name: string;
  /** The CSS colour, for the swatch. */
  color: string;
}

export interface ColorPickerProps {
  legend: ReactNode;
  /** A ColorRef (4.3): a palette slug, a '#rrggbb' hex value, or '' for none. */
  value: string;
  onChange(value: string): void;
  palette?: readonly PaletteColor[];
  /** Offers a hex field and the browser's colour picker. Default true. */
  allowCustom?: boolean;
  /** Offers "Clear". Default true. */
  clearable?: boolean;
  help?: ReactNode;
  error?: string | null;
  required?: boolean;
  disabled?: boolean;
  /** The id of the first control (an ErrorSummary link moves focus there). */
  id?: string;
}

const HEX = /^#[0-9a-f]{6}$/i;

/** The swatch colour may only be a plain colour value; anything else draws no colour. */
function swatchColor(color: string): string | undefined {
  return /^(#[0-9a-f]{3,8}|rgba?\([\d\s.,%/]+\)|hsla?\([\d\s.,%/deg]+\)|[a-z]+)$/i.test(color.trim()) ? color : undefined;
}

/**
 * The theme's palette as swatches first, then a custom hex value (12.5: a ColorRef takes either). Swatches are radio
 * buttons named after the colour, so the choice never depends on seeing the colour (13.11).
 */
export function ColorPicker({
  legend,
  value,
  onChange,
  palette = [],
  allowCustom = true,
  clearable = true,
  help,
  error,
  required,
  disabled,
  id,
}: ColorPickerProps) {
  const t = useT();
  const base = `fo-color-${useId()}`;
  const isHex = HEX.test(value);
  const [draft, setDraft] = useState(isHex ? value : '');
  const [shown, setShown] = useState(value);
  if (shown !== value) {
    setShown(value);
    if (HEX.test(value)) setDraft(value);
  }
  const named = palette.find((color) => color.slug === value);
  const current = value === '' ? t('shell.color.none') : named ? named.name : value;
  const firstId = id ?? `${base}-first`;

  return (
    <FieldSet legend={legend} help={help} error={error} required={required} id={`${base}-set`}>
      <p className={styles.colorCurrent}>
        <span className={styles.colorPreview} data-empty={value === '' || undefined}>
          {/* The preview shows a palette swatch or a hex value; the admin CSP allows the style attribute (14.6). */}
          <span style={{ background: named ? swatchColor(named.color) : isHex ? value : undefined }} />
        </span>
        <span>{t('shell.color.current', { color: current })}</span>
      </p>
      {palette.length > 0 ? (
        <div className={styles.swatches} role="radiogroup" aria-label={t('shell.color.palette')}>
          {palette.map((color, index) => (
            <label key={color.slug} className={styles.swatchLabel} title={color.name}>
              <input
                type="radio"
                id={index === 0 ? firstId : undefined}
                name={`${base}-palette`}
                className="fo-visually-hidden"
                value={color.slug}
                checked={value === color.slug}
                disabled={disabled}
                onChange={() => onChange(color.slug)}
              />
              <span className={styles.swatch} style={{ background: swatchColor(color.color) }} aria-hidden="true" />
              <span className="fo-visually-hidden">{color.name}</span>
            </label>
          ))}
        </div>
      ) : null}
      {allowCustom ? (
        <div className={styles.customColor}>
          <label className={fieldStyles.label} htmlFor={palette.length > 0 ? `${base}-hex` : firstId}>
            {t('shell.color.custom')}
          </label>
          <div className={styles.customRow}>
            <input
              id={palette.length > 0 ? `${base}-hex` : firstId}
              className={[fieldStyles.input, fieldStyles.mono, styles.hexInput].join(' ')}
              type="text"
              inputMode="text"
              spellCheck={false}
              autoComplete="off"
              placeholder="#000000"
              maxLength={7}
              value={draft}
              disabled={disabled}
              aria-invalid={draft !== '' && !HEX.test(draft) ? true : undefined}
              aria-describedby={`${base}-hexhelp`}
              onChange={(event) => {
                const next = event.target.value.trim();
                setDraft(next);
                if (HEX.test(next)) onChange(next.toLowerCase());
              }}
            />
            <input
              type="color"
              className={styles.nativeColor}
              value={isHex ? value : '#000000'}
              disabled={disabled}
              aria-label={t('shell.color.pick')}
              onChange={(event) => {
                setDraft(event.target.value);
                onChange(event.target.value.toLowerCase());
              }}
            />
          </div>
          <p className={fieldStyles.help} id={`${base}-hexhelp`}>
            {t('shell.color.hex_help')}
          </p>
        </div>
      ) : null}
      {clearable && value !== '' ? (
        <div>
          <Button size="small" variant="tertiary" disabled={disabled} onClick={() => {
            setDraft('');
            onChange('');
          }}>
            {t('shell.color.clear')}
          </Button>
        </div>
      ) : null}
    </FieldSet>
  );
}
