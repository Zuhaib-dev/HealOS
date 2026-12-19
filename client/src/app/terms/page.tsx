import { createPageMetadata } from "@/lib/seo/metadata";
import { PatientPolicy } from "../patient-policy";

export const metadata = createPageMetadata(
  "Terms of service",
  "Terms for using HealOS Patient on the web and Android.",
  { canonical: "/terms" },
);
export default function TermsPage() {
  return (
    <PatientPolicy
      title="Terms of service"
      intro="These terms cover your use of HealOS Patient to manage visits, communicate with a care team and access records. Review them before using the service."
      sections={[
        [
          "Your account",
          "Use an account you are authorized to access. Keep your contact details accurate and protect your password, verification codes and device lock. Report suspected unauthorized access promptly.",
        ],
        [
          "Care and urgent situations",
          "Messages, bookings and video requests may take time to reach your provider. For emergencies contact local emergency services immediately. Confirm care decisions and questions about your results with a qualified clinician.",
        ],
        [
          "Visits and payments",
          "Check the clinician, date, time and fee before confirming. Your provider determines availability and applicable cancellation and refund terms. If a payment is interrupted, check your invoice and transaction history before trying again. Contact billing about discrepancies.",
        ],
        [
          "Records and AI",
          "Only upload information you have permission to share. AI summaries can omit details or contain errors. Check the original record and consult your clinician before acting on a summary.",
        ],
        [
          "Acceptable use and availability",
          "Respect other people’s privacy. Do not impersonate another person, bypass access controls or disrupt the service. Connectivity, maintenance and device settings can interrupt calls or delay notifications. Check your appointment details directly with your provider if needed.",
        ],
      ]}
    />
  );
}
