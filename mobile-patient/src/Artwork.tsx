import messagesIcon from "lucide-react-native/icons/messages-square";
import bookIcon from "lucide-react-native/icons/calendar-plus";
import profileIcon from "lucide-react-native/icons/circle-user-round";
import reportsIcon from "lucide-react-native/icons/file-chart-column";
import billsIcon from "lucide-react-native/icons/receipt-text";
import consultationsIcon from "lucide-react-native/icons/clipboard-list";
import medicationsIcon from "lucide-react-native/icons/pill";
import bellIcon from "lucide-react-native/icons/bell";
import arrowIcon from "lucide-react-native/icons/chevron-right";
import backIcon from "lucide-react-native/icons/arrow-left";
import refreshIcon from "lucide-react-native/icons/refresh-cw";
import clockIcon from "lucide-react-native/icons/clock";
import homeIcon from "lucide-react-native/icons/house";
import upcomingIcon from "lucide-react-native/icons/calendar-days";
import historyIcon from "lucide-react-native/icons/history";
import recordsIcon from "lucide-react-native/icons/files";
import soundIcon from "lucide-react-native/icons/volume-2";
import silentIcon from "lucide-react-native/icons/volume-x";
import micIcon from "lucide-react-native/icons/mic";
import micOffIcon from "lucide-react-native/icons/mic-off";
import videoIcon from "lucide-react-native/icons/video";
import videoOffIcon from "lucide-react-native/icons/video-off";
import leaveIcon from "lucide-react-native/icons/phone-off";
import forwardIcon from "lucide-react-native/icons/arrow-right";
import showIcon from "lucide-react-native/icons/eye";
import hideIcon from "lucide-react-native/icons/eye-off";
import doctorIcon from "lucide-react-native/icons/stethoscope";
import shieldIcon from "lucide-react-native/icons/shield-check";
import okIcon from "lucide-react-native/icons/circle-check";
import calendarSearchIcon from "lucide-react-native/icons/calendar-search";
import signOutIcon from "lucide-react-native/icons/log-out";
import { color } from "./theme";
import Svg, { Circle, G, Path } from "react-native-svg";

// Static native counterpart of the patient portal's aperture and ECG mark.
export function HealOSMark() {
  return (
    <Svg
      width={40}
      height={40}
      viewBox="0 0 48 48"
      fill="none"
      accessible={false}
    >
      <Circle
        cx="24"
        cy="24"
        r="19.5"
        stroke={color.focus}
        strokeDasharray="2 3.1"
      />
      <Circle cx="24" cy="24" r="15" stroke={color.accent} strokeWidth="1.5" />
      <Path
        d="M9 24h5.5l2.5-6.5 3 13 3.2-9.5 2.3 3H39"
        stroke={color.deep}
        strokeWidth="2"
      />
    </Svg>
  );
}

export function Hospital() {
  return (
    <Svg
      width="100%"
      height="100%"
      viewBox="0 0 320 166"
      fill="none"
      accessible={false}
    >
      <Circle cx="217" cy="65" r="50" fill={color.gold} />
      <Path d="M6 141Q65 52 175 115T316 102V145H6Z" fill={color.pale} />
      <Path d="M1 145Q75 123 148 135Q258 83 319 145Z" fill={color.mint} />
      <G stroke={color.accent} strokeWidth="1.6" strokeLinejoin="round">
        <Path d="M69 145V79H251V145Z" fill={color.pale} />
        <Path d="M65 79V73H255V79Z" fill={color.light} />
        <Path d="M118 145V37H202V145Z" fill={color.surface} />
        <Path d="M113 37V30H207V37Z" fill={color.accent} />
        <Path
          d="M154 48H166V58H176V70H166V80H154V70H144V58H154Z"
          fill={color.accent}
        />
        <Path d="M137 145V112H183V145Z" fill={color.pale} />
        <Path d="M160 112V145M137 121H183" />
        <Path d="M129 112V104H191V112Z" fill={color.gold} />
        <Path
          d="M79 90H108M79 104H108M79 118H108M212 90H241M212 104H241M212 118H241"
          strokeWidth="6"
          strokeDasharray="7 4"
        />
        <Path d="M50 145V102M271 145V114" />
        <Path
          d="M50 122C20 122 43 66 50 66S80 122 50 122Z"
          fill={color.accent}
        />
        <Path
          d="M271 130C245 130 264 89 271 89S297 130 271 130Z"
          fill={color.light}
        />
        <Path d="M15 145H305M117 153H203M140 161H180" strokeLinecap="round" />
        <Path
          d="M54 35Q61 35 63 41Q65 35 72 35M77 21Q82 21 84 25Q86 21 91 21"
          strokeLinecap="round"
        />
      </G>
    </Svg>
  );
}

const icons = {
  messages: messagesIcon,
  book: bookIcon,
  profile: profileIcon,
  reports: reportsIcon,
  bills: billsIcon,
  consultations: consultationsIcon,
  medications: medicationsIcon,
  bell: bellIcon,
  arrow: arrowIcon,
  back: backIcon,
  refresh: refreshIcon,
  clock: clockIcon,
  home: homeIcon,
  upcoming: upcomingIcon,
  history: historyIcon,
  records: recordsIcon,
  sound: soundIcon,
  silent: silentIcon,
  mic: micIcon,
  micOff: micOffIcon,
  video: videoIcon,
  videoOff: videoOffIcon,
  leave: leaveIcon,
  forward: forwardIcon,
  show: showIcon,
  hide: hideIcon,
  doctor: doctorIcon,
  shield: shieldIcon,
  ok: okIcon,
  calendarSearch: calendarSearchIcon,
  signOut: signOutIcon,
} as const;
export type IconName = keyof typeof icons;

export function Icon({
  name,
  size = 22,
  tint = color.accent,
}: {
  name: IconName;
  size?: number;
  tint?: string;
}) {
  const Component = icons[name];
  return (
    <Component
      accessible={false}
      focusable={false}
      size={size}
      color={tint}
      strokeWidth={1.85}
    />
  );
}
