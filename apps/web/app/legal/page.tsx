import type { Metadata } from "next";

import { MINIMUM_AGE } from "@/lib/age";
import { LEGAL_VERSION } from "@/lib/legal";

/**
 * What people agree to when they sign up. It has to describe what the code really does: when
 * Bella starts to store or send something else, change the text here and `LEGAL_VERSION`.
 */

export const metadata: Metadata = { title: "Privacy and terms" };

const CONTACT = "support.bella.ai@gmail.com";

const heading = "font-display text-5xl font-medium scroll-mt-8";

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <h2 className="mb-2 text-lg font-medium">{title}</h2>
      {children}
    </section>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-2 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

const contactLink = (
  <a href={`mailto:${CONTACT}`} className="text-gold-ink underline underline-offset-2">
    {CONTACT}
  </a>
);

export default function LegalPage() {
  return (
    <main className="mx-auto max-w-2xl px-5 py-12 leading-relaxed md:py-20">
      <article>
        <h1 id="privacy" className={heading}>
          Privacy Notice
        </h1>
        <p className="mt-2 text-sm text-ink-3">Version {LEGAL_VERSION}</p>

        <p className="mt-6">
          Bella is a personal project, built and run by Savio Abraham for family and close
          friends. This notice says what Bella keeps about you, why, and who else handles
          it.
        </p>

        <Section title="What Bella keeps">
          <List
            items={[
              "What you enter when you sign up: your name, the name you want to be called, your gender, date of birth and mobile number. Your email address comes from your Google account.",
              "Your conversations, and the summaries Bella makes of long ones.",
              "What Bella remembers about you: lasting facts that you tell her, such as who is in your life and what you like. She should store facts about health, grief, money, faith and similar matters only when you ask her to. An AI model makes that choice and can be wrong, so look at My Memory now and then.",
              "Your time zone, taken from your browser each time you open Bella, so that she knows what time it is where you are.",
              "The language Bella should reply in, if you picked one, and the feedback you send.",
              "If you ask for the weather: which town you picked, or that you want it for where you are. This stays in your browser and is removed when you sign out. Bella does not store where you are.",
              "When you signed in and with which browser. Your internet address is kept only as a scrambled code, not as the address itself.",
              "Which version of this notice you agreed to, and when.",
            ]}
          />
        </Section>

        <Section title="Why">
          <p>
            So that Bella can recognise you, hold a conversation and remember what was
            said. Your details are not used for advertising, and they are not sold.
          </p>
        </Section>

        <Section title="Who else handles it">
          <p>
            Bella runs on a server in Europe that is rented from Contabo, a German
            company. What she keeps about you is stored there.
          </p>
          <p className="mt-3">
            Google signs you in. It also texts a code to your mobile number, to check that
            the number is yours. Google stores the number and uses it to prevent spam and
            abuse in its services.
          </p>
          <p className="mt-3">
            Google&apos;s Gemini service writes Bella&apos;s replies, names and summarises
            your conversations, and picks out what to remember. For this, Google receives
            your message, the conversation so far or a summary of its older part, what
            Bella remembers about you, the name you want to be called, the language you
            picked and your local time. Your date of birth, gender, mobile number and
            email address are not sent with it.
          </p>
          <p className="mt-3">
            If you ask for the weather, Bella sends the place to Open-Meteo, which has the
            forecast. If that place is where you are, she also sends it to OpenStreetMap
            to learn what it is called. Your position is rounded to about a kilometre
            first, and neither service is told who is asking. Bella keeps their answers
            for a while, the weather for 15 minutes and the names of places for a week,
            without a link to you. The name of a town you search for goes to Open-Meteo
            too.
          </p>
          <p className="mt-3">
            Feedback goes to Savio by email, with your name, your Bella ID and your email
            address, so that you can get an answer. Your conversations are not sent along.
          </p>
        </Section>

        <Section title="How long">
          <p>
            Until you delete it. A conversation you delete is removed from Bella&apos;s
            database at once, and you cannot bring it back. What Bella remembers from it
            stays until you delete that too, in My Memory. When you delete your account,
            the same happens to everything listed above.
          </p>
          <p className="mt-3">
            Once a day, and before each update, Bella&apos;s database is copied as a
            backup on the same server. Each copy is deleted after about two weeks, so what
            you delete can stay in a backup for that long. Backups are only used to repair
            Bella.
          </p>
          <p className="mt-3">
            Three things stay after that. A security log keeps when you signed in and when
            the account was deleted, under a random number and with your internet address
            as a scrambled code. Google&apos;s sign-in service keeps your email address,
            your mobile number, your name and a link to your photo. Feedback stays in the
            mailbox it was sent to. Write to {contactLink} to have the last two removed.
          </p>
        </Section>

        <Section title="Your rights">
          <p>
            My Account, at the top right, has buttons to download a copy of your data and
            to delete your account, which also withdraws your consent. In My Profile, in
            the same place, you can correct your name, gender and date of birth. My Memory
            shows what Bella remembers. You can correct or delete it there, and stop her
            from storing anything new. To have something else corrected, write to{" "}
            {contactLink}. If you are not satisfied with the answer, you can complain to
            the Data Protection Board of India or to the data protection authority where
            you live.
          </p>
        </Section>

        <Section title="Age">
          <p>
            Bella is only for people aged {MINIMUM_AGE} or over, because Google does not
            allow its Gemini service to be used for anyone younger.
          </p>
        </Section>

        <h1 id="terms" className={`mt-20 ${heading}`}>
          Terms of Use
        </h1>
        <p className="mt-2 text-sm text-ink-3">Version {LEGAL_VERSION}</p>

        <Section title="What Bella is">
          <p>
            A personal AI companion for family and close friends. She is not a company or
            a commercial product, and using her costs nothing.
          </p>
        </Section>

        <Section title="Check what matters">
          <p>
            Bella runs on an AI model, and AI models can be wrong while sounding sure. Do
            not rely on her alone for medical, legal or financial decisions, or for
            anything else with real consequences.
          </p>
        </Section>

        <Section title="What is expected of you">
          <List
            items={[
              "Use your own account, and do not share it.",
              "Do not use Bella to harm, harass or deceive anyone.",
              "Do not enter other people's private information without their agreement.",
              "Do not type passwords, card numbers or one-time codes into a conversation.",
            ]}
          />
        </Section>

        <Section title="What is not promised">
          <p>
            Bella can be slow, wrong or unavailable, and she depends on services run by
            other companies. Keep your own copy of anything you would be sorry to lose.
          </p>
        </Section>

        <Section title="Changes">
          <p>
            These texts can change. The version at the top shows which one you are
            reading. Questions: {contactLink}.
          </p>
        </Section>
      </article>
    </main>
  );
}
