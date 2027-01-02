import type {
  AdminMenuItemDto,
  MenuItemDto,
  MenuItemTarget,
  MenuItemType
} from "../../dto/menu.dto.ts";

export const MAX_MENU_DEPTH = 5;

export interface EditableMenuItem extends Omit<AdminMenuItemDto, "children"> {
  children: EditableMenuItem[];
}

interface ItemLocation {
  list: EditableMenuItem[];
  index: number;
  depth: number;
  parent: EditableMenuItem | null;
  parentList: EditableMenuItem[] | null;
  parentIndex: number;
}

function cloneTree(items: EditableMenuItem[]): EditableMenuItem[] {
  return items.map((item) => ({
    ...item,
    children: cloneTree(item.children ?? [])
  }));
}

function findLocation(
  list: EditableMenuItem[],
  id: string,
  depth = 1,
  parent: EditableMenuItem | null = null,
  parentList: EditableMenuItem[] | null = null,
  parentIndex = -1
): ItemLocation | null {
  for (let i = 0; i < list.length; i++) {
    const item = list[i];
    if (item.id === id) {
      return { list, index: i, depth, parent, parentList, parentIndex };
    }
    const found = findLocation(item.children ?? [], id, depth + 1, item, list, i);
    if (found) return found;
  }
  return null;
}

export function getSubtreeHeight(item: EditableMenuItem): number {
  if (!item.children || item.children.length === 0) return 1;
  let maxChild = 0;
  for (const child of item.children) {
    const h = getSubtreeHeight(child);
    if (h > maxChild) maxChild = h;
  }
  return 1 + maxChild;
}

export function getMaxTreeDepth(items: EditableMenuItem[]): number {
  if (!items || items.length === 0) return 0;
  let max = 0;
  for (const item of items) {
    const h = getSubtreeHeight(item);
    if (h > max) max = h;
  }
  return max;
}

export function canMoveItemUp(items: EditableMenuItem[], id: string): boolean {
  const loc = findLocation(items, id);
  return Boolean(loc && loc.index > 0);
}

export function moveItemUp(items: EditableMenuItem[], id: string): EditableMenuItem[] {
  const next = cloneTree(items);
  const loc = findLocation(next, id);
  if (!loc || loc.index <= 0) return next;
  const [item] = loc.list.splice(loc.index, 1);
  loc.list.splice(loc.index - 1, 0, item);
  return next;
}

export function canMoveItemDown(items: EditableMenuItem[], id: string): boolean {
  const loc = findLocation(items, id);
  return Boolean(loc && loc.index < loc.list.length - 1);
}

export function moveItemDown(items: EditableMenuItem[], id: string): EditableMenuItem[] {
  const next = cloneTree(items);
  const loc = findLocation(next, id);
  if (!loc || loc.index >= loc.list.length - 1) return next;
  const [item] = loc.list.splice(loc.index, 1);
  loc.list.splice(loc.index + 1, 0, item);
  return next;
}

export function canIndentItem(
  items: EditableMenuItem[],
  id: string,
  maxDepth = MAX_MENU_DEPTH
): boolean {
  const loc = findLocation(items, id);
  if (!loc || loc.index <= 0) return false;
  const item = loc.list[loc.index];
  const newDepth = loc.depth + 1;
  const deepestDescendant = newDepth + getSubtreeHeight(item) - 1;
  return deepestDescendant <= maxDepth;
}

export function indentItem(
  items: EditableMenuItem[],
  id: string,
  maxDepth = MAX_MENU_DEPTH
): EditableMenuItem[] {
  if (!canIndentItem(items, id, maxDepth)) return items;
  const next = cloneTree(items);
  const loc = findLocation(next, id);
  if (!loc || loc.index <= 0) return next;
  const prevSibling = loc.list[loc.index - 1];
  const [item] = loc.list.splice(loc.index, 1);
  prevSibling.children.push(item);
  return next;
}

export function canOutdentItem(items: EditableMenuItem[], id: string): boolean {
  const loc = findLocation(items, id);
  return Boolean(loc && loc.depth > 1 && loc.parentList);
}

export function outdentItem(items: EditableMenuItem[], id: string): EditableMenuItem[] {
  const next = cloneTree(items);
  const loc = findLocation(next, id);
  if (!loc || loc.depth <= 1 || !loc.parentList || loc.parentIndex < 0) return next;
  const [item] = loc.list.splice(loc.index, 1);
  loc.parentList.splice(loc.parentIndex + 1, 0, item);
  return next;
}

export type MenuDropPosition = "before" | "inside" | "after";

function containsId(item: EditableMenuItem, targetId: string): boolean {
  if (item.id === targetId) return true;
  for (const child of item.children ?? []) {
    if (containsId(child, targetId)) return true;
  }
  return false;
}

export function canDropItem(
  items: EditableMenuItem[],
  dragId: string,
  targetId: string,
  position: MenuDropPosition,
  maxDepth = MAX_MENU_DEPTH
): boolean {
  if (!dragId || !targetId || dragId === targetId) return false;
  const dragLoc = findLocation(items, dragId);
  const targetLoc = findLocation(items, targetId);
  if (!dragLoc || !targetLoc) return false;

  const dragItem = dragLoc.list[dragLoc.index];
  if (containsId(dragItem, targetId)) return false;

  const newDepth = position === "inside" ? targetLoc.depth + 1 : targetLoc.depth;
  const deepestDescendant = newDepth + getSubtreeHeight(dragItem) - 1;
  return deepestDescendant <= maxDepth;
}

export function moveItemToTarget(
  items: EditableMenuItem[],
  dragId: string,
  targetId: string,
  position: MenuDropPosition,
  maxDepth = MAX_MENU_DEPTH
): EditableMenuItem[] {
  if (!canDropItem(items, dragId, targetId, position, maxDepth)) return items;
  const next = cloneTree(items);
  const dragLoc = findLocation(next, dragId);
  if (!dragLoc) return items;

  const [dragItem] = dragLoc.list.splice(dragLoc.index, 1);
  const targetLoc = findLocation(next, targetId);
  if (!targetLoc) return items;

  if (position === "inside") {
    targetLoc.list[targetLoc.index].children.push(dragItem);
  } else if (position === "before") {
    targetLoc.list.splice(targetLoc.index, 0, dragItem);
  } else {
    targetLoc.list.splice(targetLoc.index + 1, 0, dragItem);
  }
  return next;
}

export function removeItemById(items: EditableMenuItem[], id: string): EditableMenuItem[] {
  const next = cloneTree(items);
  const loc = findLocation(next, id);
  if (!loc) return next;
  loc.list.splice(loc.index, 1);
  return next;
}

export function updateItemById(
  items: EditableMenuItem[],
  id: string,
  patch: Partial<Omit<EditableMenuItem, "id" | "children">>
): EditableMenuItem[] {
  const next = cloneTree(items);
  const loc = findLocation(next, id);
  if (!loc) return next;
  loc.list[loc.index] = {
    ...loc.list[loc.index],
    ...patch
  };
  return next;
}

export function appendRootItem(
  items: EditableMenuItem[],
  item: EditableMenuItem
): EditableMenuItem[] {
  return [...cloneTree(items), { ...item, children: cloneTree(item.children ?? []) }];
}

export function serializeMenuItems(items: EditableMenuItem[]): MenuItemDto[] {
  return items.map((item) => {
    const out: MenuItemDto = {
      id: item.id,
      label: item.label.trim(),
      type: item.type as MenuItemType,
      target: (item.target === "_blank" ? "_blank" : "_self") as MenuItemTarget,
      children: serializeMenuItems(item.children ?? [])
    };
    if (item.type === "custom" && item.url !== undefined) {
      out.url = item.url.trim();
    }
    if ((item.type === "content" || item.type === "term") && item.entityId) {
      out.entityId = item.entityId;
    }
    if (item.cssClass && item.cssClass.trim()) {
      out.cssClass = item.cssClass.trim();
    }
    return out;
  });
}

export function slugifyMenuName(name: string): string {
  return name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 120);
}
