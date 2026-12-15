/* Hallmark · pre-emit critique: P4 H5 E4 S5 R5 V4 */
import Link from "next/link";
import { Download, ExternalLink, Smartphone } from "lucide-react";
import { SiteFooter } from "@/components/landing/site-footer";
import { SiteHeader } from "@/components/landing/site-header";
import { createPageMetadata } from "@/lib/seo/metadata";

const releases = "https://github.com/Zuhaib-dev/HealOS/releases";
const apk = `${releases}/latest/download/HealOS-Patient-Android.apk`;

export const metadata = createPageMetadata(
  "Install HealOS Patient for Android",
  "Download the official HealOS Patient APK and sign in with the account you use for the patient portal.",
  { canonical: "/install" },
);

export default function InstallPage() {
  return (
    <div className="bg-background flex min-h-screen flex-col overflow-x-clip">
      <SiteHeader />
      <main className="mx-auto w-full max-w-5xl flex-1 px-5 pb-24 pt-32 sm:px-8 sm:pt-40">
        <div className="border-border grid border-y lg:grid-cols-[minmax(0,1fr)_minmax(0,0.75fr)]">
          <section className="min-w-0 py-10 sm:py-14 lg:pr-12">
            <p className="mono-label text-primary flex items-center gap-2">
              <Smartphone aria-hidden="true" size={17} /> Android app
            </p>
            <h1 className="font-display mt-5 text-5xl leading-[0.98] tracking-tight [overflow-wrap:anywhere] sm:text-7xl">
              HealOS Patient
            </h1>
            <p className="text-muted-foreground mt-5 max-w-sm leading-relaxed">
              Book visits, view your records, and manage your care from your
              phone with the same account you use on the web.
            </p>
            <a
              href={apk}
              className="bg-primary text-primary-foreground hover:bg-primary/90 focus-visible:outline-ring mt-8 inline-flex min-h-12 items-center gap-3 whitespace-nowrap rounded-full px-6 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-4 active:scale-[0.98] motion-reduce:transition-none"
            >
              <Download aria-hidden="true" size={17} /> Download Android APK
            </a>
            <p className="text-muted-foreground mt-3 text-sm">
              Android 7.0 or newer · ARM64 devices
            </p>
            <a
              href={`${releases}/latest`}
              className="text-foreground mt-5 inline-flex min-h-11 items-center gap-2 whitespace-nowrap text-sm font-medium underline-offset-4 hover:underline"
            >
              View release on GitHub{" "}
              <ExternalLink aria-hidden="true" size={14} />
            </a>
          </section>

          <section
            aria-labelledby="install-steps"
            className="border-border border-t py-10 sm:py-14 lg:border-l lg:border-t-0 lg:pl-12"
          >
            <h2
              id="install-steps"
              className="font-display text-3xl tracking-tight"
            >
              Install on your phone
            </h2>
            <ol className="text-muted-foreground ml-5 mt-6 list-decimal space-y-4 text-sm leading-relaxed marker:font-semibold marker:text-primary">
              <li className="pl-2">
                Download the APK on your Android phone and open the downloaded
                file.
              </li>
              <li className="pl-2">
                If Android asks, allow installs from your browser or file
                manager for this installation. You can turn that permission off
                afterward.
              </li>
              <li className="pl-2">
                Open HealOS Patient and sign in with your verified patient
                account.
              </li>
            </ol>
            <div className="border-border mt-8 flex flex-wrap gap-x-5 gap-y-2 border-t pt-4 text-sm font-medium">
              <Link
                href="/register"
                className="inline-flex min-h-11 items-center whitespace-nowrap underline underline-offset-4"
              >
                Create an account
              </Link>
              <Link
                href="/patient"
                className="inline-flex min-h-11 items-center whitespace-nowrap underline underline-offset-4"
              >
                Use the web portal
              </Link>
            </div>
          </section>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
