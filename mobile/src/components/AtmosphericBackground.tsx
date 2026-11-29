import React, { useEffect, useMemo, useRef } from "react";
import { Animated, Easing, View, StyleSheet } from "react-native";
import { LinearGradient } from "expo-linear-gradient";
import Svg, {
  Defs,
  RadialGradient,
  Stop,
  Rect,
  Line,
  Circle,
  Ellipse,
  Path,
} from "react-native-svg";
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
  isForeground?: boolean;
  children?: React.ReactNode;
}

const SkyHaloLayer = React.memo<{
  canvasGradient: readonly [string, string, ...string[]];
  orbTopHex: string;
  orbTopOpacity: number;
  orbBottomHex: string;
  orbBottomOpacity: number;
  isSunset: boolean;
}>(({ canvasGradient, orbTopHex, orbTopOpacity, orbBottomHex, orbBottomOpacity, isSunset }) => (
  <>
    <LinearGradient
      colors={canvasGradient}
      locations={[0, 0.48, 1]}
      start={{ x: 0.1, y: 0 }}
      end={{ x: 0.9, y: 1 }}
      style={StyleSheet.absoluteFill}
    />
    <View
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      style={StyleSheet.absoluteFill}
    >
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <RadialGradient
            id="solarOrbTop"
            cx={isSunset ? "76%" : "18%"}
            cy={isSunset ? "16%" : "10%"}
            r={isSunset ? "62%" : "54%"}
          >
            <Stop offset="0%" stopColor={orbTopHex} stopOpacity={orbTopOpacity} />
            <Stop offset="100%" stopColor={canvasGradient[0]} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient
            id="silkOrbBot"
            cx={isSunset ? "22%" : "84%"}
            cy={isSunset ? "86%" : "80%"}
            r={isSunset ? "60%" : "54%"}
          >
            <Stop offset="0%" stopColor={orbBottomHex} stopOpacity={orbBottomOpacity} />
            <Stop offset="100%" stopColor={canvasGradient[2]} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#solarOrbTop)" />
        <Rect x="0" y="0" width="100%" height="100%" fill="url(#silkOrbBot)" />
      </Svg>
    </View>
  </>
));

const RAIN_DROPS_A = [
  { x: 6, y: 4, len: 18 },
  { x: 14, y: 24, len: 22 },
  { x: 24, y: 10, len: 16 },
  { x: 33, y: 38, len: 24 },
  { x: 43, y: 14, len: 19 },
  { x: 52, y: 30, len: 21 },
  { x: 61, y: 6, len: 17 },
  { x: 70, y: 28, len: 23 },
  { x: 79, y: 12, len: 18 },
  { x: 88, y: 36, len: 22 },
  { x: 95, y: 18, len: 16 },
  { x: 18, y: 46, len: 20 },
  { x: 48, y: 49, len: 22 },
  { x: 74, y: 45, len: 19 },
];

const RAIN_DROPS_B = [
  { x: 10, y: 16, len: 16 },
  { x: 20, y: 34, len: 20 },
  { x: 29, y: 8, len: 15 },
  { x: 39, y: 26, len: 19 },
  { x: 47, y: 4, len: 17 },
  { x: 57, y: 22, len: 21 },
  { x: 66, y: 40, len: 16 },
  { x: 75, y: 10, len: 18 },
  { x: 84, y: 30, len: 20 },
  { x: 92, y: 6, len: 17 },
  { x: 3, y: 42, len: 18 },
  { x: 35, y: 48, len: 16 },
  { x: 63, y: 48, len: 18 },
  { x: 90, y: 44, len: 16 },
];

const NIGHT_STARS_A = [
  { cx: "11%", cy: "8%", r: 1.5 },
  { cx: "24%", cy: "15%", r: 1.1 },
  { cx: "39%", cy: "6%", r: 1.7 },
  { cx: "56%", cy: "12%", r: 1.2 },
  { cx: "72%", cy: "7%", r: 1.6 },
  { cx: "88%", cy: "14%", r: 1.3 },
  { cx: "16%", cy: "26%", r: 1.2 },
  { cx: "46%", cy: "22%", r: 1.4 },
  { cx: "66%", cy: "28%", r: 1.1 },
  { cx: "91%", cy: "32%", r: 1.5 },
];

const NIGHT_STARS_B = [
  { cx: "8%", cy: "19%", r: 1.1 },
  { cx: "31%", cy: "11%", r: 1.4 },
  { cx: "49%", cy: "16%", r: 1.0 },
  { cx: "63%", cy: "9%", r: 1.6 },
  { cx: "80%", cy: "21%", r: 1.2 },
  { cx: "94%", cy: "9%", r: 1.3 },
  { cx: "27%", cy: "31%", r: 1.3 },
  { cx: "53%", cy: "34%", r: 1.1 },
  { cx: "76%", cy: "37%", r: 1.4 },
];

export const AtmosphericBackground: React.FC<AtmosphericBackgroundProps> = React.memo(
  ({ mode, isNight = false, timeHour = 12, isForeground = true, children }) => {
    const resolvedMode = useMemo<EffectiveAtmosphereMode>(() => {
      if (mode) return normalizeAtmosphereMode(mode);
      if (isNight || timeHour < 6 || timeHour >= 19) return "night";
      if (timeHour >= 17) return "sunset";
      return "sunny";
    }, [mode, isNight, timeHour]);

    const palette = useMemo(() => getAtmospherePalette(resolvedMode), [resolvedMode]);
    const isRainLike =
      resolvedMode === "showers" ||
      resolvedMode === "rainy" ||
      resolvedMode === "thunderstorm";
    const isStarry = resolvedMode === "night";
    const isCloudy = resolvedMode === "cloudy" || resolvedMode === "partly_cloudy";
    const isSnow = resolvedMode === "snow";
    const isSunset = resolvedMode === "sunset";

    const dropAnimA = useRef(new Animated.Value(0)).current;
    const dropAnimB = useRef(new Animated.Value(0)).current;
    const starAnim = useRef(new Animated.Value(0)).current;
    const driftAnim = useRef(new Animated.Value(0)).current;
    const stormFlashAnim = useRef(new Animated.Value(0)).current;

    useEffect(() => {
      if (!isForeground) return;

      const loops: Animated.CompositeAnimation[] = [];

      if (isRainLike || isSnow) {
        dropAnimA.setValue(0);
        dropAnimB.setValue(0);
        const durA = isSnow ? 4600 : resolvedMode === "showers" ? 1900 : 1450;
        const durB = isSnow ? 6200 : resolvedMode === "showers" ? 2400 : 1850;
        const lA = Animated.loop(
          Animated.timing(dropAnimA, {
            toValue: 1,
            duration: durA,
            easing: Easing.linear,
            useNativeDriver: true,
          })
        );
        const lB = Animated.loop(
          Animated.timing(dropAnimB, {
            toValue: 1,
            duration: durB,
            easing: Easing.linear,
            useNativeDriver: true,
          })
        );
        lA.start();
        lB.start();
        loops.push(lA, lB);

        if (resolvedMode === "thunderstorm") {
          stormFlashAnim.setValue(0);
          const flashLoop = Animated.loop(
            Animated.sequence([
              Animated.delay(4600),
              Animated.timing(stormFlashAnim, {
                toValue: 1,
                duration: 110,
                useNativeDriver: true,
              }),
              Animated.timing(stormFlashAnim, {
                toValue: 0,
                duration: 380,
                useNativeDriver: true,
              }),
              Animated.delay(2400),
            ])
          );
          flashLoop.start();
          loops.push(flashLoop);
        }
      } else if (isStarry) {
        starAnim.setValue(0);
        const twinkle = Animated.loop(
          Animated.sequence([
            Animated.timing(starAnim, {
              toValue: 1,
              duration: 3400,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(starAnim, {
              toValue: 0,
              duration: 3400,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ])
        );
        twinkle.start();
        loops.push(twinkle);
      } else if (isCloudy || isSunset) {
        driftAnim.setValue(0);
        const drift = Animated.loop(
          Animated.sequence([
            Animated.timing(driftAnim, {
              toValue: 1,
              duration: 7500,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
            Animated.timing(driftAnim, {
              toValue: 0,
              duration: 7500,
              easing: Easing.inOut(Easing.ease),
              useNativeDriver: true,
            }),
          ])
        );
        drift.start();
        loops.push(drift);
      }

      return () => {
        loops.forEach((l) => l.stop());
      };
    }, [
      isForeground,
      isRainLike,
      isStarry,
      isCloudy,
      isSnow,
      isSunset,
      resolvedMode,
      dropAnimA,
      dropAnimB,
      starAnim,
      driftAnim,
      stormFlashAnim,
    ]);

    const rainTranslateY_A = dropAnimA.interpolate({
      inputRange: [0, 1],
      outputRange: [-180, 180],
    });
    const rainTranslateX_A = dropAnimA.interpolate({
      inputRange: [0, 1],
      outputRange: [18, -18],
    });
    const rainTranslateY_B = dropAnimB.interpolate({
      inputRange: [0, 1],
      outputRange: [-180, 180],
    });
    const rainTranslateX_B = dropAnimB.interpolate({
      inputRange: [0, 1],
      outputRange: [12, -12],
    });

    const starOpacityA = starAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0.35, 0.92],
    });
    const starOpacityB = starAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0.85, 0.25],
    });
    const driftX = driftAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [-14, 14],
    });
    const flashOpacity = stormFlashAnim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, 0.12],
    });

    const rainStroke = resolvedMode === "thunderstorm" ? "#CBD5E1" : "#3B82F6";
    const rainOpacityA =
      resolvedMode === "thunderstorm" ? 0.24 : resolvedMode === "rainy" ? 0.22 : 0.16;
    const rainOpacityB =
      resolvedMode === "thunderstorm" ? 0.16 : resolvedMode === "rainy" ? 0.15 : 0.11;

    return (
      <View
        pointerEvents={children ? "box-none" : "none"}
        style={children ? styles.container : StyleSheet.absoluteFill}
      >
        <SkyHaloLayer
          canvasGradient={palette.canvasGradient}
          orbTopHex={palette.orbTopHex}
          orbTopOpacity={palette.orbTopOpacity}
          orbBottomHex={palette.orbBottomHex}
          orbBottomOpacity={palette.orbBottomOpacity}
          isSunset={isSunset}
        />

        {/* Weather-Specific Subtle Atmospheric Effect Layers (behind content) */}
        <View
          pointerEvents="none"
          accessibilityElementsHidden
          importantForAccessibility="no-hide-descendants"
          style={StyleSheet.absoluteFill}
        >
        {isRainLike && (
          <View pointerEvents="none" style={styles.effectClip}>
            <Animated.View
              style={[
                styles.rainTileWrap,
                { transform: [{ translateY: rainTranslateY_A }, { translateX: rainTranslateX_A }] },
              ]}
            >
              <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
                {RAIN_DROPS_A.map((d, i) => (
                  <React.Fragment key={`ra_${i}`}>
                    <Line
                      x1={d.x}
                      y1={d.y}
                      x2={d.x - 2.2}
                      y2={d.y + d.len * 0.45}
                      stroke={rainStroke}
                      strokeWidth={0.42}
                      strokeOpacity={rainOpacityA}
                      strokeLinecap="round"
                    />
                    <Line
                      x1={d.x}
                      y1={d.y + 50}
                      x2={d.x - 2.2}
                      y2={d.y + 50 + d.len * 0.45}
                      stroke={rainStroke}
                      strokeWidth={0.42}
                      strokeOpacity={rainOpacityA}
                      strokeLinecap="round"
                    />
                  </React.Fragment>
                ))}
              </Svg>
            </Animated.View>

            <Animated.View
              style={[
                styles.rainTileWrap,
                { transform: [{ translateY: rainTranslateY_B }, { translateX: rainTranslateX_B }] },
              ]}
            >
              <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
                {RAIN_DROPS_B.map((d, i) => (
                  <React.Fragment key={`rb_${i}`}>
                    <Line
                      x1={d.x}
                      y1={d.y}
                      x2={d.x - 1.8}
                      y2={d.y + d.len * 0.4}
                      stroke={rainStroke}
                      strokeWidth={0.32}
                      strokeOpacity={rainOpacityB}
                      strokeLinecap="round"
                    />
                    <Line
                      x1={d.x}
                      y1={d.y + 50}
                      x2={d.x - 1.8}
                      y2={d.y + 50 + d.len * 0.4}
                      stroke={rainStroke}
                      strokeWidth={0.32}
                      strokeOpacity={rainOpacityB}
                      strokeLinecap="round"
                    />
                  </React.Fragment>
                ))}
              </Svg>
            </Animated.View>

            {/* Subtle rain ripple accents along bottom */}
            <Svg
              width="100%"
              height="100%"
              preserveAspectRatio="none"
              style={StyleSheet.absoluteFill}
            >
              <Ellipse
                cx="24%"
                cy="91%"
                rx="22"
                ry="4"
                stroke={rainStroke}
                strokeWidth="1"
                strokeOpacity={0.14}
                fill="none"
              />
              <Ellipse
                cx="72%"
                cy="88%"
                rx="16"
                ry="3"
                stroke={rainStroke}
                strokeWidth="1"
                strokeOpacity={0.12}
                fill="none"
              />
            </Svg>

            {resolvedMode === "thunderstorm" && (
              <Animated.View
                style={[
                  StyleSheet.absoluteFill,
                  { backgroundColor: "#E0E7FF", opacity: flashOpacity },
                ]}
              />
            )}
          </View>
        )}

        {isStarry && (
          <View pointerEvents="none" style={StyleSheet.absoluteFill}>
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: starOpacityA }]}>
              <Svg width="100%" height="100%">
                {NIGHT_STARS_A.map((s, i) => (
                  <Circle key={`sa_${i}`} cx={s.cx} cy={s.cy} r={s.r} fill="#F8FAFC" />
                ))}
              </Svg>
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: starOpacityB }]}>
              <Svg width="100%" height="100%">
                {NIGHT_STARS_B.map((s, i) => (
                  <Circle key={`sb_${i}`} cx={s.cx} cy={s.cy} r={s.r} fill="#BAE6FD" />
                ))}
              </Svg>
            </Animated.View>
          </View>
        )}

        {isCloudy && (
          <View pointerEvents="none" style={styles.effectClip}>
            <Animated.View
              style={[styles.cloudLayer, { transform: [{ translateX: driftX }] }]}
            >
              <Svg width="100%" height={180} viewBox="0 0 400 180" preserveAspectRatio="none">
                <Path
                  d="M20,92 C5,92 -5,80 2,66 C8,52 26,48 38,54 C48,38 72,34 88,44 C104,36 128,44 134,60 C148,60 156,74 148,86 C144,92 134,92 126,92 Z"
                  fill="#FFFFFF"
                  fillOpacity={0.42}
                />
                <Path
                  d="M250,64 C238,64 230,54 235,44 C240,34 254,32 262,36 C270,24 288,22 300,30 C312,24 328,30 332,42 C344,44 348,54 342,64 Z"
                  fill="#FFFFFF"
                  fillOpacity={0.34}
                />
              </Svg>
            </Animated.View>
          </View>
        )}

        {isSunset && (
          <Animated.View
            pointerEvents="none"
            style={[
              styles.sunsetRibbon,
              { transform: [{ translateX: driftX }] },
            ]}
          >
            <LinearGradient
              colors={[
                "rgba(251, 113, 133, 0.14)",
                "rgba(253, 186, 116, 0.10)",
                "rgba(253, 240, 243, 0.0)",
              ]}
              start={{ x: 0.85, y: 0 }}
              end={{ x: 0.15, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}

        {isSnow && (
          <View pointerEvents="none" style={styles.effectClip}>
            <Animated.View
              style={[
                styles.rainTileWrap,
                { transform: [{ translateY: rainTranslateY_A }, { translateX: driftX }] },
              ]}
            >
              <Svg width="100%" height="100%" viewBox="0 0 100 100" preserveAspectRatio="none">
                {RAIN_DROPS_A.map((d, i) => (
                  <React.Fragment key={`sn_${i}`}>
                    <Circle cx={d.x} cy={d.y} r={0.55} fill="#0284C7" fillOpacity={0.22} />
                    <Circle cx={d.x} cy={d.y + 50} r={0.55} fill="#0284C7" fillOpacity={0.22} />
                  </React.Fragment>
                ))}
              </Svg>
            </Animated.View>
          </View>
        )}
        </View>

        {children ? <View style={styles.contentWrap}>{children}</View> : null}
      </View>
    );
  }
);

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  effectClip: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    overflow: "hidden",
  },
  rainTileWrap: {
    position: "absolute",
    top: -180,
    left: -24,
    right: -24,
    bottom: -180,
  },
  cloudLayer: {
    position: "absolute",
    top: 12,
    left: -18,
    right: -18,
    height: 180,
  },
  sunsetRibbon: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  contentWrap: {
    flex: 1,
  },
});
