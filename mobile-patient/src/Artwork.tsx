import fingerprint from "lucide-react-native/icons/fingerprint-pattern";
import uploadIcon from "lucide-react-native/icons/upload";
import downloadIcon from "lucide-react-native/icons/download";
import editIcon from "lucide-react-native/icons/pencil-line";
import vitalsIcon from "lucide-react-native/icons/heart-pulse";
import aiIcon from "lucide-react-native/icons/sparkles";
import infoIcon from "lucide-react-native/icons/info";
import labIcon from "lucide-react-native/icons/flask-conical";
import printIcon from "lucide-react-native/icons/printer";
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

export function HealOSMark() {
  return (
    <Svg width={42} height={42} viewBox="0 0 48 48" accessible={false}>
      <Path
        d="M16 2H32Q46 2 46 16V32Q46 46 32 46H16Q2 46 2 32V16Q2 2 16 2"
        fill={color.accent}
      />
      <Path
        d="M24 39C20 35 8 27 8 19C8 10 19 8 24 15C29 8 40 10 40 19C40 27 28 35 24 39"
        fill={color.mint}
      />
      <Path
        d="M8 24H17L20 18L24 29L28 21L30 24H40"
        stroke={color.deep}
        fill="none"
        strokeLinejoin="round"
        strokeWidth={2.6}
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

export function RecordFolder() {
  return (
    <Svg width={148} height={90} viewBox="0 0 148 90" accessible={false}>
      <Circle cx={101} cy={33} r={29} fill={color.gold} />
      <G
        stroke={color.accent}
        strokeWidth={1.6}
        strokeLinejoin="round"
        strokeLinecap="round"
      >
        <Path d="M12 78h124m-83 6h42" />
        <Path
          d="M28 78 21 27q-1-6 5-6h29l10 8h49q6 0 5 6l-4 43Z"
          fill={color.mint}
        />
        <Path d="M45 61V13q0-4 4-4h40l12 12v40Z" fill={color.surface} />
        <Path d="M89 9v12h12M54 30h25M54 36h16" fill="none" />
        <Path
          d="M28 78 37 47q1-4 5-4h82q5 0 3 5l-9 26q-1 4-5 4Z"
          fill={color.accent}
        />
        <Path
          d="M62 61h10l4-8 4 15 5-11 3 4h9"
          fill="none"
          stroke={color.mint}
          strokeWidth={2.6}
        />
      </G>
    </Svg>
  );
}
const icons = {
  fingerprint,
  upload: uploadIcon,
  download: downloadIcon,
  edit: editIcon,
  vitals: vitalsIcon,
  ai: aiIcon,
  info: infoIcon,
  lab: labIcon,
  print: printIcon,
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
