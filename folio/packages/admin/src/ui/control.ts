import { useFieldControl } from './Field';

/** The id, aria and required attributes a control takes from its Field (PLAN 13.11), merged with its own. */
export function useControlAttrs(own: {
  id?: string | undefined;
  invalid?: boolean | undefined;
  required?: boolean | undefined;
  'aria-describedby'?: string | undefined;
}) {
  const field = useFieldControl();
  const invalid = field?.invalid ?? own.invalid ?? false;
  return {
    id: field?.id ?? own.id,
    required: field?.required || own.required,
    'aria-invalid': invalid || undefined,
    'aria-describedby': [field?.describedBy, own['aria-describedby']].filter(Boolean).join(' ') || undefined,
  };
}
