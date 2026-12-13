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
        stroke="#A47B34"
        strokeDasharray="2 3.1"
      />
      <Circle cx="24" cy="24" r="15" stroke="#12553F" strokeWidth="1.5" />
      <Path
        d="M9 24h5.5l2.5-6.5 3 13 3.2-9.5 2.3 3H39"
        stroke="#103F33"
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
      <Circle cx="217" cy="65" r="50" fill="#F0D694" />
      <Path d="M6 141Q65 52 175 115T316 102V145H6Z" fill="#DCE8D8" />
      <Path d="M1 145Q75 123 148 135Q258 83 319 145Z" fill="#BBD6C5" />
      <G stroke="#175945" strokeWidth="1.6" strokeLinejoin="round">
        <Path d="M69 145V79H251V145Z" fill="#EFF3E6" />
        <Path d="M65 79V73H255V79Z" fill="#80B49A" />
        <Path d="M118 145V37H202V145Z" fill="#FFFDF4" />
        <Path d="M113 37V30H207V37Z" fill="#427D65" />
        <Path
          d="M154 48H166V58H176V70H166V80H154V70H144V58H154Z"
          fill="#175945"
        />
        <Path d="M137 145V112H183V145Z" fill="#BADACA" />
        <Path d="M160 112V145M137 121H183" />
        <Path d="M129 112V104H191V112Z" fill="#E9C36E" />
        <Path
          d="M79 90H108M79 104H108M79 118H108M212 90H241M212 104H241M212 118H241"
          strokeWidth="6"
          strokeDasharray="7 4"
        />
        <Path d="M50 145V102M271 145V114" />
        <Path d="M50 122C20 122 43 66 50 66S80 122 50 122Z" fill="#45836A" />
        <Path
          d="M271 130C245 130 264 89 271 89S297 130 271 130Z"
          fill="#84B89B"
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
