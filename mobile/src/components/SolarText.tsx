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

export interface SolarTextProps extends TextProps {
  numeric?: boolean;
}

/**
 * Shared accessible typography wrapper:
 * - Uses `Plus Jakarta Sans` for English/KPI numbers and `Noto Sans Devanagari` for Hindi,
 *   while stripping `fontWeight` so Android never synthetic-bolds `.ttf` assets.
 * - Forces `letterSpacing: 0` and matra-safe `lineHeight` in Hindi so Devanagari never overlaps or clips.
 * - Floors tiny micro-labels at 10.5px and caps scaling cleanly so Large Text settings don't clip cards.
 */
export const Text: React.FC<SolarTextProps> = ({
  style,
  numeric,
  maxFontSizeMultiplier,
  numberOfLines,
  ...rest
}) => {
  const { lang } = useAppLanguage();
  const flat = StyleSheet.flatten(style) || {};
  const isNumeric =
    Boolean(numeric) ||
    (Array.isArray(flat.fontVariant) && flat.fontVariant.includes("tabular-nums"));
  const useLang: "en" | "hi" = isNumeric ? "en" : lang;
  const role = weightToRole(flat.fontWeight);
  const resolvedFamily = flat.fontFamily || FONT_FAMILY[useLang][role];
  const adjustedFontSize =
    flat.fontSize != null && flat.fontSize < 10.5 ? 10.5 : flat.fontSize;
  const hiLineHeight =
    lang === "hi" &&
    !isNumeric &&
    !flat.fontFamily &&
    !flat.lineHeight &&
    adjustedFontSize != null &&
    adjustedFontSize >= 10.5
      ? Math.ceil(adjustedFontSize * 1.32)
      : undefined;

  const adjusted: TextStyle = {
    fontFamily: resolvedFamily,
    fontWeight: flat.fontFamily ? flat.fontWeight : undefined,
    ...(lang === "hi" && !isNumeric && !flat.fontFamily ? { letterSpacing: 0 } : null),
    ...(hiLineHeight !== undefined ? { lineHeight: hiLineHeight } : null),
    ...(adjustedFontSize !== flat.fontSize ? { fontSize: adjustedFontSize } : null),
  };

  return (
    <RNText
      numberOfLines={numberOfLines}
      maxFontSizeMultiplier={maxFontSizeMultiplier ?? (numberOfLines ? 1.2 : 1.35)}
      {...rest}
      style={[style, adjusted]}
    />
  );
};
