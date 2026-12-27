"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";

import { MINIMUM_AGE, ageOn } from "@/lib/age";
import { api, type Consent, type Profile } from "@/lib/client";
import { GENDERS, nameProblem } from "@/lib/signup";
import { Problem } from "@/components/gate";
import { Icon } from "@/components/icon";
import { Modal } from "@/components/modal";

const formOf = (profile: Profile) => ({
  preferred_name: profile.preferred_name ?? "",
  full_name: profile.full_name ?? "",
  gender: profile.gender ?? "",
  date_of_birth: profile.date_of_birth ?? "",
});
type Form = ReturnType<typeof formOf>;

function problemsWith(form: Form): Partial<Form> {
  const [year, month, day] = form.date_of_birth.split("-").map(Number);
  const age = ageOn(new Date(), year ?? NaN, month ?? NaN, day ?? NaN);
  return {
    preferred_name: nameProblem(form.preferred_name, "Enter the name Bella should use"),
    full_name: nameProblem(form.full_name, "Enter your full name"),
    gender: form.gender ? undefined : "Choose an option",
    date_of_birth:
      age === null || age < MINIMUM_AGE || age > 120
        ? `Enter your real date of birth. Bella is only for people aged ${MINIMUM_AGE} or over`
        : undefined,
  };
}

const dateOf = (moment: string) =>
  new Date(moment).toLocaleDateString("en-GB", { dateStyle: "long" });

export function MyProfile({
  token,
  onSaved,
  onClose,
}: {
  token: string;
  /** The name is on the page behind this dialog too. */
  onSaved: (preferredName: string | null) => void;
  onClose: () => void;
}) {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notice, setNotice] = useState<Consent>();
  const [form, setForm] = useState<Form | null>(null);
  /** Nobody is corrected before the first attempt to save. */
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const [mine, consents] = await Promise.all([
        api.readProfile(token),
        api.listConsents(token),
      ]);
      setProfile(mine);
      setForm(formOf(mine));
      setNotice(consents.find(({ kind, granted }) => kind === "privacy" && granted));
    } catch {
      setError("Your profile could not be loaded.");
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load]);

  const problems = form ? problemsWith(form) : {};

  function field(name: keyof Form) {
    const problem = checked && problems[name];
    return {
      id: `profile-${name}`,
      className: "field",
      value: form?.[name],
      "aria-invalid": Boolean(problem),
      "aria-describedby": problem ? `profile-${name}-problem` : undefined,
      onChange: (event: { target: { value: string } }) => {
        setSaved(null);
        setForm((current) => current && { ...current, [name]: event.target.value });
      },
    };
  }

  const problemOf = (name: keyof Form) => (
    <Problem id={`profile-${name}`}>{checked ? problems[name] : undefined}</Problem>
  );

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!form) return;
    setChecked(true);
    const wrong = (Object.keys(form) as (keyof Form)[]).find((name) => problems[name]);
    if (wrong) {
      document.getElementById(`profile-${wrong}`)?.focus();
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const mine = await api.updateProfile(token, form);
      setSaved(
        mine.preferred_name === profile?.preferred_name
          ? "Saved."
          : `Saved. Bella will call you ${mine.preferred_name} from now on.`,
      );
      setProfile(mine);
      setForm(formOf(mine));
      onSaved(mine.preferred_name);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  const label = "mb-1.5 block text-sm font-medium";
  const details: [string, string | null | undefined][] = [
    ["Email address, from your Google account", profile?.email],
    ["Mobile number", profile?.phone_e164],
    ["Member since", profile && dateOf(profile.created_at)],
    [
      "You agreed to the privacy notice",
      notice && `${dateOf(notice.granted_at)}, version ${notice.version}`,
    ],
  ];

  return (
    <Modal
      label="My Profile"
      onClose={onClose}
      className="my-auto max-h-[85dvh] w-[min(560px,calc(100vw-24px))] overflow-hidden open:flex open:flex-col"
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-line py-3 pr-2 pl-5">
        <h2 className="flex-1 font-display text-2xl font-semibold">My Profile</h2>
        <button className="icon-btn" onClick={onClose} aria-label="Close my profile">
          <Icon name="close" />
        </button>
      </div>

      <div className="overflow-y-auto p-5">
        {profile && form ? (
          <>
            <div className="flex items-center gap-4">
              <span
                aria-hidden
                className="grid size-14 shrink-0 place-items-center rounded-full bg-you font-display text-2xl font-semibold text-on-you"
              >
                {(profile.preferred_name ?? "You").slice(0, 1).toUpperCase()}
              </span>
              <div>
                <p className="truncate text-lg font-medium">{profile.preferred_name}</p>
                <p className="text-sm text-ink-2">{profile.display_id}</p>
              </div>
            </div>

            <form noValidate onSubmit={save} className="mt-6 flex flex-col gap-5">
              <div>
                <label htmlFor="profile-preferred_name" className={label}>
                  What Bella calls you
                </label>
                <input
                  {...field("preferred_name")}
                  autoComplete="nickname"
                  maxLength={100}
                />
                {problemOf("preferred_name")}
              </div>
              <div>
                <label htmlFor="profile-full_name" className={label}>
                  Full name
                </label>
                <input {...field("full_name")} autoComplete="name" maxLength={200} />
                {problemOf("full_name")}
              </div>
              <div className="grid gap-5 sm:grid-cols-2">
                <div>
                  <label htmlFor="profile-gender" className={label}>
                    Gender
                  </label>
                  <select {...field("gender")}>
                    <option value="" disabled>
                      Choose
                    </option>
                    {Object.entries(GENDERS).map(([value, text]) => (
                      <option key={value} value={value}>
                        {text}
                      </option>
                    ))}
                  </select>
                  {problemOf("gender")}
                </div>
                <div>
                  <label htmlFor="profile-date_of_birth" className={label}>
                    Date of birth
                  </label>
                  <input {...field("date_of_birth")} type="date" autoComplete="bday" />
                  {problemOf("date_of_birth")}
                </div>
              </div>
              <button className="btn btn-primary self-start" disabled={busy}>
                {busy ? "One moment…" : "Save"}
              </button>
            </form>
          </>
        ) : (
          !error && (
            <p role="status" className="text-ink-2">
              One moment…
            </p>
          )
        )}

        <p role="status" className="mt-3">
          {saved}
        </p>
        {error && (
          <div role="alert">
            <p className="text-danger">{error}</p>
            {!profile && (
              <button className="btn btn-plain mt-3" onClick={load}>
                Try again
              </button>
            )}
          </div>
        )}

        {profile && (
          <dl className="mt-3 border-t border-line pt-4">
            {details
              .filter(([, value]) => value)
              .map(([term, value]) => (
                <div key={term} className="py-1.5">
                  <dt className="text-sm text-ink-2">{term}</dt>
                  <dd className="wrap-anywhere">{value}</dd>
                </div>
              ))}
          </dl>
        )}
      </div>
    </Modal>
  );
}
