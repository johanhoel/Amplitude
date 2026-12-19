import type { Ref, TextareaHTMLAttributes } from 'react';
import { useControlAttrs } from './control';
import styles from './Field.module.css';

export interface TextAreaProps extends TextareaHTMLAttributes<HTMLTextAreaElement> {
  invalid?: boolean;
  /** Monospace text (code, CSS, lists of hosts). */
  mono?: boolean;
  ref?: Ref<HTMLTextAreaElement>;
}

/** A multi-line text input; inside a Field it takes the Field's id, description and error state. */
export function TextArea({ invalid, mono = false, className, id, required, ...rest }: TextAreaProps) {
  const attrs = useControlAttrs({ id, invalid, required, 'aria-describedby': rest['aria-describedby'] });
  return (
    <textarea
      {...rest}
      {...attrs}
      className={[styles.input, mono ? styles.mono : '', className].filter(Boolean).join(' ')}
    />
  );
}
