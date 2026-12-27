import { useSettings } from "@getpaseo/plugin/client";
import { useRef, useState, type ReactNode } from "react";
import { PanResponder, View, type ViewProps, type ViewStyle } from "react-native";
import { layoutSettings } from "../shared/settings";
import { clampListWidth, DEFAULT_LIST_WIDTH, KEY_STEP, MIN_LIST_WIDTH, maxListWidth } from "./split-width";
import type { Colors } from "./ui";

/** Web props that React Native's types leave out. Native ignores them. */
type WebProps = { onKeyDown?(event: { key: string; preventDefault(): void }): void };
const Handle = View as React.ComponentType<ViewProps & WebProps>;
const dragStyle = { cursor: "col-resize", userSelect: "none", touchAction: "none" } as unknown as ViewStyle;

/**
 * The list beside the detail, with a bar between them to drag. The width lives here, so a drag does
 * not draw either pane's rows again.
 */
export function SplitView({ list, detail, label, colors }: { list: ReactNode; detail: ReactNode; label: string; colors: Colors }) {
  const settings = useSettings(layoutSettings);
  const [total, setTotal] = useState(0);
  const [dragged, setDragged] = useState<number | null>(null);
  const [active, setActive] = useState(false);
  const stored = settings.status === "ready" ? settings.values.listWidth : DEFAULT_LIST_WIDTH;
  const width = clampListWidth(dragged ?? stored, total);

  const save = (next: number) => {
    setDragged(next);
    if (settings.status === "ready") void settings.save({ listWidth: next }, settings.revision);
  };
  // The responder is made once and reads the newest values from here.
  const latest = useRef({ width, total, save });
  latest.current = { width, total, save };
  const start = useRef(0);
  const [pan] = useState(() => {
    const at = (dx: number) => clampListWidth(start.current + dx, latest.current.total);
    const finish = (dx: number) => {
      setActive(false);
      if (at(dx) !== start.current) latest.current.save(at(dx));
    };
    return PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = latest.current.width;
        setActive(true);
      },
      onPanResponderMove: (_event, { dx }) => setDragged(at(dx)),
      onPanResponderRelease: (_event, { dx }) => finish(dx),
      onPanResponderTerminate: (_event, { dx }) => finish(dx),
    });
  });

  return (
    <View style={{ flex: 1, flexDirection: "row", backgroundColor: colors.surface0 }} onLayout={({ nativeEvent }) => setTotal(nativeEvent.layout.width)}>
      <View style={{ width }}>{list}</View>
      <Handle
        {...pan.panHandlers}
        role="separator"
        aria-label={label}
        aria-valuenow={width}
        aria-valuemin={MIN_LIST_WIDTH}
        aria-valuemax={maxListWidth(total)}
        tabIndex={0}
        onKeyDown={(event) => {
          const step = event.key === "ArrowLeft" ? -KEY_STEP : event.key === "ArrowRight" ? KEY_STEP : 0;
          if (step === 0) return;
          event.preventDefault();
          save(clampListWidth(width + step, total));
        }}
        style={[{ width: 9, alignItems: "center" }, dragStyle]}
      >
        <View style={{ flex: 1, width: active ? 3 : 1, backgroundColor: active ? colors.accent : colors.border }} />
      </Handle>
      <View style={{ flex: 1, minWidth: 0 }}>{detail}</View>
    </View>
  );
}
