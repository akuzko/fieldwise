// Type-level tests: checked by `tsc -p prototype/v2`, never executed.
import { expectTypeOf } from 'vitest';
import type { ArrayPath, Path, PathOf, PathValue } from '../../types/paths.js';

type Order = {
  id: number;
  customer: { name: string; email?: string };
  shipping: Address | null;
  billing?: Address;
  items: { sku: string; qty: number; tags: string[] }[];
  headers: Record<string, string>;
  dimensions: [width: number, height: number];
  placedAt: Date;
  attachment: Blob | null;
};

type Address = { street: string; city: string };

declare const anyPath: Path<Order>;

// --- Path ---------------------------------------------------------------

expectTypeOf<'id'>().toExtend<Path<Order>>();
expectTypeOf<'customer'>().toExtend<Path<Order>>();
expectTypeOf<'customer.name'>().toExtend<Path<Order>>();
expectTypeOf<'customer.email'>().toExtend<Path<Order>>();
// Nullable and optional parents are descended into.
expectTypeOf<'shipping.city'>().toExtend<Path<Order>>();
expectTypeOf<'billing.street'>().toExtend<Path<Order>>();
// Arrays: whole array, element, element field, nested array element.
expectTypeOf<'items'>().toExtend<Path<Order>>();
expectTypeOf<'items.0'>().toExtend<Path<Order>>();
expectTypeOf<'items.12.sku'>().toExtend<Path<Order>>();
expectTypeOf<'items.0.tags.3'>().toExtend<Path<Order>>();
// Template literals built from a number variable.
declare const i: number;
expectTypeOf<`items.${typeof i}.qty`>().toExtend<Path<Order>>();
// Records accept any key.
expectTypeOf<'headers.X-Token'>().toExtend<Path<Order>>();
// Tuples only accept their indices.
expectTypeOf<'dimensions.1'>().toExtend<Path<Order>>();
expectTypeOf<'dimensions.2'>().not.toExtend<Path<Order>>();
// Atomic values have no sub-paths.
expectTypeOf<'placedAt'>().toExtend<Path<Order>>();
expectTypeOf<'placedAt.getTime'>().not.toExtend<Path<Order>>();
expectTypeOf<'attachment.size'>().not.toExtend<Path<Order>>();
expectTypeOf<'customer.name.length'>().not.toExtend<Path<Order>>();
// Typos are rejected.
expectTypeOf<'customer.nmae'>().not.toExtend<Path<Order>>();
expectTypeOf<'items.first.sku'>().not.toExtend<Path<Order>>();
expectTypeOf<'items.0.sku.'>().not.toExtend<Path<Order>>();
expectTypeOf<''>().not.toExtend<Path<Order>>();
expectTypeOf(anyPath).toBeString();

// --- PathValue ----------------------------------------------------------

expectTypeOf<PathValue<Order, 'id'>>().toEqualTypeOf<number>();
expectTypeOf<PathValue<Order, 'customer.email'>>().toEqualTypeOf<
  string | undefined
>();
expectTypeOf<PathValue<Order, 'shipping'>>().toEqualTypeOf<Address | null>();
// Through a nullable / optional parent: `| undefined`.
expectTypeOf<PathValue<Order, 'shipping.city'>>().toEqualTypeOf<
  string | undefined
>();
expectTypeOf<PathValue<Order, 'billing.city'>>().toEqualTypeOf<
  string | undefined
>();
expectTypeOf<PathValue<Order, 'items.0'>>().toEqualTypeOf<Order['items'][0]>();
expectTypeOf<PathValue<Order, `items.${number}.qty`>>().toEqualTypeOf<number>();
expectTypeOf<PathValue<Order, 'items.0.tags.1'>>().toEqualTypeOf<string>();
expectTypeOf<PathValue<Order, 'headers.Accept'>>().toEqualTypeOf<string>();
expectTypeOf<PathValue<Order, 'dimensions.0'>>().toEqualTypeOf<number>();
expectTypeOf<PathValue<Order, 'placedAt'>>().toEqualTypeOf<Date>();

// --- ArrayPath / PathOf -------------------------------------------------

expectTypeOf<ArrayPath<Order>>().toEqualTypeOf<
  'items' | `items.${number}.tags` | 'dimensions'
>();

expectTypeOf<'customer.name'>().toExtend<PathOf<Order, string>>();
expectTypeOf<`items.${number}.sku`>().toExtend<PathOf<Order, string>>();
expectTypeOf<'headers.X'>().toExtend<PathOf<Order, string>>();
expectTypeOf<'id'>().not.toExtend<PathOf<Order, string>>();
// Optional strings are not strings.
expectTypeOf<'customer.email'>().not.toExtend<PathOf<Order, string>>();
expectTypeOf<'customer.email'>().toExtend<
  PathOf<Order, string | undefined>
>();

// --- Recursive types ----------------------------------------------------

type Category = { name: string; children: Category[] };

// Bounded by MaxDepth (8 segments) instead of failing with "excessively deep".
expectTypeOf<'children.0.children.1.name'>().toExtend<Path<Category>>();
expectTypeOf<'children.0.children.1.children.2.name'>().toExtend<
  Path<Category>
>();
expectTypeOf<'children.0.children.1.children.2.children.3.name'>().not.toExtend<
  Path<Category>
>();
expectTypeOf<
  PathValue<Category, 'children.0.children.1.name'>
>().toEqualTypeOf<string>();

// --- Loose types --------------------------------------------------------

type Loose = { meta: unknown; extra: any; known: { a: string } };
expectTypeOf<'meta.anything.at.all'>().toExtend<Path<Loose>>();
expectTypeOf<'extra.x'>().toExtend<Path<Loose>>();
expectTypeOf<PathValue<Loose, 'extra.x'>>().toBeAny();
expectTypeOf<'known.b'>().not.toExtend<Path<Loose>>();

// --- Interfaces and classes behave like object types --------------------

interface Profile {
  name: string;
  address: Address;
}
expectTypeOf<'address.city'>().toExtend<Path<Profile>>();
