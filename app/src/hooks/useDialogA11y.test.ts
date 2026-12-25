import { describe, expect, it } from "vitest";
import { chooseRestoreTarget } from "./useDialogA11y";

type MockElement = {
  isConnected?: boolean;
  closest?: (selector: string) => unknown;
  contains?: (other: unknown) => boolean;
};

const body: MockElement = {};
const html: MockElement = {};
const dialog = (contains: (other: unknown) => boolean) => ({ contains });
const connectedOutside: MockElement = { isConnected: true };
const opts = (currentDialog: ReturnType<typeof dialog> | null = null) => ({
  body,
  documentElement: html,
  dialog: currentDialog,
});

describe("chooseRestoreTarget", () => {
  it("uses the connected last outside element when active is body", () => {
    expect(chooseRestoreTarget(body, connectedOutside, opts())).toBe(connectedOutside);
  });

  it("keeps body when the last outside element is disconnected", () => {
    const disconnected: MockElement = { isConnected: false };
    expect(chooseRestoreTarget(body, disconnected, opts())).toBe(body);
  });

  it("keeps a normal active element", () => {
    const active: MockElement = {};
    expect(chooseRestoreTarget(active, connectedOutside, opts())).toBe(active);
  });

  it("uses the last outside element when active is inside another dialog", () => {
    const active: MockElement = { closest: () => ({}) };
    expect(chooseRestoreTarget(active, connectedOutside, opts(dialog(() => false)))).toBe(
      connectedOutside
    );
  });

  it("keeps active when it is inside this dialog", () => {
    const active: MockElement = { closest: () => ({}) };
    expect(chooseRestoreTarget(active, connectedOutside, opts(dialog((item) => item === active)))).toBe(
      active
    );
  });
});
