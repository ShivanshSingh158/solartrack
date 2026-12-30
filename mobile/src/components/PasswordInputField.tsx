import React from "react";
import { View, TextInput, TouchableOpacity, StyleSheet, ViewStyle } from "react-native";
import { Eye, EyeOff } from "lucide-react-native";
import { FONT_FAMILY } from "../theme/solarTheme";

export interface PasswordInputFieldProps {
  value: string;
  onChangeText: (text: string) => void;
  placeholder: string;
  placeholderTextColor?: string;
  textColor?: string;
  iconColor?: string;
  showPassword: boolean;
  onToggleShowPassword: () => void;
  onSubmitEditing?: () => void;
  onFocus?: () => void;
  onBlur?: () => void;
  inputRef?: React.RefObject<React.ComponentRef<typeof TextInput> | null>;
  returnKeyType?: "done" | "go" | "next" | "send";
  containerStyle?: ViewStyle;
}

/**
 * Shared native password field using `secureTextEntry={!showPassword}` with consistent
 * Plus Jakarta typography across masked (`••••`) and plaintext states on Android/iOS.
 */
export const PasswordInputField: React.FC<PasswordInputFieldProps> = ({
  value,
  onChangeText,
  placeholder,
  placeholderTextColor = "#9CA3AF",
  textColor = "#0F172A",
  iconColor = "#6B7280",
  showPassword,
  onToggleShowPassword,
  onSubmitEditing,
  onFocus,
  onBlur,
  inputRef,
  returnKeyType = "done",
  containerStyle,
}) => (
  <View style={[styles.wrap, containerStyle]}>
    <TextInput
      ref={inputRef}
      style={[
        styles.input,
        {
          color: textColor,
          fontFamily: FONT_FAMILY.en.medium,
        },
      ]}
      placeholder={placeholder}
      placeholderTextColor={placeholderTextColor}
      cursorColor="#2563EB"
      selectionColor="rgba(37, 99, 235, 0.22)"
      value={value}
      onChangeText={onChangeText}
      onFocus={onFocus}
      onBlur={onBlur}
      secureTextEntry={!showPassword}
      autoComplete="off"
      importantForAutofill="no"
      textContentType="none"
      spellCheck={false}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType={returnKeyType}
      onSubmitEditing={onSubmitEditing}
    />
    <TouchableOpacity
      onPress={onToggleShowPassword}
      hitSlop={12}
      style={styles.eyeBtn}
      accessibilityRole="button"
      accessibilityLabel={showPassword ? "Hide password" : "Show password"}
    >
      {showPassword ? (
        <EyeOff size={18} color={iconColor} />
      ) : (
        <Eye size={18} color={iconColor} />
      )}
    </TouchableOpacity>
  </View>
);

const styles = StyleSheet.create({
  wrap: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
  },
  input: {
    flex: 1,
    fontSize: 15.5,
    paddingVertical: 12,
    paddingRight: 8,
    includeFontPadding: false,
  },
  eyeBtn: {
    paddingLeft: 4,
  },
});
