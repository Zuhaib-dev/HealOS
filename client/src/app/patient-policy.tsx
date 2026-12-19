import Link from "next/link";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";

export function PatientPolicy({
  title,
  intro,
  sections,
}: {
  title: string;
  intro: string;
  sections: [string, string][];
}) {
  return (
    <div className="bg-background min-h-screen">
      <SiteHeader />
      <main className="mx-auto max-w-3xl px-6 pb-24 pt-36">
        <p className="mono-label text-primary">
          HealOS Patient · Web and Android
        </p>
        <h1 className="font-display mt-5 text-5xl tracking-tight">{title}</h1>
        <p className="mt-6 text-lg leading-relaxed">{intro}</p>
        {sections.map(([heading, body]) => (
          <section key={heading} className="border-border mt-8 border-t pt-6">
            <h2 className="font-display text-2xl">{heading}</h2>
            <p className="text-muted-foreground mt-3 leading-7">{body}</p>
          </section>
        ))}
        <section className="bg-muted mt-10 rounded-2xl p-6">
          <h2 className="text-xl font-semibold">
            Privacy and account deletion
          </h2>
          <p className="mt-3 leading-7">
            Use the{" "}
            <Link className="underline" href="/contact#patient-privacy">
              patient privacy contact
            </Link>{" "}
            to request access, a correction or deletion of your account. Specify
            the request type only. Keep medical details, identity documents and
            passwords out of email. We may need to verify your identity before
            acting.
          </p>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
