import { act, fireEvent, screen } from "@testing-library/react-native";
import { DeviceEventEmitter } from "react-native";

// A 360 × 720 dp window. The native stack header (if shown) is outside
// the form's layout, but Android reports the keyboard in screen coordinates.
export async function showKeyboard(headerHeight: number) {
  await fireEvent(screen.root!, "layout", {
    persist: jest.fn(),
    nativeEvent: {
      layout: { x: 0, y: 0, height: 720 - headerHeight, width: 360 },
    },
  });
  await act(() =>
    DeviceEventEmitter.emit("keyboardDidShow", {
      duration: 0,
      endCoordinates: { height: 300, screenY: 420 },
    }),
  );
}

export async function hideKeyboard() {
  await act(() =>
    DeviceEventEmitter.emit("keyboardDidHide", {
      duration: 0,
      endCoordinates: { height: 0, screenY: 720 },
    }),
  );
}
