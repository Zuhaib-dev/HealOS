# HealOS Patient design

## Patient dashboard

Use a quiet clinical dashboard for the Android-first patient app. Home starts with the next visit, then shows booking, messages, reports and bills. Appointments use a timeline, records use document rows, and the profile opens on a readable summary with a separate editing state. Results highlight the lab’s own flags and ranges. Clinical content uses plain, high-contrast typography. Use illustrations on sign-in and empty states. Use Home, Care, Records, Health and Profile as the five tabs. Keep Upcoming and History under Care, Android Back and a visible Back action. Put sign-out and local feedback settings under Profile.

## Shared system

Use the heart and pulse mark in evergreen and mint. Use warm white backgrounds, deep evergreen text, a pale mint appointment panel and mint selection. Reserve amber for pending states and red for cancelled or destructive states. Every status also has text. Use bundled DM Sans with a platform fallback, large upright titles and tabular numerals for time and money. Use Lucide icons from a single component with visible labels on primary actions.

Use `theme.ts` for color, core typography, geometry and motion. Use 20-point gutters, 48-point touch targets and wider content limits on tablets. Stack or wrap controls as text scales. Keep clinical copy, amounts and state labels visible without truncation.

## Interaction

Use native scrolling, virtualized lists and opacity or short translation for page transitions. Respect the OS reduce-motion setting. Provide distinct selection and success haptics. Play a short local tone only for confirmed actions, when sounds are enabled under Profile and when the device allows audio. The setting starts off and stores only a device preference. No playback in the privacy cover or during a video visit.
