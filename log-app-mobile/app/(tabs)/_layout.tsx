import { Tabs, type BottomTabBarProps } from "expo-router/js-tabs";
import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../../src/theme/ThemeContext";

type IconName = keyof typeof Ionicons.glyphMap;
const TAB_ICONS: Record<string, [IconName, IconName]> = {
  today: ["home", "home-outline"],
  lift: ["barbell", "barbell-outline"],
  insights: ["stats-chart", "stats-chart-outline"],
  coach: ["sparkles", "sparkles-outline"],
  plan: ["clipboard", "clipboard-outline"],
};

function FloatingTabBar({ state, descriptors, navigation }: BottomTabBarProps) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const routes = state.routes.filter((route) => TAB_ICONS[route.name]);
  const selected = routes.findIndex((route) => route.key === state.routes[state.index]?.key);
  const [position] = useState(() => new Animated.Value(Math.max(selected, 0)));
  const [expansions] = useState(() => routes.map((_, index) => new Animated.Value(index === selected ? 1 : 0)));
  const [width, setWidth] = useState(0);
  const [reduceMotion, setReduceMotion] = useState(false);
  const [keyboardVisible, setKeyboardVisible] = useState(false);

  useEffect(() => {
    const show = Keyboard.addListener("keyboardDidShow", () => setKeyboardVisible(true));
    const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboardVisible(false));
    return () => { show.remove(); hide.remove(); };
  }, []);

  useEffect(() => {
    AccessibilityInfo.isReduceMotionEnabled().then(setReduceMotion);
    const subscription = AccessibilityInfo.addEventListener("reduceMotionChanged", setReduceMotion);
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (selected < 0) return;
    const config = { duration: reduceMotion ? 0 : 320, easing: Easing.out(Easing.cubic), useNativeDriver: false };
    Animated.parallel([
      Animated.timing(position, { ...config, toValue: selected }),
      ...expansions.map((value, index) => Animated.timing(value, { ...config, toValue: index === selected ? 1 : 0 })),
    ]).start();
  }, [expansions, position, reduceMotion, selected]);

  const innerWidth = Math.max(0, width - 16);
  const extra = Math.min(64, innerWidth * 0.18);
  const itemWidth = Math.max(0, (innerWidth - extra) / routes.length);

  if (keyboardVisible) return null;

  return (
    <View style={[styles.outer, { paddingBottom: Math.max(insets.bottom, 10) }]}>
      <View style={styles.bar} onLayout={(event) => setWidth(event.nativeEvent.layout.width)}>
        {width > 0 && selected >= 0 && (
          <Animated.View pointerEvents="none" style={[styles.pill, {
            width: itemWidth + extra,
            left: Animated.multiply(position, itemWidth),
          }]} />
        )}
        {routes.map((route, index) => {
          const focused = selected === index;
          const options = descriptors[route.key].options;
          const label = typeof options.tabBarLabel === "string" ? options.tabBarLabel : options.title ?? route.name;
          const active = expansions[index];
          return (
            <Animated.View key={route.key} style={{ width: Animated.add(itemWidth, Animated.multiply(active, extra)) }}>
              <Pressable
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={options.tabBarAccessibilityLabel ?? label}
                testID={options.tabBarButtonTestID}
                onPress={() => {
                  const event = navigation.emit({ type: "tabPress", target: route.key, canPreventDefault: true });
                  if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
                }}
                onLongPress={() => navigation.emit({ type: "tabLongPress", target: route.key })}
                style={styles.item}
              >
                <Ionicons name={TAB_ICONS[route.name][focused ? 0 : 1]} size={22} color={focused ? colors.primary : "#8F929A"} />
                <Animated.View style={{ width: Animated.multiply(active, extra), opacity: active.interpolate({ inputRange: [0, 0.3, 1], outputRange: [0, 0, 1] }), overflow: "hidden" }}>
                  <Text numberOfLines={1} style={[styles.label, { color: colors.primary }]}>{label}</Text>
                </Animated.View>
              </Pressable>
            </Animated.View>
          );
        })}
      </View>
    </View>
  );
}

export default function TabLayout() {
  const { colors } = useTheme();
  return (
    <Tabs
      tabBar={(props) => <FloatingTabBar {...props} />}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: colors.bg },
        animation: "fade",
        transitionSpec: { animation: "timing", config: { duration: 120 } },
      }}
    >
      <Tabs.Screen name="today" options={{ title: "Today" }} />
      <Tabs.Screen name="lift" options={{ title: "Lift" }} />
      <Tabs.Screen name="insights" options={{ title: "Insights" }} />
      <Tabs.Screen name="coach" options={{ title: "Coach" }} />
      <Tabs.Screen name="plan" options={{ title: "Plan" }} />
      <Tabs.Screen name="history" options={{ href: null }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  outer: { backgroundColor: "transparent", paddingHorizontal: 16, paddingTop: 8 },
  bar: { height: 64, borderRadius: 24, backgroundColor: "#1B1C22", flexDirection: "row", alignItems: "center", paddingHorizontal: 8, overflow: "hidden" },
  pill: { position: "absolute", top: 10, height: 44, marginLeft: 8, borderRadius: 22, backgroundColor: "#34313F" },
  item: { height: 64, flexDirection: "row", alignItems: "center", justifyContent: "center" },
  label: { marginLeft: 7, fontSize: 12, fontWeight: "600" },
});
