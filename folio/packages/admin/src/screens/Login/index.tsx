import { useId, useRef, useState, type FormEvent } from 'react';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { errorText } from '../../app/errors';
import { useT } from '../../app/i18n';
import { NEXT_PARAM, safeNextPath } from '../../app/navigation';
import { useLogin, useLoginChallenge, useMe, type ChallengeKind } from '../../app/session';
import { SITE_HOME, SITE_TITLE } from '../../app/site';
import { Button } from '../../ui/Button';
import { Checkbox } from '../../ui/Checkbox';
import { ErrorSummary, type FormError } from '../../ui/ErrorSummary';
import { Field } from '../../ui/Field';
import { useAnnounce } from '../../ui/LiveRegion';
import { Notice } from '../../ui/Notice';
import { TextInput } from '../../ui/TextInput';
import styles from './Login.module.css';

interface Challenge {
  id: string;
  kinds: ChallengeKind[];
}

/**
 * Login at /admin/login (PLAN 13.1, 13.11, D44): a login or an email address and the password, with the
 * autocomplete tokens password managers need, then the challenge step when a plugin asks for a second factor
 * (9.11). It follows the system color scheme. Lost password and the privacy link come in P2.
 */
export function LoginScreen() {
  const t = useT();
  const me = useMe();
  const location = useLocation();
  const [params] = useSearchParams();
  const [challenge, setChallenge] = useState<Challenge | null>(null);
  const loggedOut = (location.state as { loggedOut?: boolean } | null)?.loggedOut === true;

  if (me !== null) return <Navigate to={safeNextPath(params.get(NEXT_PARAM))} replace />;

  return (
    <div className={styles.card}>
      <p className={styles.site}>{SITE_TITLE}</p>
      <h1 className={styles.title}>{t('shell.login.title')}</h1>
      {loggedOut && challenge === null ? <Notice level="success">{t('shell.login.logged_out')}</Notice> : null}
      {challenge === null ? (
        <PasswordForm onChallenge={setChallenge} />
      ) : (
        <ChallengeForm challenge={challenge} onCancel={() => setChallenge(null)} />
      )}
      <p className={styles.links}>
        <a href={SITE_HOME}>{t('shell.login.back_to_site', { site: SITE_TITLE })}</a>
      </p>
    </div>
  );
}

function PasswordForm({ onChallenge }: { onChallenge(challenge: Challenge): void }) {
  const t = useT();
  const announce = useAnnounce();
  const login = useLogin();
  const loginId = `fo-login-${useId()}`;
  const passwordId = `fo-password-${useId()}`;
  const passwordRef = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState({ login: '', password: '', remember: false });
  const [errors, setErrors] = useState<FormError[]>([]);
  const [submitCount, setSubmitCount] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);

  const errorFor = (fieldId: string) => errors.find((error) => error.fieldId === fieldId)?.message ?? null;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (login.isPending) return;
    const missing: FormError[] = [];
    if (values.login.trim() === '') missing.push({ fieldId: loginId, message: t('shell.login.login_required') });
    if (values.password === '') missing.push({ fieldId: passwordId, message: t('shell.login.password_required') });
    setErrors(missing);
    setSubmitCount((count) => count + 1);
    setFailure(null);
    if (missing.length > 0) return;
    try {
      const result = await login.mutateAsync({
        login: values.login.trim(),
        password: values.password,
        remember: values.remember,
      });
      if ('challenge' in result) onChallenge(result.challenge);
    } catch (error) {
      const text = errorText(error, t);
      setFailure(text);
      announce(text, 'assertive');
      setValues((current) => ({ ...current, password: '' }));
      passwordRef.current?.focus();
    }
  };

  return (
    <form className={styles.form} noValidate onSubmit={(event) => void onSubmit(event)}>
      <ErrorSummary errors={errors} submitCount={submitCount} />
      {failure ? <Notice level="error">{failure}</Notice> : null}
      <Field id={loginId} label={t('shell.login.login_label')} error={errorFor(loginId)} required>
        <TextInput
          name="login"
          autoComplete="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          value={values.login}
          onChange={(event) => setValues({ ...values, login: event.target.value })}
        />
      </Field>
      <Field id={passwordId} label={t('shell.login.password_label')} error={errorFor(passwordId)} required>
        <TextInput
          ref={passwordRef}
          type="password"
          name="password"
          autoComplete="current-password"
          value={values.password}
          onChange={(event) => setValues({ ...values, password: event.target.value })}
        />
      </Field>
      <div className={styles.actions}>
        <Checkbox
          className={styles.remember}
          name="remember"
          label={t('shell.login.remember')}
          checked={values.remember}
          onChange={(event) => setValues({ ...values, remember: event.target.checked })}
        />
        <Button type="submit" variant="primary" className={styles.submit} busy={login.isPending}>
          {t('shell.login.submit')}
        </Button>
      </div>
    </form>
  );
}

/**
 * Field types the challenge step shows: one-line codes (a TOTP code, a recovery code). It renders these few inputs
 * itself rather than through SchemaForm, so the login screen imports only the controls it shows.
 */
const CODE_FIELD_TYPES = new Set(['text', 'number', 'integer', 'secret']);

/** Challenge and field labels arrive translated (core translates plugin text, 9.6); '=' marks literal text. */
function shownLabel(label: string): string {
  return label.startsWith('=') ? label.slice(1) : label;
}

function ChallengeForm({ challenge, onCancel }: { challenge: Challenge; onCancel(): void }) {
  const t = useT();
  const announce = useAnnounce();
  const verify = useLoginChallenge();
  const idPrefix = `fo-challenge-${useId()}`;
  const [kindId, setKindId] = useState(challenge.kinds[0]?.id ?? '');
  const [values, setValues] = useState<Record<string, string>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const kind = challenge.kinds.find((k) => k.id === kindId);
  const fields = Object.entries(kind?.fields ?? {}).filter(([, field]) => CODE_FIELD_TYPES.has(field.type));

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!kind || verify.isPending) return;
    setFailure(null);
    try {
      await verify.mutateAsync({ challengeId: challenge.id, kind: kind.id, values });
    } catch (error) {
      const text = errorText(error, t);
      setFailure(text);
      announce(text, 'assertive');
    }
  };

  return (
    <form className={styles.form} noValidate onSubmit={(event) => void onSubmit(event)}>
      <h2 className={styles.subtitle}>{t('shell.login.challenge_title')}</h2>
      {failure ? <Notice level="error">{failure}</Notice> : null}
      {challenge.kinds.length > 1 ? (
        <fieldset className={styles.kinds}>
          <legend>{t('shell.login.challenge_kind')}</legend>
          {challenge.kinds.map((k) => (
            <label key={k.id} className={styles.kind}>
              <input
                type="radio"
                name="kind"
                value={k.id}
                checked={k.id === kindId}
                onChange={() => {
                  setKindId(k.id);
                  setValues({});
                }}
              />
              <span>{shownLabel(k.label)}</span>
            </label>
          ))}
        </fieldset>
      ) : null}
      {fields.map(([key, field], index) => (
        <Field key={`${kindId}.${key}`} id={`${idPrefix}-${key}`} label={shownLabel(field.label)} required>
          <TextInput
            name={key}
            autoComplete="one-time-code"
            inputMode={field.type === 'number' || field.type === 'integer' ? 'numeric' : undefined}
            autoFocus={index === 0}
            value={values[key] ?? ''}
            onChange={(event) => setValues({ ...values, [key]: event.target.value })}
          />
        </Field>
      ))}
      <div className={styles.actions}>
        <Button variant="tertiary" onClick={onCancel}>
          {t('shell.login.challenge_cancel')}
        </Button>
        <Button type="submit" variant="primary" className={styles.submit} busy={verify.isPending}>
          {t('shell.login.challenge_submit')}
        </Button>
      </div>
    </form>
  );
}

/** The reset form at /admin/login/reset?token= (PLAN 13.1). W8 builds it in P2; until then it shows its heading. */
export function ResetPasswordScreen() {
  const t = useT();
  return <h1>{t('shell.screen.reset_password')}</h1>;
}

/** Set your password, for an invite link (PLAN 13.1). W8 builds it in P2; until then it shows its heading. */
export function InviteScreen() {
  const t = useT();
  return <h1>{t('shell.screen.invite')}</h1>;
}
