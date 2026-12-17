import { create } from "zustand";

interface UIState {
  orderListVersion: number;
  resetOrderList: () => void;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  orderListVersion: 0,
  resetOrderList: () =>
    set((state) => ({ orderListVersion: state.orderListVersion + 1 })),
  isDrawerOpen: false,
  openDrawer: () => set({ isDrawerOpen: true }),
  closeDrawer: () => set({ isDrawerOpen: false }),
  toggleDrawer: () => set((state) => ({ isDrawerOpen: !state.isDrawerOpen })),
}));
