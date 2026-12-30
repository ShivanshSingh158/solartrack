import React, { useEffect, useRef, useMemo, useState } from "react";
import { View, Animated, Easing, StyleSheet, TextStyle, StyleProp } from "react-native";
import { Text } from "./SolarText";
import { FONT_FAMILY } from "../theme/solarTheme";

interface DigitWheelProps {
  digit: number;
  digitHeight: number;
  textStyle: TextStyle;
  delayMs: number;
  trendDir: number;
}

const DigitWheel: React.FC<DigitWheelProps> = React.memo(
  ({ digit, digitHeight, textStyle, delayMs, trendDir }) => {
    const [outgoingDigit, setOutgoingDigit] = useState<number | null>(null);
    const anim = useRef(new Animated.Value(1)).current;
    const prevDigitRef = useRef<number>(digit);
    const dirRef = useRef<number>(1);
    const mountedRef = useRef<boolean>(true);

    useEffect(() => {
      mountedRef.current = true;
      return () => {
        mountedRef.current = false;
      };
    }, []);

    useEffect(() => {
      const prevDigit = prevDigitRef.current;
      if (prevDigit === digit) return;
      prevDigitRef.current = digit;
      dirRef.current = trendDir >= 0 ? 1 : -1;
      setOutgoingDigit(prevDigit);
      anim.stopAnimation();
      anim.setValue(0);

      const composite = Animated.sequence([
        ...(delayMs > 0 ? [Animated.delay(delayMs)] : []),
        Animated.timing(anim, {
          toValue: 1,
          duration: 165,
          easing: Easing.out(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);

      composite.start(({ finished }) => {
        if (finished && mountedRef.current) {
          setOutgoingDigit(null);
        }
      });

      return () => composite.stop();
    }, [digit, delayMs, trendDir, anim]);

    const rollOffset = Math.min(12, Math.max(6, Math.round(digitHeight * 0.48)));
    const incomingY = anim.interpolate({
      inputRange: [0, 1],
      outputRange: [dirRef.current >= 0 ? rollOffset : -rollOffset, 0],
    });
    const outgoingY = anim.interpolate({
      inputRange: [0, 1],
      outputRange: [0, dirRef.current >= 0 ? -rollOffset : rollOffset],
    });
    const outgoingOpacity = anim.interpolate({
      inputRange: [0, 0.7, 1],
      outputRange: [1, 0.25, 0],
    });

    const glyphStyle = useMemo(
      () => [
        textStyle,
        styles.cleanGlyph,
        {
          height: digitHeight,
          lineHeight: digitHeight,
          fontVariant: ["tabular-nums"] as const,
        },
      ],
      [textStyle, digitHeight]
    );

    if (outgoingDigit === null) {
      return (
        <View style={[styles.wheelClip, { height: digitHeight }]}>
          <Text style={glyphStyle}>{digit}</Text>
        </View>
      );
    }

    return (
      <View style={[styles.wheelClip, { height: digitHeight }]}>
        <Animated.Text
          style={[
            glyphStyle,
            styles.swapOverlay,
            { opacity: outgoingOpacity, transform: [{ translateY: outgoingY }] },
          ]}
        >
          {outgoingDigit}
        </Animated.Text>
        <Animated.Text style={[glyphStyle, { opacity: anim, transform: [{ translateY: incomingY }] }]}>
          {digit}
        </Animated.Text>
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

    // Match baseline cleanly whether suffix is same size (e.g. "saved"), smaller ("kWh"), or large hero unit ("kW")
    const isEqualSizeSuffix = Math.abs(fontSize - suffixFontSize) <= 1.5;
    const suffixTopAdjust = isEqualSizeSuffix
      ? 0
      : fontSize >= 36
      ? Math.round((fontSize - suffixFontSize) * 0.42)
      : Math.max(1, Math.round((fontSize - suffixFontSize) * 0.24));
    const sepFontFamily =
      flatStyle.fontWeight === "800" ||
      flatStyle.fontWeight === 800 ||
      flatStyle.fontWeight === "900" ||
      flatStyle.fontWeight === 900
        ? FONT_FAMILY.en.extrabold
        : FONT_FAMILY.en.bold;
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
                      fontFamily: sepFontFamily,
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
  swapOverlay: {
    position: "absolute",
    top: 0,
    left: 0,
    right: 0,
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
