import type { Metadata } from "next";

import { MINIMUM_AGE } from "@/lib/age";
import { LEGAL_VERSION } from "@/lib/legal";

/**
 * What people agree to when they sign up. It has to describe what the code really does: when
 * Bella starts to store or send something else, change the text here and `LEGAL_VERSION`.
 */

export const metadata: Metadata = { title: "Privacy and terms" };

const CONTACT = "support.bella.ai@gmail.com";

const heading: React.CSSProperties = {
  fontFamily: "var(--font-display), serif",
  fontSize: 30,
  fontWeight: 600,
  margin: "36px 0 8px",
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section style={{ marginTop: 22 }}>
      <h2 style={{ fontSize: 16, fontWeight: 600, marginBottom: 6 }}>{title}</h2>
      {children}
    </section>
  );
}

function List({ items }: { items: string[] }) {
  return (
    <ul style={{ listStyle: "disc", paddingLeft: 20 }}>
      {items.map((item) => (
        <li key={item} style={{ marginBottom: 6 }}>
          {item}
        </li>
      ))}
    </ul>
  );
}

const contactLink = (
  <a href={`mailto:${CONTACT}`} style={{ textDecoration: "underline" }}>
    {CONTACT}
  </a>
);

export default function LegalPage() {
  return (
    // The stylesheet stops the body from scrolling, so this page scrolls by itself.
    <main
      style={{
        height: "100dvh",
        overflowY: "auto",
        background: "#FAF8F4",
        color: "#0B2545",
        fontSize: 15,
        lineHeight: 1.7,
      }}
    >
      <article style={{ maxWidth: 680, margin: "0 auto", padding: "12px 20px 64px" }}>
        <h1 id="privacy" style={heading}>
          Privacy Notice
        </h1>
        <p>Version {LEGAL_VERSION}</p>

        <p style={{ marginTop: 14 }}>
          Bella is a personal project, built and run by Savio Abraham for family and close
          friends. This notice says what Bella keeps about you, why, and who else handles
          it.
        </p>

        <Section title="What Bella keeps">
          <List
            items={[
              "What you enter when you sign up: your name, the name you want to be called, your gender, date of birth and mobile number. Your email address comes from your Google account.",
              "Your conversations, and the summaries Bella makes of long ones.",
              "Your time zone, taken from your browser each time you open Bella, so that she knows what time it is where you are.",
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
            Google signs you in, and Google&apos;s Gemini service writes Bella&apos;s
            replies. For each reply, Google receives your message, the conversation so far
            or a summary of its older part, the name you want to be called and your local
            time. Your date of birth, gender, mobile number and email address are not sent
            with it.
          </p>
        </Section>

        <Section title="How long">
          <p>
            Until you delete it. A conversation you delete is removed from Bella&apos;s
            database at once and cannot be brought back.
          </p>
        </Section>

        <Section title="Your rights">
          <p>
            You can ask to see your data, get a copy, correct it or have all of it
            deleted, and you can withdraw your consent. Bella has no button for this yet,
            so write to {contactLink}. If you are not satisfied with the answer, you can
            complain to the Data Protection Board of India or to the data protection
            authority where you live.
          </p>
        </Section>

        <Section title="Age">
          <p>
            Bella is only for people aged {MINIMUM_AGE} or over, because Google does not
            allow its Gemini service to be used for anyone younger.
          </p>
        </Section>

        <h1 id="terms" style={{ ...heading, marginTop: 56 }}>
          Terms of Use
        </h1>
        <p>Version {LEGAL_VERSION}</p>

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
