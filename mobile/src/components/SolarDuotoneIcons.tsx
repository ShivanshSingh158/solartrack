import React from "react";
import Svg, { Circle, Defs, LinearGradient as SvgGrad, Path, Polyline, Rect, Stop } from "react-native-svg";
import type { EffectiveAtmosphereMode } from "../theme/solarTheme";

interface IconProps {
  color: string;
  size?: number;
}

export const DuotoneSunIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Circle cx="12" cy="12" r="4" fill={color} fillOpacity={0.24} stroke={color} strokeWidth={2} />
    <Path
      d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
    />
  </Svg>
));

export const DuotoneMoonIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"
      fill={color}
      fillOpacity={0.22}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
));

export const DuotoneCloudIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"
      fill={color}
      fillOpacity={0.2}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
));

export const DuotoneCloudSunIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M12 2v2M4.93 4.93l1.41 1.41M20 12h2M19.07 4.93l-1.41 1.41" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Path d="M15.947 12.65a4 4 0 0 0-5.925-4.128" stroke={color} strokeWidth={2} strokeLinecap="round" />
    <Path
      d="M13 22H7a5 5 0 1 1 4.9-6H13a3 3 0 0 1 0 6Z"
      fill={color}
      fillOpacity={0.22}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
));

export const DuotoneRainIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M4 14.899A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.242"
      fill={color}
      fillOpacity={0.2}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path d="M16 14v5M8 14v5M12 16v5" stroke={color} strokeWidth={2} strokeLinecap="round" />
  </Svg>
));

export const DuotoneStormIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M6 16.326A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 .5 8.973"
      fill={color}
      fillOpacity={0.2}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
    />
    <Polyline
      points="13 12 9 17 13 17 11 22"
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
  </Svg>
));

export const DuotoneWeatherIcon: React.FC<{ mode: EffectiveAtmosphereMode; color: string; size?: number }> =
  React.memo(({ mode, color, size = 18 }) => {
    if (mode === "night") return <DuotoneMoonIcon color={color} size={size} />;
    if (mode === "thunderstorm") return <DuotoneStormIcon color={color} size={size} />;
    if (mode === "rainy" || mode === "showers") return <DuotoneRainIcon color={color} size={size} />;
    if (mode === "partly_cloudy") return <DuotoneCloudSunIcon color={color} size={size} />;
    if (mode === "cloudy" || mode === "hazy" || mode === "snow") {
      return <DuotoneCloudIcon color={color} size={size} />;
    }
    return <DuotoneSunIcon color={color} size={size} />;
  });

export const DuotoneDropletIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path
      d="M12 2.69l5.66 5.66a8 8 0 1 1-11.31 0z"
      fill={color}
      fillOpacity={0.22}
      stroke={color}
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    <Path d="M9.5 14.5a3 3 0 0 0 2.5 2.5" stroke={color} strokeWidth={1.8} strokeLinecap="round" opacity={0.85} />
  </Svg>
));

export const DuotoneSolarSystemIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Rect
      x="3"
      y="4"
      width="18"
      height="12"
      rx="2"
      fill={color}
      fillOpacity={0.2}
      stroke={color}
      strokeWidth={2}
    />
    <Path d="M3 10h18M9 4v12M15 4v12M12 16v4M8 20h8" stroke={color} strokeWidth={1.9} strokeLinecap="round" />
  </Svg>
));

export const DuotoneAreaChartIcon: React.FC<IconProps> = React.memo(({ color, size = 18 }) => (
  <Svg width={size} height={size} viewBox="0 0 24 24" fill="none">
    <Path d="M3 17l6-6 4 4 8-8v11H3z" fill={color} fillOpacity={0.18} />
    <Polyline points="3 17 9 11 13 15 21 7" stroke={color} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" />
    <Polyline points="16 7 21 7 21 12" stroke={color} strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" />
  </Svg>
));

/** Miniature live solar bell-curve sparkline tile for the Solar Graph & History row */
export const MiniSolarCurvePreview: React.FC<{ color?: string }> = React.memo(
  ({ color = "#2563EB" }) => (
    <Svg width={46} height={32} viewBox="0 0 46 32" fill="none">
      <Defs>
        <SvgGrad id="miniCurveGrad" x1="0%" y1="0%" x2="0%" y2="100%">
          <Stop offset="0%" stopColor={color} stopOpacity="0.30" />
          <Stop offset="100%" stopColor={color} stopOpacity="0.02" />
        </SvgGrad>
      </Defs>
      <Path d="M4 26 H42" stroke={color} strokeOpacity={0.14} strokeWidth={1} strokeLinecap="round" />
      <Path
        d="M4 26 C11 26, 15 8, 23 8 C31 8, 35 26, 42 26 Z"
        fill="url(#miniCurveGrad)"
      />
      <Path
        d="M4 26 C11 26, 15 8, 23 8 C31 8, 35 26, 42 26"
        stroke={color}
        strokeWidth={2.1}
        strokeLinecap="round"
      />
      <Circle cx={23} cy={8} r={4.5} fill={color} fillOpacity={0.18} />
      <Circle cx={23} cy={8} r={2.3} fill={color} />
    </Svg>
  )
);
