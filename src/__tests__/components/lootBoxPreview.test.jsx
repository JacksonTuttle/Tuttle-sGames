/**
 * lootBoxPreview.test.jsx — the loot boxes are BOXES.
 *
 * They shipped as the tier's emoji on a coloured square, sitting on a shelf
 * next to car skins that spin in real 3D — so the boxes read as the cheaper
 * thing in the shop, which is the opposite of what they are. They are meshes
 * now, spinning like the cars.
 *
 * Rendered rather than grepped: "the file mentions LootBoxPreview3D" would
 * pass just as well with the component returning null.
 */
import { describe, it, expect, vi } from 'vitest';
import { render } from '@testing-library/react';
import fs from 'fs';

// jsdom has no WebGL, so the canvas is stubbed — but everything under it
// still renders, which is what tells us a box was built rather than an emoji.
vi.mock('@react-three/fiber', () => ({
  Canvas: ({ children }) => <div data-testid="canvas">{children}</div>,
  useFrame: () => {},
  useThree: () => ({ camera: { lookAt: () => {} } }),
}));
vi.mock('../../pages/games/dailyGolf/scene/ballTexture', () => ({
  ballMaterialProps: () => ({ color: '#fff' }), BALL_SKIN_COLORS: {},
}));

const { LootBoxPreview3D } = await import('../../components/ItemPreview');
const { LOOT_TIERS } = await import('../../utils/lootBox');

describe('the box mesh', () => {
  it('builds a real box for every tier, not an icon', () => {
    for (const tier of LOOT_TIERS) {
      const { container, unmount } = render(
        <LootBoxPreview3D tone={tier.tone} fallback={tier.icon} priority />);
      const boxes = container.querySelectorAll('boxGeometry');
      expect(boxes.length, `${tier.id} drew no box`).toBeGreaterThanOrEqual(4);
      // A crate, a lid and ribbon bands — the thing that makes it read as a
      // present rather than a packing case.
      expect(container.querySelectorAll('meshStandardMaterial').length)
        .toBeGreaterThanOrEqual(4);
      unmount();
    }
  });

  it('gives each tier its own colours, so they are not one box repainted grey', () => {
    const colorsFor = (tone) => {
      const { container, unmount } = render(
        <LootBoxPreview3D tone={tone} fallback="x" priority />);
      const out = [...container.querySelectorAll('meshStandardMaterial')]
        .map(m => m.getAttribute('color'));
      unmount();
      return out.join('|');
    };
    const seen = LOOT_TIERS.map(t => colorsFor(t.tone));
    expect(new Set(seen).size, 'every tier drew the same colours').toBe(LOOT_TIERS.length);
  });

  it('falls back to the tier icon when it cannot draw', () => {
    // Past the WebGL budget or scrolled out of view, the icon is still what
    // shows — a blank tile would look broken.
    const { container, unmount } = render(
      <LootBoxPreview3D tone="common" fallback="📦" />);
    expect(container.textContent).toContain('📦');
    unmount();
  });
});

describe('it is used where the boxes are shown', () => {
  const css = fs.readFileSync('src/pages/ShopPage.css', 'utf8');

  it('is on the shop shelf and in the opener', () => {
    for (const f of ['src/pages/ShopPage.jsx', 'src/components/LootBoxOpener.jsx']) {
      const src = fs.readFileSync(f, 'utf8');
      expect(src, `${f} still renders the bare icon`).toContain('<LootBoxPreview3D');
      expect(src, `${f} never imports it`).toMatch(/import[^;]*LootBoxPreview3D/);
    }
  });

  it('gives the canvas somewhere to draw', () => {
    // A canvas in a box sized only by line-height renders at zero height and
    // the tile comes out empty — the same class of miss as a preview shrunk
    // to nothing, which jsdom cannot see.
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    const rules = [...bare.matchAll(/([^{}]+)\{([^{}]*)\}/g)]
      .map(m => ({ sels: m[1].split(',').map(x => x.trim()), body: m[2] }));
    const body = rules.filter(r => r.sels.includes('.lb-box-icon.lb-box-3d'))
      .map(r => r.body).join(';');
    expect(body, 'the opener box has no rule').toBeTruthy();
    expect(Number((body.match(/height:\s*(\d+)px/) || [])[1]),
      'the opener box has no usable height').toBeGreaterThan(80);
  });
});
