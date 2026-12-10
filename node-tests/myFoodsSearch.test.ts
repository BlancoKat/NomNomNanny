import assert from 'node:assert/strict';
import { test } from 'node:test';
import { filterFoodsByName, foodNameMatches, type NamedFood } from '../src/lib/myFoodsSearch.ts';

const foods: NamedFood[] = [
  { id: 1, name: 'Greek yogurt' },
  { id: 2, name: 'Chicken salad with a very long homemade name that still matches a short piece' },
  { id: 3, name: 'Rolled oats' },
  { id: 4, name: '  Banana bread  ' },
  { id: 5, name: 'Crème brûlée' },
  { id: 6, name: 'Chicken\nsalad wrap' },
];

function names(query: string, keepIds: readonly number[] = []): string[] {
  return filterFoodsByName(foods, query, keepIds).map((food) => food.name);
}

test('a blank query leaves the full list in its saved order', () => {
  assert.deepEqual(names(''), foods.map((food) => food.name));
  assert.deepEqual(names('   '), foods.map((food) => food.name));
  assert.deepEqual(names('\n\t'), foods.map((food) => food.name));
});

test('matching is a case-insensitive substring, including the middle of a long name', () => {
  assert.deepEqual(names('YOGURT'), ['Greek yogurt']);
  assert.deepEqual(names('yog'), ['Greek yogurt']);
  assert.deepEqual(names('homemade'), [
    'Chicken salad with a very long homemade name that still matches a short piece',
  ]);
  assert.deepEqual(names('oat'), ['Rolled oats']);
  assert.deepEqual(names('bread'), ['  Banana bread  ']);
  assert.equal(foodNameMatches('Greek yogurt', '  Greek   '), true);
});

test('line breaks and repeated spaces in a saved name still match a typed phrase', () => {
  assert.deepEqual(names('chicken salad'), [
    'Chicken salad with a very long homemade name that still matches a short piece',
    'Chicken\nsalad wrap',
  ]);
  assert.deepEqual(names('  salad   wrap '), ['Chicken\nsalad wrap']);
});

test('accented letters match when the case differs', () => {
  assert.deepEqual(names('BRÛLÉE'), ['Crème brûlée']);
  assert.deepEqual(names('crème'), ['Crème brûlée']);
});

test('a query that matches nothing yields an empty list', () => {
  assert.deepEqual(names('pizza'), []);
  assert.deepEqual(names('2'), []);
  assert.deepEqual(filterFoodsByName([], 'oat'), []);
});

test('filtering does not mutate or reorder the saved foods', () => {
  const original = foods.map((food) => ({ ...food }));
  const result = filterFoodsByName(foods, 'chicken');
  result.reverse();
  assert.deepEqual(foods, original);
  assert.deepEqual(
    filterFoodsByName(foods, 'chicken').map((food) => food.id),
    [2, 6],
  );
});

test('the food being renamed stays on screen even when its new name no longer matches', () => {
  const editing: NamedFood[] = [
    { id: 1, name: 'Skyr' },
    { id: 3, name: 'Rolled oats' },
  ];
  assert.deepEqual(
    filterFoodsByName(editing, 'yogurt', [1]).map((food) => food.id),
    [1],
  );
  assert.deepEqual(
    filterFoodsByName(editing, 'oat', [1]).map((food) => food.id),
    [1, 3],
  );
  assert.deepEqual(
    filterFoodsByName(editing, '', [1]).map((food) => food.id),
    [1, 3],
  );
});
