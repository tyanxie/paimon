import type { InstanceInfo } from "@protocol/types";
import { describe, expect, test } from "bun:test";
import {
  getAdjacentInstanceId,
  groupInstancesByEdge,
} from "./instanceNavigation";

function instance(id: string, edgeId: string, pid: number): InstanceInfo {
  return {
    id,
    edgeId,
    hostname: "host",
    cwd: "/project",
    homedir: "/home",
    pid,
    status: "idle",
    model: { provider: "provider", id: "model" },
    connectedAt: 0,
    lastHeartbeat: 0,
  };
}

const instances = [
  instance("z-two", "edge-z", 100),
  instance("b-two", "edge-b", 10),
  instance("a-three", "edge-a", 100),
  instance("a-two", "edge-a", 10),
  instance("z-one", "edge-z", 2),
  instance("b-one", "edge-b", 10),
  instance("a-one", "edge-a", 2),
];

const order = ["a-one", "a-two", "a-three", "b-one", "b-two", "z-one", "z-two"];

describe("实例列表顺序与相邻导航", () => {
  test("按 Edge 分组、PID 数值升序及同 PID 的 ID 升序排序，保留原始数组和对象", () => {
    const original = [...instances];
    const groups = groupInstancesByEdge(instances);
    expect(groups.map(([edgeId]) => edgeId)).toEqual([
      "edge-a",
      "edge-b",
      "edge-z",
    ]);
    const ordered = groups.flatMap(([, group]) => group);
    expect(ordered.map((item) => item.id)).toEqual(order);
    for (const item of instances) {
      expect(ordered.find((entry) => entry.id === item.id)).toBe(item);
    }
    expect(instances).toEqual(original);
  });

  test("前后查找使用与分组列表一致的顺序，首尾不循环", () => {
    for (const [index, id] of order.entries()) {
      expect(getAdjacentInstanceId(instances, id, -1, {})).toBe(
        order[index - 1],
      );
      expect(getAdjacentInstanceId(instances, id, 1, {})).toBe(
        order[index + 1],
      );
    }
  });

  test("重连上报顺序变化不影响分组排序和相邻导航", () => {
    const inputs = [
      [...instances].reverse(),
      [...instances.slice(3), ...instances.slice(0, 3)],
    ];
    for (const input of inputs) {
      const original = [...input];
      expect(
        groupInstancesByEdge(input).flatMap(([, group]) =>
          group.map((item) => item.id),
        ),
      ).toEqual(order);
      for (const [index, id] of order.entries()) {
        expect(getAdjacentInstanceId(input, id, -1, {})).toBe(order[index - 1]);
        expect(getAdjacentInstanceId(input, id, 1, {})).toBe(order[index + 1]);
      }
      expect(input).toEqual(original);
    }
  });

  test("跳过折叠组，包括当前实例位于折叠组的情况", () => {
    const collapsed = { "edge-b": true };
    expect(getAdjacentInstanceId(instances, "a-three", 1, collapsed)).toBe(
      "z-one",
    );
    expect(getAdjacentInstanceId(instances, "z-one", -1, collapsed)).toBe(
      "a-three",
    );
    expect(getAdjacentInstanceId(instances, "b-one", 1, collapsed)).toBe(
      "z-one",
    );
    expect(getAdjacentInstanceId(instances, "b-two", -1, collapsed)).toBe(
      "a-three",
    );
    expect(
      getAdjacentInstanceId(instances, "a-three", 1, {
        "edge-b": true,
        "edge-z": true,
      }),
    ).toBeUndefined();
  });

  test("空列表或未知当前实例不产生导航目标", () => {
    expect(groupInstancesByEdge([])).toEqual([]);
    for (const offset of [-1, 1] as const) {
      expect(getAdjacentInstanceId([], "missing", offset, {})).toBeUndefined();
      expect(
        getAdjacentInstanceId(instances, "missing", offset, {}),
      ).toBeUndefined();
    }
  });
});
