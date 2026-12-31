import type { PluginHostProps } from "@getpaseo/plugin/client";
import { Icon } from "@getpaseo/plugin/client/ui";
import type { ReactNode } from "react";
import { Pressable, Text, View } from "react-native";
import type { Kind } from "../shared/skills";

export type Colors = PluginHostProps["theme"]["colors"];
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));
export const wrapRow = { flexDirection: "row", flexWrap: "wrap", gap: 6, alignItems: "center" } as const;

export function Button({ title, colors, onPress, icon, primary = false, disabled = false }: { title: string; colors: Colors; onPress(): void; icon?: string; primary?: boolean; disabled?: boolean }) {
  const color = primary ? colors.accentForeground : colors.foreground;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => ({
        flexDirection: "row", alignItems: "center", gap: 6, paddingVertical: 6, paddingHorizontal: 10, borderRadius: 8,
        backgroundColor: primary ? colors.accent : colors.surface2, opacity: disabled ? 0.45 : pressed ? 0.7 : 1,
      })}
    >
      {icon && <Icon name={icon} size={14} color={color} />}
      <Text style={{ color, fontSize: 13 }}>{title}</Text>
    </Pressable>
  );
}

export function IconButton({ icon, label, colors, onPress, active = false }: { icon: string; label: string; colors: Colors; onPress(): void; active?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active }}
      onPress={onPress}
      hitSlop={6}
      style={({ pressed }) => ({ width: 30, height: 30, alignItems: "center", justifyContent: "center", borderRadius: 8, backgroundColor: active || pressed ? colors.surface2 : "transparent" })}
    >
      <Icon name={icon} size={15} color={active ? colors.foreground : colors.foregroundMuted} />
    </Pressable>
  );
}

/** One of several choices, or with `toggle` an on/off of its own. */
export function Chip({ title, colors, active, onPress, icon, toggle = false }: { title: string; colors: Colors; active: boolean; onPress(): void; icon?: string; toggle?: boolean }) {
  const color = active ? colors.accentForeground : colors.foreground;
  return (
    <Pressable
      role={toggle ? "checkbox" : "radio"}
      aria-label={title}
      aria-checked={active}
      onPress={onPress}
      style={{
        flexDirection: "row", alignItems: "center", gap: 4, paddingVertical: 4, paddingHorizontal: 9, borderRadius: 999, borderWidth: 1,
        borderColor: active ? colors.accent : colors.border, backgroundColor: active ? colors.accent : "transparent",
      }}
    >
      <Text style={{ color, fontSize: 12 }}>{title}</Text>
      {icon && <Icon name={icon} size={11} color={color} />}
    </Pressable>
  );
}

export function Tag({ text, colors, tone = "muted" }: { text: string; colors: Colors; tone?: "muted" | "warning" | "success" }) {
  const color = { muted: colors.foregroundMuted, warning: colors.statusWarning, success: colors.statusSuccess }[tone];
  return (
    <View style={{ paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, borderWidth: 1, borderColor: colors.border }}>
      <Text style={{ color, fontSize: 11 }}>{text}</Text>
    </View>
  );
}

/** Says which of the two an entry is. Commands are filled, so they stand out among the skills. */
export function KindBadge({ kind, text, colors }: { kind: Kind; text: string; colors: Colors }) {
  const command = kind === "command";
  const color = command ? colors.accentForeground : colors.foregroundMuted;
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 3, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 4, borderWidth: 1, borderColor: command ? colors.accent : colors.border, backgroundColor: command ? colors.accent : "transparent" }}>
      <Icon name={command ? "Terminal" : "BookOpen"} size={10} color={color} />
      <Text style={{ color, fontSize: 11 }}>{text}</Text>
    </View>
  );
}

export function Notice({ text, colors, tone = "muted" }: { text: string; colors: Colors; tone?: "muted" | "danger" | "warning" }) {
  const color = { muted: colors.foregroundMuted, danger: colors.statusDanger, warning: colors.statusWarning }[tone];
  return <Text accessibilityRole={tone === "danger" ? "alert" : undefined} style={{ color, fontSize: 12, lineHeight: 17 }}>{text}</Text>;
}

export function Section({ title, colors, trailing, children }: { title: string; colors: Colors; trailing?: ReactNode; children: ReactNode }) {
  return (
    <View style={{ gap: 7 }}>
      <View style={wrapRow}>
        <Text accessibilityRole="header" style={{ color: colors.foreground, fontSize: 13, fontWeight: "600" }}>{title}</Text>
        {trailing}
      </View>
      {children}
    </View>
  );
}

export function Body({ children, colors }: { children: ReactNode; colors: Colors }) {
  return <Text selectable style={{ color: colors.foreground, fontSize: 13, lineHeight: 20 }}>{children}</Text>;
}
