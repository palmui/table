import test from 'node:test';
import assert from 'node:assert/strict';
import { createTableEntries, tableRowIdentity, tableCollator, compareTableValues, sortTableRows, nextTableSort, updateTableSelection, tableSelection } from '../dist/index.js';

test('table row keys preserve their types, source order and original row references', () => {
  const rows = Object.freeze([Object.freeze({ id: 0 }), Object.freeze({ id: '0' }), Object.freeze({ id: '' }), Object.freeze({ id: -2 })]);
  const reads = [];
  const entries = createTableEntries(rows, row => { reads.push(row); return row.id; });
  assert.deepEqual(reads, rows);
  assert.deepEqual(entries.map(entry => tableRowIdentity(entry.key)), ['number:0', 'string:0', 'string:', 'number:-2']);
  for (const [index, entry] of entries.entries()) assert.equal(entry.row, rows[index]);
  for (const invalid of [Infinity, -Infinity, NaN, true, null, undefined, {}, 1n]) {
    assert.throws(() => createTableEntries([{ id: invalid }], row => row.id), TypeError);
  }
  assert.throws(() => createTableEntries([{ id: 0 }, { id: -0 }], row => row.id), /Duplicate table row key/);
  assert.throws(() => createTableEntries([{ id: 'x' }, { id: 'x' }], row => row.id), /Duplicate table row key/);
});

test('locale collation retains natural ordering and base sensitivity even for an unsupported locale syntax', () => {
  for (const locale of ['en', 'bad_locale']) {
    const collator = tableCollator(locale);
    assert.ok(collator.compare('item2', 'item10') < 0, locale);
    assert.equal(collator.compare('A', 'a'), 0, locale);
    assert.equal(collator.compare('é', 'e'), 0, locale);
  }
  // Swedish collation orders these letters after z rather than treating
  // them as accented variants of a and o, unlike English base collation.
  const swedish = tableCollator('sv');
  assert.ok(swedish.compare('z', 'å') < 0);
  assert.ok(swedish.compare('å', 'ä') < 0);
  assert.ok(swedish.compare('ä', 'ö') < 0);
});

test('comparison implements an antisymmetric order with equivalent keys and missing values always last', () => {
  // Independent ordered equivalence classes for English base collation.
  const groups = [[-Infinity], [-2], [0, -0], [10], [Infinity], ['a', 'A', 'á'], ['x2'], ['x10'], [null, undefined, NaN]];
  const collator = tableCollator('en');
  for (const direction of ['ascending', 'descending']) {
    const ordered = direction === 'ascending' ? groups : [...groups.slice(0, -1).reverse(), groups.at(-1)];
    for (const [left, values] of ordered.entries()) {
      for (const [right, others] of ordered.entries()) {
        for (const a of values) for (const b of others) {
          const actual = compareTableValues(a, b, direction, collator);
          assert.ok(Number.isFinite(actual), 'comparison result must be finite');
          assert.ok(Math.sign(actual) === Math.sign(left - right), `${direction}: ${String(a)} vs ${String(b)}`);
        }
      }
    }
  }
});

test('manual, absent, unknown and disabled sorting never read a sort accessor', () => {
  const entries = Object.freeze(createTableEntries([{ id: 1 }, { id: 2 }], row => row.id));
  const fail = () => { assert.fail('inactive sort must not evaluate a row'); };
  const columns = Object.freeze([
    { key: 'valid', label: 'Valid', sortable: true, value: fail },
    { key: 'disabled', label: 'Disabled', sortable: false, value: fail },
    { key: 'default', label: 'Default', value: fail },
  ]);
  for (const sort of [null, undefined, { key: 'missing', direction: 'ascending' }, { key: 'disabled', direction: 'ascending' }, { key: 'default', direction: 'descending' }]) {
    assert.equal(sortTableRows(entries, columns, sort), entries);
  }
  assert.equal(sortTableRows(entries, columns, { key: 'valid', direction: 'ascending' }, 'manual'), entries);
});

test('default value sorting preserves entry identity and stable collation ties in both directions', () => {
  const entries = Object.freeze(createTableEntries(['a10', 'É', 'e', 'A2', 'A10', null].map((value, id) => Object.freeze({ value, id })), row => row.id));
  const reads = [];
  const columns = [{ key: 'v', label: 'Value', sortable: true, value: row => { reads.push(row.id); return row.value; } }];
  const collator = tableCollator('en');
  for (const [direction, expected] of [['ascending', [3, 0, 4, 1, 2, 5]], ['descending', [1, 2, 0, 4, 3, 5]]]) {
    reads.length = 0;
    const result = sortTableRows(entries, columns, { key: 'v', direction }, 'local', collator);
    assert.deepEqual(reads, [0, 1, 2, 3, 4, 5]);
    assert.deepEqual(result.map(entry => entry.key), expected);
    for (const [i, entry] of result.entries()) assert.equal(entry, entries[expected[i]]);
    assert.deepEqual(entries.map(entry => entry.key), [0, 1, 2, 3, 4, 5]);
  }
  assert.deepEqual(nextTableSort({ key: 'old', direction: 'descending' }, 'new'), { key: 'new', direction: 'ascending' });
});

test('selection distinguishes numeric and textual keys and preserves both selection order and page order', () => {
  const entries = Object.freeze(createTableEntries([{ id: 1 }, { id: '1' }, { id: 2 }], row => row.id));
  const hidden = tableSelection(entries, new Set(['1', 99]));
  assert.deepEqual(hidden, { keys: ['1', 99], visible: [entries[1]], count: 2, allSelected: false, indeterminate: true });
  assert.equal(hidden.visible[0], entries[1]);
  const all = tableSelection(entries, new Set([99, 2, '1', 1]));
  assert.deepEqual(all, { keys: [99, 2, '1', 1], visible: [...entries], count: 4, allSelected: true, indeterminate: false });
  for (const [i, entry] of all.visible.entries()) assert.equal(entry, entries[i]);
  assert.deepEqual(updateTableSelection(new Set([99, '1']), new Set([1, 2]), true), [99, '1', 1, 2]);
  assert.deepEqual(updateTableSelection(all.keys, [1, 2], false), [99, '1']);
  assert.deepEqual(tableSelection([], all.keys), { keys: all.keys, visible: [], count: 4, allSelected: false, indeterminate: false });
});

test('selection updates are non-mutating and no-op edits retain every existing key', () => {
  const selected = new Set([99, '1', 1]);
  const additions = new Set([1, 2]);
  assert.deepEqual(updateTableSelection(selected, additions, true), [99, '1', 1, 2]);
  assert.deepEqual([...selected], [99, '1', 1]);
  assert.deepEqual([...additions], [1, 2]);
  assert.deepEqual(updateTableSelection(selected, [1], false), [99, '1']);
  assert.deepEqual([...selected], [99, '1', 1]);
  for (const checked of [false, true]) {
    assert.deepEqual(updateTableSelection(selected, [], checked), [99, '1', 1]);
  }
  assert.deepEqual(updateTableSelection(selected, [123, 'missing'], false), [99, '1', 1]);
  assert.deepEqual([...selected], [99, '1', 1]);
});

test('default sorting is local and uses Russian collation when locale is omitted', () => {
  const entries = createTableEntries(['A', 'Я', 'А'].map((value, id) => ({ id, value })), row => row.id);
  const columns = [{ key: 'value', label: 'Value', sortable: true, value: row => row.value }];
  const sort = { key: 'value', direction: 'ascending' };
  assert.ok(tableCollator().compare('Я', 'A') < 0);
  assert.deepEqual(sortTableRows(entries, columns, sort).map(entry => entry.key), [2, 1, 0]);
  assert.deepEqual(sortTableRows(entries, columns, { ...sort, direction: 'descending' }).map(entry => entry.key), [0, 1, 2]);
  assert.deepEqual(entries.map(entry => entry.key), [0, 1, 2]);
});
