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
        stroke={color.metal}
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
      <Circle cx="217" cy="65" r="50" fill={color.sun} />
      <Path d="M6 141Q65 52 175 115T316 102V145H6Z" fill={color.pale} />
      <Path d="M1 145Q75 123 148 135Q258 83 319 145Z" fill={color.grass} />
      <G stroke={color.accent} strokeWidth="1.6" strokeLinejoin="round">
        <Path d="M69 145V79H251V145Z" fill={color.pale} />
        <Path d="M65 79V73H255V79Z" fill={color.foliage} />
        <Path d="M118 145V37H202V145Z" fill={color.cream} />
        <Path d="M113 37V30H207V37Z" fill={color.leaf} />
        <Path
          d="M154 48H166V58H176V70H166V80H154V70H144V58H154Z"
          fill={color.accent}
        />
        <Path d="M137 145V112H183V145Z" fill={color.glass} />
        <Path d="M160 112V145M137 121H183" />
        <Path d="M129 112V104H191V112Z" fill={color.sun} />
        <Path
          d="M79 90H108M79 104H108M79 118H108M212 90H241M212 104H241M212 118H241"
          strokeWidth="6"
          strokeDasharray="7 4"
        />
        <Path d="M50 145V102M271 145V114" />
        <Path d="M50 122C20 122 43 66 50 66S80 122 50 122Z" fill={color.leaf} />
        <Path
          d="M271 130C245 130 264 89 271 89S297 130 271 130Z"
          fill={color.foliage}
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

const paths = {
  messages: "M4 5h16v11H9l-5 4zM8 9h8M8 12h5",
  book: "M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2ZM7 3v4m10-4v4M3 10h18m-9 3v5m-2.5-2.5h5",
  profile: "M16 8a4 4 0 1 1-8 0a4 4 0 1 1 8 0ZM4 21a8 7 0 0 1 16 0",
  reports: "M5 3h10l4 4v14H5ZM14 3v5h5M8 17v-3m4 3v-6m4 6v-4",
  bills: "M5 3h14v18l-3.5-2-3.5 2-3.5-2L5 21ZM9 8h6m-6 4h6m-6 4h3",
  consultations: "M8 5H4v16h16V5h-4M8 3h8v5H8Zm4 8v7m-3.5-3.5h7",
  medications: "M4 12 12 4a5.6 5.6 0 0 1 8 8l-8 8a5.6 5.6 0 0 1-8-8ZM8 8l8 8",
  bell: "M5 10a7 7 0 0 1 14 0v4l2 3H3l2-3ZM10 20q2 3 4 0",
  arrow: "M9 5l7 7-7 7",
  back: "M19 12H5m6-6-6 6 6 6",
  refresh: "M20 6v5h-5M20 11a8 8 0 1 0-1.7 6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0ZM12 7v5l3 2",
};
export function Icon({
  name,
  size = 22,
  tint = color.accent,
}: {
  name: keyof typeof paths;
  size?: number;
  tint?: string;
}) {
  return (
    <Svg
      accessible={false}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
    >
      <Path
        d={paths[name]}
        stroke={tint}
        strokeWidth={1.8}
        strokeLinejoin="round"
        strokeLinecap="round"
      />
    </Svg>
  );
}
