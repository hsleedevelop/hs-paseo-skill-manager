import { ScrollView } from "@getpaseo/plugin/client/ui";
import { Fragment, useEffect, useRef, useState, type ReactNode } from "react";
import { useWindowDimensions, View, type ScrollView as NativeScrollView } from "react-native";
import { rowWindow, stepAt } from "./row-window";

/**
 * A long list of rows with one height. It replaces FlatList, which draws ten rows and leaves the rest
 * to InteractionManager: while anything in the app holds an interaction open, another plugin
 * included, those rows never come. Here every row on screen is drawn in the same render.
 */
export function RowList<Item>({ items, rowHeight, keyOf, renderRow, footer, resetOn }: {
  items: readonly Item[]; rowHeight: number; keyOf(item: Item): string; renderRow(item: Item): ReactNode; footer?: ReactNode;
  /** A new value starts the list at its first row. */
  resetOn: unknown;
}) {
  const scroller = useRef<NativeScrollView>(null);
  const { height } = useWindowDimensions();
  const [step, setStep] = useState(0);
  useEffect(() => {
    scroller.current?.scrollTo({ y: 0, animated: false });
    setStep(0);
  }, [resetOn]);
  // The window is at least as tall as the list, and its height is known before any layout.
  const { start, end } = rowWindow(step, Math.ceil(height / rowHeight), items.length);
  return (
    <ScrollView
      ref={scroller}
      keyboardShouldPersistTaps="handled"
      scrollEventThrottle={16}
      onScroll={({ nativeEvent }) => setStep(stepAt(nativeEvent.contentOffset.y, rowHeight))}
      style={{ flex: 1 }}
    >
      <View style={{ height: start * rowHeight }} />
      {items.slice(start, end).map((item) => <Fragment key={keyOf(item)}>{renderRow(item)}</Fragment>)}
      <View style={{ height: (items.length - end) * rowHeight }} />
      {footer}
    </ScrollView>
  );
}
