/** Tiny pre-rendered pictures. Hundreds of drawImage calls are far cheaper than hundreds of paths. */

const LIMIT = 3000;

/** Returns the sprite for `key`, painting it (origin at its centre) the first time. */
export type SpriteCache = (key: string, edge: number, paint: (ctx: CanvasRenderingContext2D) => void) => HTMLCanvasElement;

export function createSpriteCache(doc: Document): SpriteCache {
  const sprites = new Map<string, HTMLCanvasElement>();
  return (key, edge, paint) => {
    let sprite = sprites.get(key);
    if (!sprite) {
      if (sprites.size >= LIMIT) sprites.clear();
      sprite = doc.createElement('canvas');
      sprite.width = sprite.height = edge;
      const ctx = sprite.getContext('2d')!;
      ctx.translate(edge / 2, edge / 2);
      paint(ctx);
      sprites.set(key, sprite);
    }
    return sprite;
  };
}
