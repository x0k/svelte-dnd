import { expectTypeOf, test } from 'vitest';

import type { DeepReadonly } from './lib/model.ts';

// Mirrors sjsf's DeepReadonly type tests
// (svelte-jsonschema-form/packages/form/src/lib/types.test-d.ts).
test('DeepReadonly', () => {
  expectTypeOf<DeepReadonly<string>>().toEqualTypeOf<string>();
  expectTypeOf<DeepReadonly<number>>().toEqualTypeOf<number>();
  expectTypeOf<DeepReadonly<null>>().toEqualTypeOf<null>();
  expectTypeOf<DeepReadonly<undefined>>().toEqualTypeOf<undefined>();

  expectTypeOf<DeepReadonly<string[]>>().toEqualTypeOf<readonly string[]>();
  expectTypeOf<DeepReadonly<readonly number[]>>().toEqualTypeOf<
    readonly number[]
  >();
  expectTypeOf<DeepReadonly<[string, number]>>().toEqualTypeOf<
    readonly [string, number]
  >();
  expectTypeOf<DeepReadonly<readonly [string, number]>>().toEqualTypeOf<
    readonly [string, number]
  >();

  interface Nested {
    user: {
      name: string;
      address: {
        street: string;
        city: string;
      };
    };
    tags: string[];
  }
  expectTypeOf<DeepReadonly<Nested>>().toEqualTypeOf<{
    readonly user: {
      readonly name: string;
      readonly address: {
        readonly street: string;
        readonly city: string;
      };
    };
    readonly tags: readonly string[];
  }>();

  interface WithOptional {
    required: string;
    optional?: number;
  }
  expectTypeOf<DeepReadonly<WithOptional>>().toEqualTypeOf<{
    readonly required: string;
    readonly optional?: number;
  }>();

  expectTypeOf<DeepReadonly<Record<string, number>>>().toEqualTypeOf<
    Readonly<Record<string, number>>
  >();
  expectTypeOf<DeepReadonly<Record<string, string[]>>>().toEqualTypeOf<
    Readonly<Record<string, readonly string[]>>
  >();
  expectTypeOf<DeepReadonly<Record<string, { x: number }>>>().toEqualTypeOf<
    Readonly<Record<string, { readonly x: number }>>
  >();

  // Class instances are kept intact instead of being mapped.
  expectTypeOf<DeepReadonly<File>>().toEqualTypeOf<File>();
  expectTypeOf<DeepReadonly<Date>>().toEqualTypeOf<Date>();

  class CustomValue {
    value = 1;
    getValue() {
      return this.value;
    }
  }
  expectTypeOf<DeepReadonly<CustomValue>>().toEqualTypeOf<CustomValue>();
  expectTypeOf<DeepReadonly<{ custom: CustomValue }>>().toEqualTypeOf<{
    readonly custom: CustomValue;
  }>();
});
