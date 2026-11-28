import React, { useMemo } from "react";
import { View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Defs, RadialGradient, Stop, Rect } from "react-native-svg";
import {
  AtmosphereMode,
  EffectiveAtmosphereMode,
  getAtmospherePalette,
  normalizeAtmosphereMode,
} from "../theme/solarTheme";

interface AtmosphericBackgroundProps {
  mode?: AtmosphereMode;
  isNight?: boolean;
  timeHour?: number;
  children: React.ReactNode;
}

export const AtmosphericBackground: React.FC<AtmosphericBackgroundProps> = React.memo(
  ({ mode, isNight = false, timeHour = 12, children }) => {
    const resolvedMode = useMemo<EffectiveAtmosphereMode>(() => {
      if (mode) return normalizeAtmosphereMode(mode);
      if (isNight || timeHour < 6 || timeHour >= 19) return "night";
      if (timeHour >= 17) return "sunset";
      return "sunny";
    }, [mode, isNight, timeHour]);

    const palette = useMemo(() => getAtmospherePalette(resolvedMode), [resolvedMode]);

    return (
      <View style={styles.container}>
        <LinearGradient
          colors={palette.canvasGradient}
          locations={[0, 0.48, 1]}
          start={{ x: 0.1, y: 0 }}
          end={{ x: 0.9, y: 1 }}
          style={StyleSheet.absoluteFill}
        />

        {/* Soft Pure-Hex Diffused Halos for Apple Frosted Glass Depth (avoids Android rgba dark fringe) */}
        <View pointerEvents="none" style={StyleSheet.absoluteFill}>
          <Svg width="100%" height="100%" preserveAspectRatio="none">
            <Defs>
              <RadialGradient id="solarOrbTop" cx="18%" cy="10%" r="54%">
                <Stop
                  offset="0%"
                  stopColor={palette.orbTopHex}
                  stopOpacity={palette.orbTopOpacity}
                />
                <Stop
                  offset="100%"
                  stopColor={palette.canvasGradient[0]}
                  stopOpacity={0}
                />
              </RadialGradient>
              <RadialGradient id="silkOrbBot" cx="84%" cy="80%" r="54%">
                <Stop
                  offset="0%"
                  stopColor={palette.orbBottomHex}
                  stopOpacity={palette.orbBottomOpacity}
                />
                <Stop
                  offset="100%"
                  stopColor={palette.canvasGradient[2]}
                  stopOpacity={0}
                />
              </RadialGradient>
            </Defs>
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#solarOrbTop)" />
            <Rect x="0" y="0" width="100%" height="100%" fill="url(#silkOrbBot)" />
          </Svg>
        </View>

        <View style={styles.contentWrap}>{children}</View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  contentWrap: {
    flex: 1,
  },
});
