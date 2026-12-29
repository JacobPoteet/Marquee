// A screen has too few dark greys for a wide, soft shade: each one shows as a
// band, and the bands crawl while the shade fades. So the shades carry a
// little noise in how dark they are. The screen then rounds each spot up or
// down by chance, and the eye sees the grey between. Noise laid over a
// finished shade would not do, since its bands are rounded in by then.

const SIZE = 256;
// Out of 255. Less leaves bands in still frames of the fades.
const STRENGTH = 10;

let tile: string | null = null;

export function grain(): string {
  if (tile !== null) return tile;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const context = canvas.getContext("2d");
  if (!context) return (tile = "none");
  const image = context.createImageData(SIZE, SIZE);
  for (let i = 0; i < image.data.length; i += 4) {
    image.data[i + 3] = Math.round(Math.random() * STRENGTH);
  }
  context.putImageData(image, 0, 0);
  return (tile = `url(${canvas.toDataURL()})`);
}

// One speck to one pixel of the screen, whatever the scaling: a stretched tile
// would blur into bands of its own.
export const grainSize = () => `${SIZE / devicePixelRatio}px`;
