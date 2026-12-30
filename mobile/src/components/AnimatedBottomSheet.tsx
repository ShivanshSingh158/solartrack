import React, { useEffect, useRef, useState, useCallback, useMemo } from "react";
import {
  Modal,
  View,
  StyleSheet,
  Animated,
  Easing,
  PanResponder,
  TouchableWithoutFeedback,
  KeyboardAvoidingView,
  Platform,
  StyleProp,
  useWindowDimensions,
  ViewStyle,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { BlurView } from "expo-blur";
import { triggerHaptic } from "../api/secureVault";

interface AnimatedBottomSheetProps {
  visible: boolean;
  onClose: () => void;
  onDismissed?: () => void;
  keyboardAvoiding?: boolean;
  isDark?: boolean;
  sheetStyle?: StyleProp<ViewStyle>;
  children: React.ReactNode;
}

/**
 * Native-driver bottom sheet modal with independent backdrop fade, spring entrance,
 * animated slide-down close, and swipe-down-to-dismiss grabber gesture.
 */
export const AnimatedBottomSheet: React.FC<AnimatedBottomSheetProps> = React.memo(
  ({
    visible,
    onClose,
    onDismissed,
    keyboardAvoiding = false,
    isDark = false,
    sheetStyle,
    children,
  }) => {
    const { height: winHeight } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const screenH = winHeight || 800;
    const sheetBottomPad = Math.max(insets.bottom + 14, 28);

    const [rendered, setRendered] = useState(visible);
    const backdropAnim = useRef(new Animated.Value(visible ? 1 : 0)).current;
    const translateY = useRef(new Animated.Value(visible ? 0 : Math.min(440, screenH * 0.55))).current;
    const closingRef = useRef(false);
    const animModeRef = useRef<"open" | "close" | null>(visible ? "open" : null);
    const needsFreshResetRef = useRef(!visible);
    const activeAnimRef = useRef<Animated.CompositeAnimation | null>(null);
    const onCloseRef = useRef(onClose);
    onCloseRef.current = onClose;
    const onDismissedRef = useRef(onDismissed);
    onDismissedRef.current = onDismissed;

    useEffect(() => {
      if (visible) {
        if (!rendered) {
          needsFreshResetRef.current = true;
          animModeRef.current = null;
          closingRef.current = false;
          setRendered(true);
          return;
        }
        if (animModeRef.current === "open") return;
        const wasClosingMidFlight = closingRef.current;
        animModeRef.current = "open";
        closingRef.current = false;
        activeAnimRef.current?.stop();
        if (needsFreshResetRef.current && !wasClosingMidFlight) {
          translateY.setValue(Math.min(440, screenH * 0.55));
          backdropAnim.setValue(0);
        }
        needsFreshResetRef.current = false;
        const anim = Animated.parallel([
          Animated.timing(backdropAnim, {
            toValue: 1,
            duration: 210,
            easing: Easing.out(Easing.quad),
            useNativeDriver: true,
          }),
          Animated.spring(translateY, {
            toValue: 0,
            stiffness: 350,
            damping: 30,
            mass: 0.85,
            useNativeDriver: true,
          }),
        ]);
        activeAnimRef.current = anim;
        anim.start(() => {
          if (activeAnimRef.current === anim) activeAnimRef.current = null;
        });
        return;
      }

      if (!rendered) {
        animModeRef.current = null;
        closingRef.current = false;
        needsFreshResetRef.current = true;
        return;
      }
      if (animModeRef.current === "close" && closingRef.current) return;
      animModeRef.current = "close";
      closingRef.current = true;
      activeAnimRef.current?.stop();

      const finishDismiss = () => {
        if (!closingRef.current) return;
        closingRef.current = false;
        animModeRef.current = null;
        needsFreshResetRef.current = true;
        setRendered(false);
        onDismissedRef.current?.();
      };

      const fallbackTimer = setTimeout(finishDismiss, 250);
      const anim = Animated.parallel([
        Animated.timing(backdropAnim, {
          toValue: 0,
          duration: 180,
          easing: Easing.in(Easing.quad),
          useNativeDriver: true,
        }),
        Animated.timing(translateY, {
          toValue: Math.min(480, screenH * 0.6),
          duration: 200,
          easing: Easing.in(Easing.cubic),
          useNativeDriver: true,
        }),
      ]);
      activeAnimRef.current = anim;
      anim.start(() => {
        clearTimeout(fallbackTimer);
        if (activeAnimRef.current === anim) activeAnimRef.current = null;
        finishDismiss();
      });

      return () => clearTimeout(fallbackTimer);
    }, [visible, rendered, backdropAnim, translateY, screenH]);

    const requestDismiss = useCallback(() => {
      if (closingRef.current) return;
      onCloseRef.current();
    }, []);

    const panResponder = useMemo(
      () =>
        PanResponder.create({
          onStartShouldSetPanResponder: () => true,
          onMoveShouldSetPanResponder: (_, gs) => Math.abs(gs.dy) > 4 && Math.abs(gs.dy) > Math.abs(gs.dx),
          onPanResponderMove: (_, gs) => {
            if (closingRef.current) return;
            // Smooth 1:1 follow downward, subtle rubber-band upward
            const dy = gs.dy >= 0 ? gs.dy : gs.dy * 0.16;
            translateY.setValue(dy);
            const fade = Math.max(0.2, 1 - Math.max(0, dy) / 360);
            backdropAnim.setValue(fade);
          },
          onPanResponderRelease: (_, gs) => {
            if (gs.dy > 85 || gs.vy > 0.65) {
              triggerHaptic("light");
              requestDismiss();
            } else {
              Animated.parallel([
                Animated.spring(translateY, {
                  toValue: 0,
                  stiffness: 420,
                  damping: 28,
                  useNativeDriver: true,
                }),
                Animated.timing(backdropAnim, {
                  toValue: 1,
                  duration: 150,
                  useNativeDriver: true,
                }),
              ]).start();
            }
          },
          onPanResponderTerminate: () => {
            Animated.spring(translateY, {
              toValue: 0,
              stiffness: 420,
              damping: 28,
              useNativeDriver: true,
            }).start();
            Animated.timing(backdropAnim, {
              toValue: 1,
              duration: 150,
              useNativeDriver: true,
            }).start();
          },
        }),
      [translateY, backdropAnim, requestDismiss]
    );

    if (!rendered) return null;

    const sheetNode = (
      <Animated.View
        style={[
          styles.sheetClip,
          isDark && styles.sheetClipDark,
          sheetStyle,
          { transform: [{ translateY }] },
        ]}
      >
        {Platform.OS === "ios" ? (
          <BlurView
            intensity={85}
            tint={isDark ? "dark" : "light"}
            style={[styles.sheetInner, { paddingBottom: sheetBottomPad }]}
          >
            <View {...panResponder.panHandlers} style={styles.grabberHitZone}>
              <View style={[styles.grabber, isDark && { backgroundColor: "rgba(255,255,255,0.22)" }]} />
            </View>
            {children}
          </BlurView>
        ) : (
          <View style={[styles.sheetInner, { paddingBottom: sheetBottomPad }]}>
            <View {...panResponder.panHandlers} style={styles.grabberHitZone}>
              <View style={[styles.grabber, isDark && { backgroundColor: "rgba(255,255,255,0.22)" }]} />
            </View>
            {children}
          </View>
        )}
      </Animated.View>
    );

    return (
      <Modal
        visible={rendered}
        transparent
        statusBarTranslucent
        animationType="none"
        onRequestClose={requestDismiss}
      >
        <View style={styles.modalRoot}>
          <TouchableWithoutFeedback onPress={requestDismiss}>
            <Animated.View style={[styles.backdrop, { opacity: backdropAnim }]} />
          </TouchableWithoutFeedback>

          {keyboardAvoiding ? (
            <KeyboardAvoidingView
              behavior={Platform.OS === "ios" ? "padding" : "height"}
              pointerEvents="box-none"
              style={styles.kbdWrap}
            >
              {sheetNode}
            </KeyboardAvoidingView>
          ) : (
            sheetNode
          )}
        </View>
      </Modal>
    );
  }
);

const styles = StyleSheet.create({
  modalRoot: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(15, 23, 42, 0.38)",
  },
  kbdWrap: {
    justifyContent: "flex-end",
  },
  sheetClip: {
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    overflow: "hidden",
    backgroundColor: Platform.OS === "ios" ? "rgba(244, 246, 250, 0.94)" : "#F4F6FA",
    borderTopWidth: StyleSheet.hairlineWidth,
    borderColor: "rgba(255, 255, 255, 0.96)",
    shadowColor: "#0F172A",
    shadowOffset: { width: 0, height: -6 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 16,
  },
  sheetClipDark: {
    backgroundColor: Platform.OS === "ios" ? "rgba(15, 23, 42, 0.92)" : "#0F172A",
    borderColor: "rgba(255, 255, 255, 0.14)",
  },
  sheetInner: {
    paddingHorizontal: 20,
    paddingTop: 6,
    paddingBottom: 34,
  },
  grabberHitZone: {
    alignItems: "center",
    paddingTop: 6,
    paddingBottom: 14,
  },
  grabber: {
    width: 40,
    height: 4.5,
    borderRadius: 2.5,
    backgroundColor: "rgba(17, 24, 39, 0.18)",
  },
});
