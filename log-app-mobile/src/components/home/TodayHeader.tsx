import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { makeUseStyles, useTheme } from "../../theme/ThemeContext";
import { spacing } from "../../theme/spacing";
import { addDays, formatLongDate } from "../../utils/date";
import { lightTick } from "../../hooks/useHaptics";
import { IconButton } from "../ui/controls";

export function TodayHeader({ date, today, onSelect, onMenu, onCalendar, onSettings }: {
  date: string;
  today: string;
  onSelect: (date: string) => void;
  onMenu: () => void;
  onCalendar: () => void;
  onSettings: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { colors, typography } = useTheme();
  const styles = useStyles();
  const move = (step: number) => {
    lightTick();
    onSelect(addDays(date, step));
  };
  return (
    <View style={[styles.line, { paddingTop: insets.top }]}>
      <IconButton name="menu-outline" accessibilityLabel="Open menu" onPress={onMenu} />
      <View style={styles.navigation}>
        <IconButton name="chevron-back" size={18} accessibilityLabel="Previous day" onPress={() => move(-1)} />
        <Pressable accessibilityRole="button" accessibilityLabel={`Choose date, ${formatLongDate(date)}`}
          onPress={onCalendar} style={({ pressed }) => [styles.date, pressed && styles.pressed]}>
          <Text style={typography.h3}>{date === today ? "Today" : formatLongDate(date)}</Text>
          <Text style={typography.caption}>{date === today ? formatLongDate(date) : "Calendar"}</Text>
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Next day" disabled={date === today}
          onPress={() => move(1)} style={styles.arrow}>
          <Ionicons name="chevron-forward" size={18} color={date === today ? colors.border : colors.text} />
        </Pressable>
      </View>
      <IconButton name="settings-outline" accessibilityLabel="Open settings" onPress={onSettings} />
    </View>
  );
}

const useStyles = makeUseStyles(() => StyleSheet.create({
  line: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  navigation: { flexDirection: "row", alignItems: "center", justifyContent: "center", flex: 1 },
  date: { alignItems: "center", justifyContent: "center", gap: 2, minHeight: 48, flexShrink: 1, paddingHorizontal: spacing.md },
  arrow: { width: 36, height: 44, alignItems: "center", justifyContent: "center" },
  pressed: { opacity: 0.65 },
}));
