import type { InstanceId, InstanceInfo } from "@protocol/types";
import {
  getWorkspaceGroupKey,
  groupInstancesByWorkspace,
} from "./workspaceGrouping";

export function getAdjacentInstanceIdByWorkspace(
  instances: InstanceInfo[],
  currentId: InstanceId,
  offset: -1 | 1,
  collapsedWorkspaces: Record<string, boolean>,
): InstanceId | undefined {
  const ordered = groupInstancesByWorkspace(instances).flatMap(
    (group) => group.instances,
  );
  const currentIndex = ordered.findIndex(
    (instance) => instance.id === currentId,
  );
  if (currentIndex === -1) return;

  for (
    let index = currentIndex + offset;
    index >= 0 && index < ordered.length;
    index += offset
  ) {
    const instance = ordered[index];
    const groupKey = getWorkspaceGroupKey(
      instance.edgeId,
      instance.cwd,
      instance.gitRepoId,
    );
    if (!collapsedWorkspaces[groupKey]) return instance.id;
  }
}
