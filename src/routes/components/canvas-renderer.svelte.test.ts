import { describe, expect, it, vi } from 'vitest';

import canvasRenderer, {
  capturePointer,
  releasePointerCapture,
} from './canvas-renderer.js';

describe('canvas pointer capture', () => {
  it('shares the missing-pointer error contract and no-ops without a scene', () => {
    const orphan = canvasRenderer.createElement('orphan');
    const setCapture = vi.spyOn(
      HTMLCanvasElement.prototype,
      'setPointerCapture'
    );
    const hasCapture = vi.spyOn(
      HTMLCanvasElement.prototype,
      'hasPointerCapture'
    );
    const releaseCapture = vi.spyOn(
      HTMLCanvasElement.prototype,
      'releasePointerCapture'
    );
    try {
      expect(() => capturePointer(orphan, 1)).not.toThrow();
      expect(() => releasePointerCapture(orphan, 1)).not.toThrow();
      expect(setCapture).not.toHaveBeenCalled();
      expect(hasCapture).not.toHaveBeenCalled();
      expect(releaseCapture).not.toHaveBeenCalled();

      const connection = canvasRenderer.embed!({
        host: null,
        parent: undefined,
        anchor: undefined,
      });
      const element = canvasRenderer.createElement('board');
      canvasRenderer.insert(connection.container, element, null);
      try {
        setCapture.mockImplementation(() => {
          throw new DOMException('pointer is not active', 'NotFoundError');
        });
        expect(() => capturePointer(element, 1)).not.toThrow();
        setCapture.mockImplementation(() => {
          throw new DOMException('pointer is inactive', 'InvalidStateError');
        });
        expect(() => capturePointer(element, 1)).not.toThrow();
        setCapture.mockImplementation(() => {
          throw new DOMException('unsupported', 'NotSupportedError');
        });
        expect(() => capturePointer(element, 1)).toThrow('unsupported');

        hasCapture.mockReturnValue(false);
        expect(() => releasePointerCapture(element, 1)).not.toThrow();
        expect(releaseCapture).not.toHaveBeenCalled();

        hasCapture.mockReturnValue(true);
        releaseCapture.mockImplementation(() => {
          throw new DOMException('pointer is not active', 'NotFoundError');
        });
        expect(() => releasePointerCapture(element, 1)).not.toThrow();
        releaseCapture.mockImplementation(() => {
          throw new DOMException('pointer is inactive', 'InvalidStateError');
        });
        expect(() => releasePointerCapture(element, 1)).not.toThrow();
        releaseCapture.mockImplementation(() => {
          throw new DOMException('unexpected', 'NotSupportedError');
        });
        expect(() => releasePointerCapture(element, 1)).toThrow('unexpected');
      } finally {
        connection.destroy?.();
      }
    } finally {
      setCapture.mockRestore();
      hasCapture.mockRestore();
      releaseCapture.mockRestore();
    }
  });
});
