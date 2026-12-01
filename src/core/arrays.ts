/**
 * Array operations as `order` lists for `FormStore.rearrange`: for each item
 * of the new array, the index it had before, or `null` for a new item.
 */
export type Order = (number | null)[];

const range = (length: number) => Array.from({ length }, (_, index) => index);

const clamp = (index: number, length: number) =>
  Math.max(0, Math.min(index, length));

export function insertOrder(length: number, index: number, count: number): Order {
  const at = clamp(index, length);
  const order: Order = range(length);
  order.splice(at, 0, ...Array<null>(count).fill(null));
  return order;
}

export function removeOrder(length: number, index: number): Order {
  return range(length).filter((oldIndex) => oldIndex !== index);
}

export function moveOrder(length: number, from: number, to: number): Order {
  const order: Order = range(length);
  if (from < 0 || from >= length) return order;
  const [item] = order.splice(from, 1);
  order.splice(clamp(to, length - 1), 0, item);
  return order;
}

export function swapOrder(length: number, a: number, b: number): Order {
  const order: Order = range(length);
  if (a < 0 || b < 0 || a >= length || b >= length) return order;
  [order[a], order[b]] = [order[b], order[a]];
  return order;
}
