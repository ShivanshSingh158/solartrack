import React, { useEffect, useRef, useMemo } from "react";
import { View, Text, Animated, StyleSheet, TextStyle, StyleProp } from "react-native";

// Tripled digit bank [0..9, 0..9, 0..9] enables smooth upward OR downward wrap-around transitions
// (e.g. increasing 9 -> 0 rolls downward into bank 2 then silently resets to resting bank 1).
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
  trendDir: number; // +1 increasing, -1 decreasing, 0 unchanged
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
        anim.setValue(-(10 + digit - 0.55) * digitHeight);
        Animated.sequence([
          Animated.delay(delayMs),
          Animated.spring(anim, {
            toValue: restTarget,
            tension: 165,
            friction: 17,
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

      // Determine smooth shortest / trend-aligned odometer slot inside the 3x bank
      let visualTargetSlot = 10 + digit;
      if (trendDir >= 0 && digit < prevDigit) {
        // Number increased and this digit wrapped up (e.g. 9 -> 1)
        visualTargetSlot = 20 + digit;
      } else if (trendDir < 0 && digit > prevDigit) {
        // Number decreased and this digit wrapped down (e.g. 1 -> 9)
        visualTargetSlot = digit;
      }

      const animTarget = -visualTargetSlot * digitHeight;
      const animation = Animated.sequence([
        Animated.delay(delayMs),
        Animated.spring(anim, {
          toValue: animTarget,
          tension: 155,
          friction: 16,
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
                  styles.digitText,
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
 * Apple Stocks / Health style direction-aware vertical odometer rolling number display.
 * Works fluidly for small inline numbers (12-16px) and hero readouts (40-56px),
 * rolling smoothly up on increases and down on decreases without clipping or JS timer lag.
 */
export const RollingNumber: React.FC<RollingNumberProps> = React.memo(
  ({ value, style, prefix = "", suffix = "", suffixStyle }) => {
    const flatStyle = useMemo(() => StyleSheet.flatten(style) || {}, [style]);
    const fontSize = flatStyle.fontSize || 20;
    const digitHeight = useMemo(
      () => Math.ceil(flatStyle.lineHeight || fontSize * (fontSize <= 17 ? 1.28 : 1.18)),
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
    const staggerStep = fontSize <= 17 ? 18 : 26;

    // Static fallback when placeholder like "--" has no numeric digits
    const hasDigits = /\d/.test(formatted);
    if (!hasDigits) {
      return (
        <View style={[styles.row, { minHeight: digitHeight }]}>
          <Text style={[flatStyle, { lineHeight: digitHeight, fontVariant: ["tabular-nums"] }]}>
            {fullStr}
          </Text>
          {suffix ? <Text style={[styles.suffixSpacing, suffixStyle]}>{suffix}</Text> : null}
        </View>
      );
    }

    return (
      <View style={[styles.row, { height: digitHeight }]}>
        {chars.map((ch, idx) => {
          const isDigit = ch >= "0" && ch <= "9";
          // Key from right side so growing/shrinking integer widths slide seamlessly
          const posKey = chars.length - idx;
          if (!isDigit) {
            return (
              <Text
                key={`sep_${posKey}_${ch}`}
                style={[
                  flatStyle,
                  styles.staticChar,
                  {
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
              delayMs={idx * staggerStep}
              trendDir={trendDir}
            />
          );
        })}
        {suffix ? <Text style={[styles.suffixSpacing, suffixStyle]}>{suffix}</Text> : null}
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
  digitText: {
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  staticChar: {
    includeFontPadding: false,
    textAlignVertical: "center",
  },
  suffixSpacing: {
    marginLeft: 3,
  },
});
