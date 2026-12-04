import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyCameraError, isCameraSupported } from '../../src/lib/cameraError';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('classifyCameraError', () => {
  it.each(['NotAllowedError', 'SecurityError'])('UT-CAM-001 権限拒否 %s は CAMERA_DENIED', name => {
    expect(classifyCameraError({ name })).toBe('CAMERA_DENIED');
  });

  it.each(['NotFoundError', 'OverconstrainedError'])('UT-CAM-002 %s は CAMERA_NOT_FOUND', name => {
    expect(classifyCameraError({ name })).toBe('CAMERA_NOT_FOUND');
  });

  it.each(['NotReadableError', 'AbortError'])('UT-CAM-003 %s は CAMERA_IN_USE', name => {
    expect(classifyCameraError({ name })).toBe('CAMERA_IN_USE');
  });

  it.each<[string, unknown]>([
    ['TypeError', { name: 'TypeError' }],
    ['NotSupportedError', { name: 'NotSupportedError' }],
    ['InvalidStateError', { name: 'InvalidStateError' }],
    ['空の name', { name: '' }],
    ['new Error', new Error('x')],
  ])('UT-CAM-004 その他の name は CAMERA_UNKNOWN (%s)', (_n, e) => {
    expect(classifyCameraError(e)).toBe('CAMERA_UNKNOWN');
  });

  it.each<[string, string]>([
    ['NotAllowedError', 'CAMERA_DENIED'],
    ['NotFoundError', 'CAMERA_NOT_FOUND'],
    ['NotReadableError', 'CAMERA_IN_USE'],
  ])('UT-CAM-005 入力形式によらず同じ分類 (%s)', (name, expected) => {
    const a = classifyCameraError(new DOMException('m', name));
    const b = classifyCameraError(Object.assign(new Error('m'), { name }));
    const c = classifyCameraError({ name });
    expect(a).toBe(expected);
    expect(b).toBe(expected);
    expect(c).toBe(expected);
  });

  it.each<[string, unknown]>([
    ['null', null],
    ['undefined', undefined],
  ])('UT-CAM-006 %s は CAMERA_UNKNOWN', (_n, e) => {
    expect(() => classifyCameraError(e)).not.toThrow();
    expect(classifyCameraError(e)).toBe('CAMERA_UNKNOWN');
  });

  it.each<[string, unknown]>([
    ['文字列', 'NotAllowedError'],
    ['数値', 42],
    ['真偽値', true],
    ['NaN', NaN],
  ])('UT-CAM-007 オブジェクト以外（%s）は CAMERA_UNKNOWN', (_n, e) => {
    expect(classifyCameraError(e)).toBe('CAMERA_UNKNOWN');
  });

  it.each<[string, unknown]>([
    ['{}', {}],
    ['message のみ', { message: 'x' }],
    ['name が数値', { name: 123 }],
    ['name が null', { name: null }],
    ['name が undefined', { name: undefined }],
    ['配列', []],
  ])('UT-CAM-008 name がない・文字列でない (%s)', (_n, e) => {
    expect(() => classifyCameraError(e)).not.toThrow();
    expect(classifyCameraError(e)).toBe('CAMERA_UNKNOWN');
  });

  it.each(['notallowederror', 'NOTALLOWEDERROR', ' NotAllowedError'])(
    'UT-CAM-009 name は大文字小文字・空白を区別する %j',
    name => {
      expect(classifyCameraError({ name })).toBe('CAMERA_UNKNOWN');
    }
  );
});

describe('isCameraSupported', () => {
  it.each<[string, unknown, boolean]>([
    ['mediaDevices なし', {}, false],
    ['getUserMedia なし', { mediaDevices: {} }, false],
    ['getUserMedia が関数でない', { mediaDevices: { getUserMedia: 'x' } }, false],
    ['getUserMedia が関数', { mediaDevices: { getUserMedia: () => {} } }, true],
  ])('UT-CAM-010 mediaDevices / getUserMedia の有無で真偽が変わる (%s)', (_n, nav, expected) => {
    vi.stubGlobal('navigator', nav);
    expect(isCameraSupported()).toBe(expected);
  });
});
