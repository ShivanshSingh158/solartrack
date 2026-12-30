import React from "react";
import { Text as RNText, TextProps, TextStyle, StyleSheet } from "react-native";
import { useAppLanguage } from "../context/LanguageContext";
import { FONT_FAMILY, FontWeightRole } from "../theme/solarTheme";

function weightToRole(fw?: TextStyle["fontWeight"]): FontWeightRole {
  if (fw === "900" || fw === "800" || fw === 800 || fw === 900) return "extrabold";
  if (fw === "700" || fw === "bold" || fw === 700) return "bold";
  if (fw === "600" || fw === 600) return "semibold";
  if (fw === "500" || fw === 500) return "medium";
  return "regular";
}

const DEVANAGARI_RE = /[\u0900-\u097F]/;

function containsDevanagari(node: React.ReactNode): boolean {
  if (typeof node === "string") return DEVANAGARI_RE.test(node);
  if (Array.isArray(node)) {
    for (let i = 0; i < node.length; i++) {
      if (containsDevanagari(node[i])) return true;
    }
  }
  return false;
}

export interface SolarTextProps extends TextProps {
  numeric?: boolean;
}

/**
 * Shared accessible typography wrapper:
 * - Uses `Plus Jakarta Sans` for English/pure-KPI numbers and `Noto Sans Devanagari` for Hindi,
 *   while stripping `fontWeight` so Android never synthetic-bolds `.ttf` assets.
 * - Keeps Devanagari prose in `NotoSansDevanagari` even when combined with `TABULAR_NUMS`.
 * - Forces `letterSpacing: 0` and matra-safe `lineHeight` in Hindi so Devanagari never overlaps or clips.
 * - Floors tiny micro-labels at 11px and caps scaling cleanly so Large Text settings don't clip cards.
 */
export const Text: React.FC<SolarTextProps> = ({
  style,
  numeric,
  maxFontSizeMultiplier,
  numberOfLines,
  children,
  ...rest
}) => {
  const { lang } = useAppLanguage();
  const flat = StyleSheet.flatten(style) || {};
  const hasHindiChars = lang === "hi" && containsDevanagari(children);
  const hasTabular =
    Array.isArray(flat.fontVariant) && flat.fontVariant.includes("tabular-nums");
  const isPureNumeric =
    Boolean(numeric) || (hasTabular && !hasHindiChars);
  const useLang: "en" | "hi" = isPureNumeric ? "en" : lang;
  const role = weightToRole(flat.fontWeight);
  const resolvedFamily =
    hasHindiChars
      ? FONT_FAMILY.hi[role]
      : flat.fontFamily || FONT_FAMILY[useLang][role];
  const adjustedFontSize =
    flat.fontSize != null && flat.fontSize < 11 ? 11 : flat.fontSize;
  const needsHiLineHeight =
    lang === "hi" &&
    (!isPureNumeric || hasHindiChars) &&
    adjustedFontSize != null &&
    adjustedFontSize >= 11;
  const minHiLineHeight = needsHiLineHeight
    ? Math.ceil(adjustedFontSize * 1.34)
    : undefined;
  const resolvedHiLineHeight =
    minHiLineHeight !== undefined
      ? flat.lineHeight != null
        ? Math.max(Number(flat.lineHeight) || 0, minHiLineHeight)
        : minHiLineHeight
      : undefined;

  const adjusted: TextStyle = {
    fontFamily: resolvedFamily,
    fontWeight: hasHindiChars || !flat.fontFamily ? undefined : flat.fontWeight,
    ...(!hasHindiChars ? { includeFontPadding: false } : null),
    ...(lang === "hi" && (!isPureNumeric || hasHindiChars) ? { letterSpacing: 0 } : null),
    ...(resolvedHiLineHeight !== undefined ? { lineHeight: resolvedHiLineHeight } : null),
    ...(adjustedFontSize !== flat.fontSize ? { fontSize: adjustedFontSize } : null),
  };

  return (
    <RNText
      numberOfLines={numberOfLines}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? (numberOfLines ? 1.18 : 1.32)}
      {...rest}
      style={[style, adjusted]}
    >
      {children}
    </RNText>
  );
};
