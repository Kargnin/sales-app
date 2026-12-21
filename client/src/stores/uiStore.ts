import { create } from "zustand";

interface UIState {
  orderListVersion: number;
  resetOrderList: () => void;
  visitListVersion: number;
  resetVisitList: () => void;
  isDrawerOpen: boolean;
  openDrawer: () => void;
  closeDrawer: () => void;
  toggleDrawer: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  orderListVersion: 0,
  resetOrderList: () =>
    set((state) => ({ orderListVersion: state.orderListVersion + 1 })),
  visitListVersion: 0,
  resetVisitList: () =>
    set((state) => ({ visitListVersion: state.visitListVersion + 1 })),
  isDrawerOpen: false,
  openDrawer: () => set({ isDrawerOpen: true }),
  closeDrawer: () => set({ isDrawerOpen: false }),
  toggleDrawer: () => set((state) => ({ isDrawerOpen: !state.isDrawerOpen })),
}));
