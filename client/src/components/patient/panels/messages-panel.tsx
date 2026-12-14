"use client";
import { PatientHeader } from "@/components/patient/patient-header";

export function MessagesPanel() {
  return (
    <section>
      <PatientHeader
        title="Messages"
        note="Care team messaging is currently unavailable."
      />
      <p className="max-w-xl p-6 text-sm text-muted-foreground">
        Please contact your clinic directly. This page cannot send or receive
        messages.
      </p>
    </section>
  );
}
