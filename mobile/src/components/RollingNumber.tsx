import React, { useEffect, useRef, useMemo } from "react";
import { View, Animated, StyleSheet, TextStyle, StyleProp } from "react-native";
import { Text } from "./SolarText";
import { FONT_FAMILY } from "../theme/solarTheme";

const DIGITS_3X = [
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
  "0", "1", "2", "3", "4", "5", "6", "7", "8", "9",
];

interface DigitWheelProps {
  digit: number;
  digitHeight: number;
  textStyle: TextStyle;
  delayMs: number;
  trendDir: number;
}

const DigitWheel: React.FC<DigitWheelProps> = React.memo(
  ({ digit, digitHeight, textStyle, delayMs, trendDir }) => {
    const restIndex = 10 + digit;
    const anim = useRef(new Animated.Value(-restIndex * digitHeight)).current;
    const prevDigitRef = useRef<number>(digit);
    const hasMountedRef = useRef<boolean>(false);

    useEffect(() => {
      const restTarget = -(10 + digit) * digitHeight;

      if (!hasMountedRef.current) {
        hasMountedRef.current = true;
        prevDigitRef.current = digit;
        anim.setValue(-(10 + digit - 0.45) * digitHeight);
        Animated.sequence([
          Animated.delay(delayMs),
          Animated.spring(anim, {
            toValue: restTarget,
            tension: 260,
            friction: 21,
            useNativeDriver: true,
          }),
        ]).start();
        return;
      }

      const prevDigit = prevDigitRef.current;
      if (prevDigit === digit) {
        anim.setValue(restTarget);
        return;
      }
      prevDigitRef.current = digit;

      let visualTargetSlot = 10 + digit;
      if (trendDir >= 0 && digit < prevDigit) {
        visualTargetSlot = 20 + digit;
      } else if (trendDir < 0 && digit > prevDigit) {
        visualTargetSlot = digit;
      }

      const animTarget = -visualTargetSlot * digitHeight;
      const animation = Animated.sequence([
        Animated.delay(delayMs),
        Animated.spring(anim, {
          toValue: animTarget,
          tension: 340,
          friction: 24,
          useNativeDriver: true,
        }),
      ]);

      animation.start(({ finished }) => {
        if (finished && visualTargetSlot !== 10 + digit) {
          anim.setValue(restTarget);
        }
      });

      return () => animation.stop();
    }, [digit, digitHeight, delayMs, trendDir, anim]);

    return (
      <View style={[styles.wheelClip, { height: digitHeight }]}>
        <Animated.View style={{ transform: [{ translateY: anim }] }}>
          {DIGITS_3X.map((d, i) => (
            <View key={i} style={[styles.digitCell, { height: digitHeight }]}>
              <Text
                style={[
                  textStyle,
                  styles.cleanGlyph,
                  {
                    height: digitHeight,
                    lineHeight: digitHeight,
                    fontVariant: ["tabular-nums"],
                  },
                ]}
              >
                {d}
              </Text>
            </View>
          ))}
        </Animated.View>
      </View>
    );
  }
);

interface RollingNumberProps {
  value: string | number;
  style?: StyleProp<TextStyle>;
  prefix?: string;
  suffix?: string;
  suffixStyle?: StyleProp<TextStyle>;
}

/**
 * Apple-style direction-aware rolling numeric readout with consistent Android
 * fontPadding stripping and optical baseline alignment between value and suffix.
 */
export const RollingNumber: React.FC<RollingNumberProps> = React.memo(
  ({ value, style, prefix = "", suffix = "", suffixStyle }) => {
    const flatStyle = useMemo(() => StyleSheet.flatten(style) || {}, [style]);
    const flatSuffixStyle = useMemo(() => StyleSheet.flatten(suffixStyle) || {}, [suffixStyle]);
    const fontSize = flatStyle.fontSize || 20;
    const suffixFontSize = flatSuffixStyle.fontSize || fontSize;
    const digitHeight = useMemo(
      () => Math.ceil(flatStyle.lineHeight || fontSize * (fontSize <= 17 ? 1.24 : 1.15)),
      [flatStyle.lineHeight, fontSize]
    );

    const formatted = typeof value === "number" ? String(value) : value;
    const numericVal = useMemo(() => {
      const cleaned = String(formatted).replace(/[^0-9.-]/g, "");
      const parsed = parseFloat(cleaned);
      return Number.isFinite(parsed) ? parsed : null;
    }, [formatted]);

    const prevNumericRef = useRef<number | null>(numericVal);
    const trendDir = useMemo(() => {
      if (numericVal === null || prevNumericRef.current === null) return 1;
      if (numericVal > prevNumericRef.current) return 1;
      if (numericVal < prevNumericRef.current) return -1;
      return 0;
    }, [numericVal]);

    useEffect(() => {
      prevNumericRef.current = numericVal;
    }, [numericVal]);

    const fullStr = `${prefix}${formatted}`;
    const chars = useMemo(() => fullStr.split(""), [fullStr]);
    const staggerStep = fontSize <= 17 ? 8 : 12;

    // Match baseline cleanly whether suffix is same size (e.g. "saved") or smaller unit ("kWh", "kW")
    const isEqualSizeSuffix = Math.abs(fontSize - suffixFontSize) <= 1.5;
    const suffixTopAdjust = isEqualSizeSuffix
      ? 0
      : Math.max(1, Math.round((fontSize - suffixFontSize) * 0.24));
    const trimmedSuffix = suffix.trimStart();
    const skipSuffixGap = trimmedSuffix.startsWith("%");

    const renderedSuffix = suffix ? (
      isEqualSizeSuffix ? (
        <Text
          style={[
            flatSuffixStyle,
            styles.cleanGlyph,
            !skipSuffixGap && styles.suffixSpacing,
            {
              height: digitHeight,
              lineHeight: digitHeight,
              fontVariant: ["tabular-nums"],
            },
          ]}
        >
          {trimmedSuffix}
        </Text>
      ) : (
        <View style={[styles.suffixWrap, { height: digitHeight, paddingTop: suffixTopAdjust }]}>
          <Text
            style={[
              flatSuffixStyle,
              styles.cleanGlyph,
              !skipSuffixGap && styles.suffixSpacing,
              { lineHeight: Math.ceil(suffixFontSize * 1.15), fontVariant: ["tabular-nums"] },
            ]}
          >
            {trimmedSuffix}
          </Text>
        </View>
      )
    ) : null;

    const hasDigits = /\d/.test(formatted);
    if (!hasDigits) {
      return (
        <View style={[styles.row, { minHeight: digitHeight }]}>
          <Text
            style={[
              flatStyle,
              styles.cleanGlyph,
              { height: digitHeight, lineHeight: digitHeight, fontVariant: ["tabular-nums"] },
            ]}
          >
            {fullStr}
          </Text>
          {renderedSuffix}
        </View>
      );
    }

    return (
      <View
        accessible
        accessibilityRole="text"
        accessibilityLabel={`${fullStr}${suffix ? ` ${suffix.trim()}` : ""}`}
        importantForAccessibility="yes"
        style={[styles.row, { height: digitHeight }]}
      >
        <View
          importantForAccessibility="no-hide-descendants"
          accessibilityElementsHidden
          style={{ flexDirection: "row", alignItems: "center" }}
        >
          {chars.map((ch, idx) => {
            const isDigit = ch >= "0" && ch <= "9";
            const posKey = chars.length - idx;
            if (!isDigit) {
              return (
                <Text
                  key={`sep_${posKey}_${ch}`}
                  numeric
                  style={[
                    flatStyle,
                    styles.cleanGlyph,
                    {
                      fontFamily: FONT_FAMILY.en.bold,
                      height: digitHeight,
                      lineHeight: digitHeight,
                      fontVariant: ["tabular-nums"],
                    },
                  ]}
                >
                  {ch}
                </Text>
              );
            }
            return (
              <DigitWheel
                key={`num_${posKey}`}
                digit={parseInt(ch, 10)}
                digitHeight={digitHeight}
                textStyle={flatStyle}
                delayMs={Math.min(idx, 3) * staggerStep}
                trendDir={trendDir}
              />
            );
          })}
          {renderedSuffix}
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "center",
  },
  wheelClip: {
    overflow: "hidden",
  },
  digitCell: {
    justifyContent: "center",
    alignItems: "center",
  },
  cleanGlyph: {
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  suffixWrap: {
    justifyContent: "center",
  },
  suffixSpacing: {
    marginLeft: 3,
  },
});
