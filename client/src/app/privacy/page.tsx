import { createPageMetadata } from "@/lib/seo/metadata";
import { PatientPolicy } from "../patient-policy";

export const metadata = createPageMetadata(
  "Privacy policy",
  "How HealOS Patient uses account, care and device information.",
  { canonical: "/privacy" },
);
export default function PrivacyPage() {
  return (
    <PatientPolicy
      title="Privacy policy"
      intro="HealOS connects you with your care team. This page explains what information moves between your device, HealOS and the services that support your care."
      sections={[
        [
          "Account and Google Sign-In",
          "When you choose Google, HealOS verifies your Google identity token and uses your Google account identifier, verified email and available profile information such as your name and photo to create, link or sign in to your account. We store account details with your profile. Care staff with access to your profile can see identifying details. You can revoke Google access in your Google Account settings. Revoking access does not delete your HealOS account.",
        ],
        [
          "Care and billing",
          "HealOS stores profile details, appointments, messages, uploaded records, test results, readings and billing history so you and authorized staff can coordinate care. Hosting, storage, communication and video services process information needed for those features. Razorpay processes supported online payments. HealOS uses transaction references and payment status to reconcile your bill.",
        ],
        [
          "Optional AI features",
          "When you ask for AI help, HealOS sends the relevant material to Google Gemini. Depending on the task this can include report files, your question and prior exchange, profile keywords or health readings. A report can contain identifying details. You can view your records without using AI.",
        ],
        [
          "Device permissions and alerts",
          "Video calls can use your camera and microphone. Uploads use files you select. If you enable push alerts, HealOS stores a device notification token and uses Expo and Firebase to deliver alerts. Reminders and alerts may appear on your lock screen. You can change permissions in Android settings. Your device handles biometric checks.",
        ],
        [
          "Storage and retention",
          "The app stores session credentials on your device to keep you signed in. Sign out on shared devices. HealOS keeps account and care information to operate the service, audit access and maintain care and billing records. Deleting the app leaves server records intact. Account deletion may leave records your provider must retain, including clinical, financial and audit records. Ask your provider about retention for your records.",
        ],
      ]}
    />
  );
}
