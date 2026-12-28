import { useQueryClient } from '@tanstack/react-query';
import { useNavigate, useRouter } from '@tanstack/react-router';
import { OTPInput } from 'input-otp';
import { CircleAlert, LoaderCircle } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { checkCode, sendCode } from '../home/api';
import { useT } from '../i18n/use-t';
import { Icon } from '../parts/icon';
import { LinkButton } from '../parts/link';
import { signedIn } from '../session';
import { Screen } from '../shell/screen';
import { mayOfferPasskey } from './passkeys';
import { Refused, wordsOf } from './refused';
import { keyOf } from './ways-in';

/** A code that was sent. It stands in the history's state, so a reload while the mail is read keeps it. */
export interface SentCode {
  readonly email: string;
  /** What the relay checks the code against. */
  readonly challenge: string;
  readonly sentAt: number;
}

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The address typed on the first screen. */
    email?: string;
    code?: SentCode;
  }
}

const DIGITS = 8;
/** How long the next code has to be waited for. */
const WAIT = 30;

function useSecondsLeft(sentAt: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
      if (Date.now() - sentAt >= WAIT * 1000) clearInterval(timer);
    }, 250);
    return () => clearInterval(timer);
  }, [sentAt]);
  return Math.min(WAIT, Math.max(0, Math.ceil(WAIT - (now - sentAt) / 1000)));
}

export function EnterCode({ sent }: { sent: SentCode }) {
  const { email, challenge, sentAt } = sent;
  const { signIn: t } = useT();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { history } = useRouter();
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [code, setCode] = useState('');
  const [step, setStep] = useState<'check' | 'send'>();
  const [refused, setRefused] = useState<{ step: 'check' | 'send'; error: string }>();
  const [isNew, setNew] = useState(false);
  // After any refusal a new code need not be waited for, until one is sent.
  const [isFree, setFree] = useState(false);
  const left = useSecondsLeft(sentAt);

  const words = refused && wordsOf(refused.error);
  const isJudged = words === 'codeWrong' || words === 'codeExpired';

  async function take(next: 'check' | 'send', go: () => Promise<void>) {
    setStep(next);
    setRefused(undefined);
    try {
      await go();
    } catch (reason) {
      setRefused({ step: next, error: keyOf(reason) });
      setFree(true);
      setStep(undefined);
    }
  }
  const check = (full: string) =>
    take('check', async () => {
      const [person, offers] = await Promise.all([
        checkCode({ email, challenge, code: full }),
        mayOfferPasskey(queryClient),
      ]);
      signedIn(queryClient, person, { offers });
    });
  const sendAgain = () =>
    take('send', async () => {
      const code = { email, challenge: await sendCode(email), sentAt: Date.now() };
      // They went back meanwhile, and the place in the history is another screen's.
      if (!field.current) return;
      await navigate({ to: '.', state: { code }, replace: true });
      setCode('');
      setNew(true);
      setFree(false);
      setStep(undefined);
      field.current?.focus();
    });

  useEffect(() => {
    // The link that was pressed may be gone, and the code sent before can still be entered.
    if (isJudged || refused?.step === 'send') field.current?.focus();
    // Typing then replaces it, and an arrow goes to the digit that is wrong.
    if (isJudged) field.current?.select();
  }, [isJudged, refused]);

  const describedBy = isJudged ? `${id}-error` : `${id}-hint`;
  return (
    <Screen
      name={t.code.title}
      lead={
        <>
          {t.code.sent[0]}
          <span className="font-medium wrap-anywhere text-ink">{email}</span>
          {t.code.sent[1]}
        </>
      }
    >
      <p className="-mt-12 mb-24 text-small">
        <LinkButton onClick={() => history.back()}>{t.code.otherEmail}</LinkButton>
      </p>
      {refused && !isJudged && (
        <Refused
          error={refused.error}
          lead={refused.step === 'send' ? t.code.notSentAgain : undefined}
          onAgain={refused.step === 'check' ? () => void check(code) : undefined}
        />
      )}

      <label htmlFor={id} className="mb-8 block text-small text-muted">
        {t.code.label}
      </label>
      <OTPInput
        ref={field}
        id={id}
        data-takes-focus
        autoFocus
        maxLength={DIGITS}
        pattern="^\d+$"
        pasteTransformer={(text) => text.replace(/\D/g, '')}
        value={code}
        readOnly={!!step}
        aria-invalid={isJudged || undefined}
        aria-describedby={describedBy}
        onChange={(typed) => {
          // A paste gets past `readOnly`.
          if (step) return;
          setCode(typed);
          // Not its `onComplete`, which is silent when a digit of a full code is replaced.
          if (typed.length === DIGITS) void check(typed);
          else setRefused(undefined);
        }}
        render={({ slots, isFocused }) => {
          const next = isFocused && !step ? slots.findIndex(({ isActive }) => isActive) : -1;
          return (
            <span aria-hidden className="flex w-full gap-8">
              {slots.map(({ char }, i) => (
                <span
                  key={i}
                  className={`flex min-h-48 min-w-0 flex-1 items-center justify-center rounded-[9px] bg-card font-data text-head text-ink outline-offset-2 outline-accent wide:bg-page ${isJudged ? 'border-2 border-error' : 'border border-edge'} ${i === next ? 'outline-2' : ''}`}
                >
                  {char}
                </span>
              ))}
            </span>
          );
        }}
      />
      <div className="mt-8 text-small text-muted">
        {isJudged && (
          <p
            id={`${id}-error`}
            role="alert"
            className="fade-part flex items-center gap-8 font-strong text-error"
          >
            <Icon of={CircleAlert} size={16} />
            {t.refused[words].join(' ')}
          </p>
        )}
        {(!refused || refused.step === 'send') && step !== 'check' && (
          <p id={`${id}-hint`}>{t.code.hint}</p>
        )}
        <p role="status" className="flex items-center gap-8">
          {step === 'check' && (
            <>
              <Icon of={LoaderCircle} size={16} className="spinner" />
              {t.code.checking}
            </>
          )}
        </p>
      </div>

      <div className="mt-20 flex flex-col gap-12 text-small text-muted">
        <p role="status" className="text-ink empty:hidden">
          {isNew && !refused && t.code.sentAgain}
        </p>
        {isFree || left === 0 || step === 'send' ? (
          <p className="flex items-center gap-8">
            {step === 'send' && <Icon of={LoaderCircle} size={16} className="spinner" />}
            <LinkButton
              onClick={() => {
                if (!step) void sendAgain();
              }}
            >
              {t.code.again}
            </LinkButton>
          </p>
        ) : (
          <p>
            {t.code.againIn}
            <span className="font-data">{`0:${String(left).padStart(2, '0')}`}</span>
          </p>
        )}
        <p>{t.code.noEmail}</p>
      </div>
    </Screen>
  );
}
