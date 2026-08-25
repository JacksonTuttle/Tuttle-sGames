/**
 * dragGesture.test.jsx — the half of dragging that is events rather than sums.
 *
 * dragMove.test.js covers where a building lands. This covers WHEN a gesture is
 * a drag at all, and the thing that nearly shipped broken: a browser fires a
 * `click` after a drag, and in this editor that click means something.
 *
 * jsdom has no layout, so getBoundingClientRect is all zeros here and the
 * COORDINATES a drag reports are meaningless — that is fine, and it is why
 * nothing below asserts a position. What jsdom does model faithfully is the
 * order and delivery of pointer events, which is exactly what is being checked.
 */
import { describe, it, expect, vi } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import BaseGrid from '../../../pages/games/warfare/BaseGrid';

const layout = [
  { type: 'outpost', x: 6, y: 6, level: 3 },
  { type: 'wall', x: 3, y: 3, level: 1 },
];

function setup(extra = {}) {
  const onBuilding = vi.fn();
  const onDragTo = vi.fn();
  const onDragEnd = vi.fn();
  const onCell = vi.fn();
  render(
    <BaseGrid layout={layout} onBuilding={onBuilding} onCell={onCell}
      onDragTo={onDragTo} onDragEnd={onDragEnd} {...extra} />,
  );
  const wall = screen.getByLabelText('Wall level 1');
  return { wall, onBuilding, onDragTo, onDragEnd, onCell };
}

/** A press, a travel, a release — the whole gesture at one place. */
const drag = (el, dx, dy) => {
  fireEvent.pointerDown(el, { clientX: 100, clientY: 100, button: 0, pointerId: 1 });
  fireEvent.pointerMove(el, { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1 });
  fireEvent.pointerUp(el, { clientX: 100 + dx, clientY: 100 + dy, pointerId: 1 });
};

describe('a tap is still a tap', () => {
  it('SELECTS the building when the finger barely moves', () => {
    // The gesture that must survive: tapping is how upgrading and removing are
    // reached, and it starts exactly like a drag.
    const { wall, onBuilding, onDragEnd } = setup();
    drag(wall, 2, 1);
    fireEvent.click(wall);
    expect(onDragEnd, 'a two-pixel wobble was treated as a drag').not.toHaveBeenCalled();
    expect(onBuilding).toHaveBeenCalledWith(1);
  });

  it('still selects when there is no drag wired up at all', () => {
    // The raid and replay screens pass no drag handlers. Buildings there must
    // keep behaving exactly as before.
    const { wall, onBuilding, onDragTo } = setup({ onDragTo: undefined, onDragEnd: undefined });
    fireEvent.click(wall);
    expect(onBuilding).toHaveBeenCalledWith(1);
    expect(onDragTo).not.toHaveBeenCalled();
  });
});

describe('a drag is a drag', () => {
  it('reports the move and the drop once the finger travels', () => {
    const { wall, onDragTo, onDragEnd } = setup();
    drag(wall, 40, 30);
    expect(onDragTo).toHaveBeenCalled();
    expect(onDragEnd).toHaveBeenCalled();
    expect(onDragEnd.mock.calls[0][0], 'dropped the wrong building').toBe(1);
  });

  it('SWALLOWS THE CLICK THAT FOLLOWS IT', () => {
    // The bug this test exists for. A browser fires `click` after pointerup
    // even when the pointer travelled the width of the screen in between. In
    // the editor that click reaches onBuilding, and after a REFUSED drop the
    // move is still live — so it reads as "tap the building again", cancels the
    // move, and wipes the red ghost and the reason why with it.
    const { wall, onBuilding, onDragEnd } = setup();
    drag(wall, 40, 30);
    fireEvent.click(wall);
    expect(onDragEnd).toHaveBeenCalled();
    expect(onBuilding,
      'the click after a drag reached the tap handler — on a refused drop this '
      + 'cancels the move and clears the reason it was refused')
      .not.toHaveBeenCalled();
  });

  it('swallows it once, not forever', () => {
    // Over-correcting is the other half of this: eat every click after the
    // first drag and the building can never be selected again without leaving
    // the screen.
    const { wall, onBuilding } = setup();
    drag(wall, 40, 30);
    fireEvent.click(wall);
    fireEvent.click(wall);
    expect(onBuilding, 'a tap right after a drag was eaten too').toHaveBeenCalledWith(1);
  });

  it('does not let a second finger start its own drag mid-gesture', () => {
    // Two fingers on one board would otherwise fight over the same ghost, with
    // the second one hijacking whatever the first was holding.
    const { wall, onDragTo, onDragEnd } = setup();
    fireEvent.pointerDown(wall, { clientX: 100, clientY: 100, button: 0, pointerId: 1 });
    const hq = screen.getByLabelText('Headquarters level 3');
    fireEvent.pointerDown(hq, { clientX: 200, clientY: 200, button: 0, pointerId: 2 });
    fireEvent.pointerMove(wall, { clientX: 160, clientY: 160, pointerId: 1 });
    fireEvent.pointerUp(wall, { clientX: 160, clientY: 160, pointerId: 1 });
    for (const call of onDragTo.mock.calls) expect(call[0]).toBe(1);
    expect(onDragEnd.mock.calls[0][0]).toBe(1);
  });
});
