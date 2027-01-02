"use client";

import { useEffect, useState, type FocusEvent, type FormEvent } from "react";

import { MINIMUM_AGE, ageOn } from "@/lib/age";
import { prepareGoogle, type FirebaseSettings } from "@/lib/google";
import { RefusedForNow, TEST_CODE, type Identity } from "@/lib/identity";
import { COUNTRIES, HOME, mobileNumber } from "@/lib/phone";
import { GENDERS, fits, isFull, nameProblem, type DatePart } from "@/lib/signup";
import { Seal } from "@/components/seal";

/**
 * Signing up: choose a Google account, fill in the form, then enter the code that was texted
 * to the mobile number. Whoever has done so before goes straight in after the first step.
 *
 * Without a Firebase project the button makes a test account instead, and no message is sent.
 */

/** Asking again at once is what makes the provider refuse with "too many attempts". */
const RESEND_AFTER_MS = 30_000;
/** Once it has refused. Google allows one number about five codes in four hours. */
const REFUSED_MS = 60 * 60_000;
/** The API stores first and last name as one, of at most 200 characters. */
const NAME_LENGTH = 80;

export interface Registration {
  identity: Identity;
  firstName: string;
  lastName: string;
  preferredName: string;
  gender: string;
  dateOfBirth: string;
}

const EMPTY = {
  firstName: "",
  lastName: "",
  preferredName: "",
  gender: "",
  country: HOME,
  mobile: "",
  birthDay: "",
  birthMonth: "",
  birthYear: "",
  agreed: false,
  code: "",
};
type Form = typeof EMPTY;
/** By the id of the field to go back to. */
type Errors = Partial<Record<keyof Form, string>>;

/** One code that was asked for, and how far it got. */
interface Sms {
  /** Tells an answer to this request from a late answer to an earlier one. */
  attempt: object;
  phone: string;
  /** Checks what was typed. Missing until the message is on its way. */
  confirm?: (code: string) => Promise<void>;
  checking?: boolean;
  confirmed?: boolean;
  problem?: string;
  mayResend?: boolean;
  /** The provider wants no more requests, so nothing on the page may make one. */
  refused?: boolean;
}

function problemsWith(form: Form): Errors {
  const errors: Errors = {
    firstName: nameProblem(form.firstName, "Enter your first name"),
    lastName: nameProblem(form.lastName, "Enter your last name"),
    preferredName: nameProblem(form.preferredName, "Enter the name Bella should use"),
  };
  if (!form.gender) errors.gender = "Choose an option";

  if (!form.mobile) errors.mobile = "Enter your mobile number";
  else if (!mobileNumber(form.mobile, form.country)) {
    errors.mobile = "That is not a mobile number in the country you picked";
  }

  const age = ageOn(
    new Date(),
    Number(form.birthYear),
    Number(form.birthMonth),
    Number(form.birthDay),
  );
  if (age === null || age < 0 || age > 120) {
    errors.birthDay = "Enter a real date, such as 17 5 1990";
  } else if (age < MINIMUM_AGE) {
    errors.birthDay = `Bella is only for people aged ${MINIMUM_AGE} or over, so you cannot sign up`;
  }

  if (!form.agreed) errors.agreed = "Tick the box to agree before you continue";
  return errors;
}

const wordsOf = (caught: unknown) =>
  caught instanceof Error ? caught.message : "Something went wrong. Please try again.";

/** In a new tab, so that a half-filled form is still there afterwards. */
function LegalLink({ to, children }: { to: string; children: string }) {
  return (
    <a
      href={`/legal#${to}`}
      target="_blank"
      rel="noreferrer"
      className="text-gold-ink underline underline-offset-2"
    >
      {children}
    </a>
  );
}

export function Problem({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p id={`${id}-problem`} className="mt-1.5 text-sm text-danger">
      {children}
    </p>
  );
}

function Step({
  number,
  title,
  children,
}: {
  number: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <p className="text-sm text-ink-3">Step {number} of 3</p>
      <h1 className="mt-1 mb-6 font-display text-4xl font-medium text-balance">
        {title}
      </h1>
      {children}
    </>
  );
}

export function Gate({
  firebase,
  onSignIn,
  onComplete,
  busy,
  error,
}: {
  /** Null means the test sign-in. */
  firebase: FirebaseSettings | null;
  /** Resolves to whoever still has to sign up. */
  onSignIn: () => Promise<Identity | null>;
  onComplete: (registration: Registration) => void;
  busy: boolean;
  error: string | null;
}) {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [identity, setIdentity] = useState<Identity | null>(null);
  const [form, setForm] = useState(EMPTY);
  /** The fields that were left or sent off. Nobody is corrected while still typing. */
  const [checked, setChecked] = useState<(keyof Form)[]>([]);
  const [sms, setSms] = useState<Sms | null>(null);

  const mobile = mobileNumber(form.mobile, form.country);

  useEffect(() => {
    if (firebase) void prepareGoogle(firebase);
  }, [firebase]);

  // Worked out anew on every key, so a message goes as soon as its field is right.
  const problems: Errors =
    step === 3
      ? { code: form.code.length === 6 ? undefined : "Enter the 6 digits of the code" }
      : problemsWith(form);
  const errors: Errors = {};
  for (const name of checked) errors[name] = problems[name];

  function change(patch: Partial<Form>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  /** What every field shares: its value, and its problem in a way a screen reader finds. */
  function field(name: Exclude<keyof Form, "agreed">, digitsOnly = false) {
    // The three boxes of the date have one problem between them.
    const problem = name.startsWith("birth") ? "birthDay" : name;
    return {
      id: name,
      value: form[name],
      "aria-invalid": Boolean(errors[problem]),
      "aria-describedby": errors[problem] ? `${problem}-problem` : undefined,
      onChange: (event: { target: { value: string } }) =>
        change({
          [name]: digitsOnly ? event.target.value.replace(/\D/g, "") : event.target.value,
        }),
      onBlur: (event: FocusEvent<HTMLElement>) => {
        // On the way to the next box of the same date, it is not finished yet.
        const group = event.currentTarget.closest("fieldset");
        if (form[name] && !group?.contains(event.relatedTarget)) {
          setChecked((current) => [...current, problem]);
        }
      },
    };
  }

  /** A number that starts with + picks its own country, which is quicker than the long list. */
  function typeMobile(text: string) {
    const typed = text.replace(/[^\d+ ()-]/g, "");
    const own = typed.startsWith("+") && mobileNumber(typed, form.country)?.country;
    change({ mobile: typed, ...(own && { country: own }) });
  }

  /** A box of the date takes no digit that cannot be right, and hands on when it is full. */
  function datePart(name: DatePart, next?: DatePart) {
    return {
      ...field(name),
      onFocus: (event: FocusEvent<HTMLInputElement>) => event.target.select(),
      onChange: (event: { target: { value: string } }) => {
        const { value } = event.target;
        if (!fits(name, value)) return;
        change({ [name]: value });
        const typed = value.length > form[name].length;
        if (next && typed && isFull(name, value)) document.getElementById(next)?.focus();
      },
    };
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const wrong = (Object.keys(problems) as (keyof Form)[]).filter((n) => problems[n]);
    setChecked(wrong);
    // Straight to the first thing that needs fixing.
    if (wrong[0]) document.getElementById(wrong[0])?.focus();
    else if (step === 3) void checkCode();
    else {
      setStep(3);
      // Back from "Change my details" with the same number, the code is still good.
      const underway =
        sms &&
        sms.phone === mobile?.number &&
        (sms.confirm || sms.refused || !sms.problem);
      if (!underway) void sendCode();
    }
  }

  function updateSms(attempt: object, patch: Partial<Sms>) {
    setSms((current) =>
      current?.attempt === attempt ? { ...current, ...patch } : current,
    );
  }

  function failSms(attempt: object, caught: unknown) {
    const refused = caught instanceof RefusedForNow;
    updateSms(attempt, { checking: false, problem: wordsOf(caught), refused });
    if (refused) setTimeout(() => updateSms(attempt, { refused: false }), REFUSED_MS);
  }

  async function sendCode() {
    if (!identity || !mobile) return;
    const phone = mobile.number;
    const attempt = {};
    change({ code: "" });
    setChecked([]);
    setSms({ attempt, phone });
    // Also while there is no answer: whoever closes Google's security check never gets one.
    setTimeout(() => updateSms(attempt, { mayResend: true }), RESEND_AFTER_MS);
    try {
      updateSms(attempt, { confirm: await identity.sendCode(phone) });
    } catch (caught) {
      updateSms(attempt, { mayResend: true });
      failSms(attempt, caught);
    }
  }

  async function checkCode() {
    if (!sms?.confirm) return;
    const { attempt, confirm, confirmed } = sms;
    // A code works once. When only the step after it failed, that is all there is to repeat.
    if (!confirmed) {
      updateSms(attempt, { checking: true, problem: undefined });
      try {
        await confirm(form.code);
      } catch (caught) {
        failSms(attempt, caught);
        return;
      }
      updateSms(attempt, { checking: false, confirmed: true });
    }
    finish();
  }

  function finish() {
    if (!identity) return;
    onComplete({
      identity,
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      preferredName: form.preferredName.trim(),
      gender: form.gender,
      dateOfBirth: [
        form.birthYear,
        form.birthMonth.padStart(2, "0"),
        form.birthDay.padStart(2, "0"),
      ].join("-"),
    });
  }

  const label = "mb-1.5 block text-sm font-medium";
  const sending = !sms?.confirm && !sms?.problem;
  // What went wrong with one number says nothing about the next.
  const problem = step === 3 ? (sms?.problem ?? (sms?.confirmed ? error : null)) : error;
  const failure = problem && (
    <p role="alert" className="mt-3 text-sm text-danger">
      {problem}
    </p>
  );

  return (
    <div className="grid min-h-dvh max-lg:grid-rows-[auto_1fr] lg:grid-cols-[2fr_3fr]">
      <div className="flex items-center gap-4 bg-navy px-6 py-4 text-gold-pale lg:sticky lg:top-0 lg:h-dvh lg:flex-col lg:items-start lg:justify-center lg:gap-8 lg:px-16">
        <span className="lg:hidden">
          <Seal size={40} />
        </span>
        <span className="max-lg:hidden">
          <Seal size={112} />
        </span>
        <p className="font-display text-2xl font-semibold lg:text-6xl lg:font-medium">
          Bella.ai
        </p>
        <p className="max-w-sm text-lg text-balance max-lg:hidden">
          A companion for family and close friends
        </p>
      </div>

      <main className="mx-auto w-full max-w-lg self-center px-5 py-8 lg:py-16">
        {step === 1 && (
          <Step number={1} title="Sign in or create your account">
            <button
              className="btn btn-plain w-full"
              disabled={busy}
              onClick={async () => {
                const person = await onSignIn();
                if (!person) return;
                setIdentity(person);
                setSms(null);
                change({ firstName: person.firstName, lastName: person.lastName });
                setStep(2);
              }}
            >
              <svg aria-hidden width="18" height="18" viewBox="0 0 24 24">
                <path
                  fill="#4285F4"
                  d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                />
                <path
                  fill="#34A853"
                  d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                />
                <path
                  fill="#FBBC05"
                  d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                />
                <path
                  fill="#EA4335"
                  d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                />
              </svg>
              {busy ? "One moment…" : "Continue with Google"}
            </button>
            {failure}
            {!firebase && (
              <p className="mt-4 text-sm text-ink-2">
                Google is not connected here. This button makes a test account that
                belongs to this browser.
              </p>
            )}
            <p className="mt-6 text-sm text-ink-2">
              Continuing shares your name and email with Bella, so she can recognise you.
              Bella is only for people aged {MINIMUM_AGE} or over.
            </p>
            <p className="mt-3 flex gap-4 text-sm">
              <LegalLink to="privacy">Privacy Notice</LegalLink>
              <LegalLink to="terms">Terms of Use</LegalLink>
            </p>
          </Step>
        )}

        {step === 2 && (
          <Step number={2} title="Tell Bella who you are">
            <form noValidate onSubmit={submit} className="flex flex-col gap-5">
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="firstName" className={label}>
                    First name
                  </label>
                  <input
                    {...field("firstName")}
                    autoFocus
                    className="field"
                    autoComplete="given-name"
                    maxLength={NAME_LENGTH}
                  />
                  <Problem id="firstName">{errors.firstName}</Problem>
                </div>
                <div>
                  <label htmlFor="lastName" className={label}>
                    Last name
                  </label>
                  <input
                    {...field("lastName")}
                    className="field"
                    autoComplete="family-name"
                    maxLength={NAME_LENGTH}
                  />
                  <Problem id="lastName">{errors.lastName}</Problem>
                </div>
              </div>

              <div>
                <label htmlFor="preferredName" className={label}>
                  What should Bella call you?
                </label>
                <input
                  {...field("preferredName")}
                  className="field"
                  autoComplete="nickname"
                  maxLength={NAME_LENGTH}
                />
                <Problem id="preferredName">{errors.preferredName}</Problem>
              </div>

              <div>
                <label htmlFor="gender" className={label}>
                  Gender
                </label>
                <select {...field("gender")} className="field">
                  <option value="" disabled>
                    Choose
                  </option>
                  {Object.entries(GENDERS).map(([value, text]) => (
                    <option key={value} value={value}>
                      {text}
                    </option>
                  ))}
                </select>
                <Problem id="gender">{errors.gender}</Problem>
              </div>

              <fieldset>
                <legend className={label}>Mobile number</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  <select {...field("country")} className="field" aria-label="Country">
                    {COUNTRIES.map(({ code, label }) => (
                      <option key={code} value={code}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    {...field("mobile")}
                    onChange={(event) => typeMobile(event.target.value)}
                    type="tel"
                    className="field tabular-nums"
                    aria-label="Mobile number"
                    autoComplete="tel"
                    maxLength={25}
                  />
                </div>
                <Problem id="mobile">{errors.mobile}</Problem>
                {firebase && (
                  <p className="mt-1.5 text-sm text-ink-2">
                    Google texts a code to this number, to check that it is yours. Your
                    operator may charge for the message.
                  </p>
                )}
              </fieldset>

              <fieldset>
                <legend className={label}>Date of birth</legend>
                <div className="flex gap-3">
                  {(
                    [
                      ["birthDay", "Day", "bday-day", "birthMonth"],
                      ["birthMonth", "Month", "bday-month", "birthYear"],
                      ["birthYear", "Year", "bday-year", undefined],
                    ] as const
                  ).map(([name, text, autoComplete, next]) => (
                    <div key={name} className={next ? "w-16" : "w-24"}>
                      <label htmlFor={name} className="mb-1 block text-sm text-ink-2">
                        {text}
                      </label>
                      <input
                        {...datePart(name, next)}
                        className="field tabular-nums"
                        inputMode="numeric"
                        autoComplete={autoComplete}
                      />
                    </div>
                  ))}
                </div>
                <Problem id="birthDay">{errors.birthDay}</Problem>
              </fieldset>

              <div>
                {/* Never ticked in advance: that would not be consent. */}
                <label className="flex items-start gap-3 text-sm text-ink-2">
                  <input
                    id="agreed"
                    type="checkbox"
                    className="mt-0.5 size-5 shrink-0 accent-gold-ink"
                    checked={form.agreed}
                    aria-invalid={Boolean(errors.agreed)}
                    aria-describedby={errors.agreed ? "agreed-problem" : undefined}
                    onChange={(event) => change({ agreed: event.target.checked })}
                  />
                  <span>
                    I agree that Bella may store these details and our conversations, so
                    she can recognise me and remember what we talk about. I can ask for
                    all of it to be deleted at any time. I have read the{" "}
                    <LegalLink to="privacy">Privacy Notice</LegalLink> and the{" "}
                    <LegalLink to="terms">Terms of Use</LegalLink>.
                  </span>
                </label>
                <Problem id="agreed">{errors.agreed}</Problem>
              </div>

              <button className="btn btn-primary mt-1">Continue</button>
              <p className="text-center text-sm text-ink-3">{identity?.label}</p>
              {firebase && (
                <button
                  type="button"
                  className="btn text-ink-2"
                  onClick={() => setStep(1)}
                >
                  Use another account
                </button>
              )}
            </form>
          </Step>
        )}

        {step === 3 && (
          <Step number={3} title="Check your mobile number">
            <form noValidate onSubmit={submit} className="flex flex-col gap-5">
              <div>
                <label htmlFor="code" className={label}>
                  Code for {mobile?.formatInternational()}
                </label>
                <input
                  {...field("code", true)}
                  autoFocus
                  className="field text-center tracking-[0.3em] tabular-nums"
                  inputMode="numeric"
                  maxLength={6}
                  autoComplete="one-time-code"
                />
                <Problem id="code">{errors.code}</Problem>
                <p role="status" className="mt-2 text-sm text-ink-2">
                  {!firebase
                    ? `No message is sent with the test sign-in. Use ${TEST_CODE}.`
                    : sending
                      ? "Sending your code. On mobile data this can take a few seconds."
                      : sms?.confirm &&
                        "The code is on its way in a text message. If it has not come after half a minute, you can ask for a new one."}
                </p>
              </div>
              {failure}
              <button
                className="btn btn-primary"
                disabled={busy || sms?.checking || sms?.refused || !sms?.confirm}
              >
                {sending
                  ? "Sending your code…"
                  : busy || sms?.checking
                    ? "One moment…"
                    : "Start talking to Bella"}
              </button>
              {sms?.mayResend && !sms.refused && !sms.confirmed && (
                <button
                  type="button"
                  className="btn btn-plain"
                  disabled={sms.checking}
                  onClick={() => void sendCode()}
                >
                  Send a new code
                </button>
              )}
              <button
                type="button"
                className="btn text-ink-2"
                disabled={busy || sms?.checking}
                onClick={() => setStep(2)}
              >
                Change my details
              </button>
            </form>
          </Step>
        )}
      </main>
    </div>
  );
}
