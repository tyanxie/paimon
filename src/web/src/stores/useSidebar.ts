import { create } from "zustand";
import { persist } from "zustand/middleware";

interface SidebarState {
  collapsedWorkspaces: Record<string, boolean>;
  toggleWorkspace: (groupKey: string) => void;
}

export const useSidebar = create<SidebarState>()(
  persist(
    (set) => ({
      collapsedWorkspaces: {},
      toggleWorkspace: (groupKey) =>
        set((state) => ({
          collapsedWorkspaces: {
            ...state.collapsedWorkspaces,
            [groupKey]: !state.collapsedWorkspaces[groupKey],
          },
        })),
    }),
    {
      name: "paimon:sidebar",
      partialize: (state) => ({
        collapsedWorkspaces: state.collapsedWorkspaces,
      }),
    },
  ),
);
