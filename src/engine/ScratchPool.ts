import { Color, Matrix4, Quaternion, Vector2, Vector3 } from 'three';

function slots<T>(create: () => T) {
  const items = Array.from({ length: 32 }, create);
  return (index = 0): T => {
    const item = items[index];
    if (!item) throw new RangeError('Scratch slot must be an integer from 0 to 31');
    return item;
  };
}

// Borrow distinct slots for simultaneous values. Overwrite before reading;
// never retain a reference across system callbacks.
export class ScratchPool {
  readonly v3 = slots(() => new Vector3());
  readonly v2 = slots(() => new Vector2());
  readonly quat = slots(() => new Quaternion());
  readonly mat4 = slots(() => new Matrix4());
  readonly color = slots(() => new Color());
}
