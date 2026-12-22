import React, { useEffect } from "react";
import { GestureResponderEvent, Pressable, StyleSheet, View } from "react-native";
import Animated, {
  Easing,
  cancelAnimation,
  interpolate,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import * as Icons from "phosphor-react-native";
import { radius } from "../../constants/theme";
import { scale } from "../../utils/styling";
import { ORB_RARITIES, OrbRarity } from "./splashData";

export interface DropOrbState {
  id: number;
  x: number;
  y: number;
  rarity: OrbRarity;
  generation: number;
  delayMs: number;
}

interface InteractiveDropOrbProps {
  orb: DropOrbState;
  onPop: (orb: DropOrbState, tapX: number, tapY: number) => void;
}

export const InteractiveDropOrb = ({ orb, onPop }: InteractiveDropOrbProps) => {
  const cfg = ORB_RARITIES[orb.rarity];
  const orbSize = scale(cfg.size);

  const drift = useSharedValue(0);
  const pulse = useSharedValue(0);
  const appear = useSharedValue(0.01);
  const pressScale = useSharedValue(1);

  useEffect(() => {
    appear.value = 0.01;
    appear.value = withDelay(
      orb.generation === 0 ? orb.delayMs : 80,
      withSpring(1, { damping: 11, stiffness: 210 })
    );
    return () => {
      cancelAnimation(appear);
    };
  }, [appear, orb.generation, orb.delayMs]);

  useEffect(() => {
    drift.value = withRepeat(
      withTiming(1, {
        duration: 2800 + (orb.id % 4) * 450,
        easing: Easing.inOut(Easing.sin),
      }),
      -1,
      true
    );
    pulse.value = withRepeat(
      withTiming(1, {
        duration: 1600 + (orb.id % 3) * 350,
        easing: Easing.inOut(Easing.ease),
      }),
      -1,
      true
    );
    return () => {
      cancelAnimation(drift);
      cancelAnimation(pulse);
      cancelAnimation(pressScale);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drift, orb.id, pulse]);

  const containerStyle = useAnimatedStyle(() => {
    const dir = orb.id % 2 === 0 ? 1 : -1;
    return {
      transform: [
        { translateY: interpolate(drift.value, [0, 1], [6, -12]) },
        { translateX: interpolate(drift.value, [0, 1], [-5 * dir, 6 * dir]) },
        { scale: appear.value * pressScale.value * interpolate(pulse.value, [0, 1], [0.95, 1.07]) },
      ],
      opacity: interpolate(appear.value, [0, 0.3, 1], [0, 0.9, 1]),
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appear, drift, orb.id, pulse]);

  const haloStyle = useAnimatedStyle(() => ({
    transform: [{ scale: interpolate(pulse.value, [0, 1], [1, 1.28]) }],
    opacity: interpolate(pulse.value, [0, 1], [0.45, 0.85]),
  }), [pulse]);

  const handlePress = (e: GestureResponderEvent) => {
    const rawX = e?.nativeEvent?.pageX;
    const rawY = e?.nativeEvent?.pageY;
    const tapX =
      typeof rawX === "number" && Number.isFinite(rawX) && rawX > 0
        ? rawX
        : orb.x + orbSize / 2;
    const tapY =
      typeof rawY === "number" && Number.isFinite(rawY) && rawY > 0
        ? rawY
        : orb.y + orbSize / 2;
    onPop(orb, tapX, tapY);
  };

  const IconComponent =
    orb.rarity === "hyper"
      ? Icons.Lightning
      : orb.rarity === "ember"
      ? Icons.Flame
      : Icons.Drop;

  return (
    <Animated.View
      style={[
        styles.wrapper,
        {
          left: orb.x,
          top: orb.y,
          width: orbSize,
          height: orbSize,
        },
        containerStyle,
      ]}
    >
      <Animated.View
        pointerEvents="none"
        style={[
          styles.outerHalo,
          {
            width: orbSize * 1.32,
            height: orbSize * 1.32,
            backgroundColor: cfg.glowColor,
          },
          haloStyle,
        ]}
      />
      <Pressable
        onPress={handlePress}
        onPressIn={() => {
          pressScale.value = withSpring(0.84, { damping: 14, stiffness: 360 });
        }}
        onPressOut={() => {
          pressScale.value = withSpring(1, { damping: 12, stiffness: 260 });
        }}
        hitSlop={{ top: 14, bottom: 14, left: 14, right: 14 }}
        style={[
          styles.orbButton,
          {
            width: orbSize,
            height: orbSize,
            borderColor: cfg.borderColor,
            backgroundColor: "rgba(20, 16, 11, 0.72)",
            shadowColor: cfg.coreColor,
          },
        ]}
      >
        <View
          pointerEvents="none"
          style={[
            styles.innerCore,
            { backgroundColor: cfg.glowColor },
          ]}
        />
        <View
          pointerEvents="none"
          style={[
            styles.specularCrescent,
            {
              width: orbSize * 0.28,
              height: orbSize * 0.16,
              top: orbSize * 0.14,
              left: orbSize * 0.18,
            },
          ]}
        />
        <IconComponent
          size={Math.round(orbSize * 0.45)}
          color={cfg.coreColor}
          weight="fill"
        />
      </Pressable>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    position: "absolute",
    alignItems: "center",
    justifyContent: "center",
    zIndex: 25,
  },
  outerHalo: {
    position: "absolute",
    borderRadius: radius.full,
  },
  orbButton: {
    borderRadius: radius.full,
    borderWidth: 1.5,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0.75,
    shadowRadius: 10,
    elevation: 8,
  },
  innerCore: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  specularCrescent: {
    position: "absolute",
    borderRadius: radius.full,
    backgroundColor: "rgba(255, 255, 255, 0.48)",
    transform: [{ rotate: "-26deg" }],
  },
});
