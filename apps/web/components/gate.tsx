"use client";

import { useEffect, useState, type FormEvent } from "react";

import { MINIMUM_AGE, ageOn } from "@/lib/age";
import { prepareGoogle, type FirebaseSettings } from "@/lib/google";
import type { Identity } from "@/lib/identity";
import { Seal } from "@/components/seal";

/**
 * Signing up: choose a Google account, then fill in the form. Whoever has done so before
 * goes straight in after the first step.
 *
 * Without a Firebase project the button makes a test account instead, and a third step
 * stands in for checking the mobile number. With one, the number is not asked for: the API
 * takes it only from the provider, and nothing texts a code yet.
 */

const DEV_CODE = "123456";

const COUNTRIES = [
  { name: "India", code: "+91", digits: 10 },
  { name: "United States", code: "+1", digits: 10 },
  { name: "United Kingdom", code: "+44", digits: 10 },
  { name: "United Arab Emirates", code: "+971", digits: 9 },
  { name: "Singapore", code: "+65", digits: 8 },
  { name: "Australia", code: "+61", digits: 9 },
  { name: "Canada", code: "+1", digits: 10 },
  { name: "Germany", code: "+49", digits: 11 },
] as const;

export interface Registration {
  identity: Identity;
  firstName: string;
  lastName: string;
  preferredName: string;
  gender: string;
  phone?: string;
  dateOfBirth: string;
}

const EMPTY = {
  firstName: "",
  lastName: "",
  preferredName: "",
  gender: "",
  country: "India",
  mobile: "",
  day: "",
  month: "",
  year: "",
  agreed: false,
  code: "",
};
type Form = typeof EMPTY;
/** By the id of the field to go back to. */
type Errors = Partial<Record<keyof Form, string>>;

function problemsWith(form: Form, asksMobile: boolean): Errors {
  const errors: Errors = {};
  if (!form.firstName.trim()) errors.firstName = "Enter your first name";
  if (!form.lastName.trim()) errors.lastName = "Enter your last name";
  if (!form.preferredName.trim()) {
    errors.preferredName = "Enter the name Bella should use";
  }
  if (!form.gender) errors.gender = "Choose an option";

  const { digits } = countryOf(form);
  if (asksMobile && form.mobile.length !== digits) {
    errors.mobile = `A number in ${form.country} has ${digits} digits`;
  }

  const age = ageOn(new Date(), Number(form.year), Number(form.month), Number(form.day));
  if (age === null || age < 0 || age > 120) {
    errors.day = "Enter a real date, such as 17 5 1990";
  } else if (age < MINIMUM_AGE) {
    errors.day = `Bella is only for people aged ${MINIMUM_AGE} or over, so you cannot sign up`;
  }

  if (!form.agreed) errors.agreed = "Tick the box to agree before you continue";
  return errors;
}

const countryOf = (form: Form) =>
  COUNTRIES.find((country) => country.name === form.country) ?? COUNTRIES[0];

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

function Problem({ id, children }: { id: string; children?: string }) {
  if (!children) return null;
  return (
    <p id={`${id}-problem`} className="mt-1.5 text-sm text-danger">
      {children}
    </p>
  );
}

function Step({
  number,
  of,
  title,
  children,
}: {
  number: number;
  of: number;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <>
      <p className="text-sm text-ink-3">
        Step {number} of {of}
      </p>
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
  const [errors, setErrors] = useState<Errors>({});

  const steps = firebase ? 2 : 3;

  useEffect(() => {
    if (firebase) void prepareGoogle(firebase);
  }, [firebase]);

  // Straight to the first thing that needs fixing.
  useEffect(() => {
    const [first] = Object.keys(errors);
    if (first) document.getElementById(first)?.focus();
  }, [errors]);

  function change(patch: Partial<Form>) {
    setForm((current) => ({ ...current, ...patch }));
  }

  /** What every field shares: its value, and its problem in a way a screen reader finds. */
  function field(name: Exclude<keyof Form, "agreed">, digitsOnly = false) {
    return {
      id: name,
      value: form[name],
      "aria-invalid": Boolean(errors[name]),
      "aria-describedby": errors[name] ? `${name}-problem` : undefined,
      onChange: (event: { target: { value: string } }) =>
        change({
          [name]: digitsOnly ? event.target.value.replace(/\D/g, "") : event.target.value,
        }),
    };
  }

  function submitProfile(event: FormEvent) {
    event.preventDefault();
    const found = problemsWith(form, !firebase);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    if (firebase) finish();
    else setStep(3);
  }

  function submitCode(event: FormEvent) {
    event.preventDefault();
    if (form.code !== DEV_CODE) {
      setErrors({ code: `That code is not right. The test code is ${DEV_CODE}.` });
      return;
    }
    setErrors({});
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
      phone: firebase ? undefined : `${countryOf(form).code}${form.mobile}`,
      dateOfBirth: [
        form.year,
        form.month.padStart(2, "0"),
        form.day.padStart(2, "0"),
      ].join("-"),
    });
  }

  const label = "mb-1.5 block text-sm font-medium";
  const start = busy ? "One moment…" : "Start talking to Bella";
  const failure = error && (
    <p role="alert" className="mt-3 text-sm text-danger">
      {error}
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
          <Step number={1} of={steps} title="Sign in or create your account">
            <button
              className="btn btn-plain w-full"
              disabled={busy}
              onClick={async () => {
                const person = await onSignIn();
                if (!person) return;
                setIdentity(person);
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
          <Step number={2} of={steps} title="Tell Bella who you are">
            <form noValidate onSubmit={submitProfile} className="flex flex-col gap-5">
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
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="non_binary">Non-binary</option>
                  <option value="prefer_not">Prefer not to say</option>
                </select>
                <Problem id="gender">{errors.gender}</Problem>
              </div>

              {!firebase && (
                <fieldset>
                  <legend className={label}>Mobile number</legend>
                  <div className="flex gap-2">
                    <select
                      {...field("country")}
                      className="field max-w-40"
                      aria-label="Country"
                    >
                      {COUNTRIES.map(({ name, code }) => (
                        <option key={name} value={name}>
                          {code} {name}
                        </option>
                      ))}
                    </select>
                    <input
                      {...field("mobile", true)}
                      type="tel"
                      className="field tabular-nums"
                      aria-label="Mobile number"
                      autoComplete="tel-national"
                    />
                  </div>
                  <Problem id="mobile">{errors.mobile}</Problem>
                </fieldset>
              )}

              <fieldset>
                <legend className={label}>Date of birth</legend>
                <div className="flex gap-3">
                  {(
                    [
                      ["day", "Day", 2, "bday-day"],
                      ["month", "Month", 2, "bday-month"],
                      ["year", "Year", 4, "bday-year"],
                    ] as const
                  ).map(([name, text, length, autoComplete]) => (
                    <div key={name} className={length === 4 ? "w-24" : "w-16"}>
                      <label htmlFor={name} className="mb-1 block text-sm text-ink-2">
                        {text}
                      </label>
                      <input
                        {...field(name, true)}
                        className="field tabular-nums"
                        inputMode="numeric"
                        maxLength={length}
                        autoComplete={autoComplete}
                      />
                    </div>
                  ))}
                </div>
                <Problem id="day">{errors.day}</Problem>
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

              {firebase && failure}
              <button className="btn btn-primary mt-1" disabled={busy}>
                {firebase ? start : "Continue"}
              </button>
              <p className="text-center text-sm text-ink-3">{identity?.label}</p>
              {firebase && (
                <button
                  type="button"
                  className="btn text-ink-2"
                  disabled={busy}
                  onClick={() => setStep(1)}
                >
                  Use another account
                </button>
              )}
            </form>
          </Step>
        )}

        {step === 3 && (
          <Step number={3} of={steps} title="Check your mobile number">
            <form noValidate onSubmit={submitCode} className="flex flex-col gap-5">
              <div>
                <label htmlFor="code" className={label}>
                  Code for {countryOf(form).code} {form.mobile}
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
                <p className="mt-2 text-sm text-ink-2">
                  No message is sent while Bella is being built. Use {DEV_CODE}.
                </p>
              </div>
              {failure}
              <button className="btn btn-primary" disabled={busy}>
                {start}
              </button>
              <button type="button" className="btn text-ink-2" onClick={() => setStep(2)}>
                Change my details
              </button>
            </form>
          </Step>
        )}
      </main>
    </div>
  );
}
