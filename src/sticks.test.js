import { describe, expect, it } from 'vitest';
import { Sticks } from './sticks.js';

const pad = (axes, mapping = '') => ({ id: 'Pad', mapping, axes });
const right = (sticks, axes, mapping) => sticks.read(pad(axes, mapping))[1].map((v) => Math.round(v) + 0);

describe('Sticks', () => {
  it('reads a recognized controller as the browser lays it out', () => {
    expect(right(new Sticks(), [0, 0, 1, 0], 'standard')).toEqual([1, 0]);
    expect(right(new Sticks(), [0, 0, 0, 1], 'standard')).toEqual([0, 1]);
  });

  it('is not fooled by a stick that is already pushed when the controller appears', () => {
    const sticks = new Sticks();
    expect(right(sticks, [0, 0, 1, 0])).toEqual([1, 0]);
    expect(right(sticks, [0, 0, 0, 1])).toEqual([0, 1]);
  });

  it('never turns with the up and down of a stick when the trigger beside it rests at one end', () => {
    expect(right(new Sticks(), [0, 0, -1, 1])[0]).not.toBe(1);
  });

  it.each([
    [[0, 0, -1, -1, 0, 0], 4, 5],
    [[0, 0, 0, -1, -1, 0], 2, 5],
    [[0, 0, -1, 0, 0, -1], 3, 4],
  ])('steps over triggers resting at %j', (rest, x, y) => {
    const sticks = new Sticks();
    for (let i = 0; i < 5; i++) sticks.read(pad(rest));
    const push = (axis) => rest.map((v, i) => (i === axis ? 1 : v));
    expect(right(sticks, push(x))).toEqual([1, 0]);
    expect(right(sticks, push(y))).toEqual([0, 1]);
  });

  it('can be shown a layout, whatever its order or direction', () => {
    const sticks = new Sticks();
    const steps = [];
    const rest = [0, 0, 0, 0, 0, 0];
    const at = (axis, value) => pad(rest.map((v, i) => (i === axis ? value : v)));
    sticks.teach(pad(rest), (step) => steps.push(step));
    sticks.learn(at(3, 1), 0.02);
    sticks.learn(at(3, 0.1), 0.02);
    sticks.learn(at(2, 1), 0.02);
    expect(steps).toEqual(['right', 'release', 'up', 'done']);
    expect(right(sticks, at(3, 1).axes)).toEqual([1, 0]);
    expect(right(sticks, at(2, 1).axes)).toEqual([0, -1]);
  });

  it('gives up on a stick the browser does not report', () => {
    const sticks = new Sticks();
    const steps = [];
    sticks.teach(pad([0, 0, 0, 0]), (step) => steps.push(step));
    for (let i = 0; i < 12; i++) sticks.learn(pad([0, 0, 0, 0]), 1);
    expect(steps).toEqual(['right', 'failed']);
    expect(sticks.lesson).toBe(null);
  });
});
