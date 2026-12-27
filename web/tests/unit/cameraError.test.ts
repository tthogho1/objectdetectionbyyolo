import { afterEach, describe, expect, it, vi } from 'vitest';
import { classifyCameraError, isCameraSupported } from '../../src/lib/cameraError';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('classifyCameraError', () => {
  it.each(['NotAllowedError', 'SecurityError'])('UT-CAM-001 permission denied: %s gives CAMERA_DENIED', name => {
    expect(classifyCameraError({ name })).toBe('CAMERA_DENIED');
  });

  it.each(['NotFoundError', 'OverconstrainedError'])('UT-CAM-002 %s gives CAMERA_NOT_FOUND', name => {
    expect(classifyCameraError({ name })).toBe('CAMERA_NOT_FOUND');
  });

  it.each(['NotReadableError', 'AbortError'])('UT-CAM-003 %s gives CAMERA_IN_USE', name => {
    expect(classifyCameraError({ name })).toBe('CAMERA_IN_USE');
  });

  it.each<[string, unknown]>([
    ['TypeError', { name: 'TypeError' }],
    ['NotSupportedError', { name: 'NotSupportedError' }],
    ['InvalidStateError', { name: 'InvalidStateError' }],
    ['empty name', { name: '' }],
    ['new Error', new Error('x')],
  ])('UT-CAM-004 any other name gives CAMERA_UNKNOWN (%s)', (_n, e) => {
    expect(classifyCameraError(e)).toBe('CAMERA_UNKNOWN');
  });

  it.each<[string, string]>([
    ['NotAllowedError', 'CAMERA_DENIED'],
    ['NotFoundError', 'CAMERA_NOT_FOUND'],
    ['NotReadableError', 'CAMERA_IN_USE'],
  ])('UT-CAM-005 same classification for every input form (%s)', (name, expected) => {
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
  ])('UT-CAM-006 %s gives CAMERA_UNKNOWN', (_n, e) => {
    expect(() => classifyCameraError(e)).not.toThrow();
    expect(classifyCameraError(e)).toBe('CAMERA_UNKNOWN');
  });

  it.each<[string, unknown]>([
    ['string', 'NotAllowedError'],
    ['number', 42],
    ['boolean', true],
    ['NaN', NaN],
  ])('UT-CAM-007 non-objects (%s) give CAMERA_UNKNOWN', (_n, e) => {
    expect(classifyCameraError(e)).toBe('CAMERA_UNKNOWN');
  });

  it.each<[string, unknown]>([
    ['{}', {}],
    ['message only', { message: 'x' }],
    ['name is a number', { name: 123 }],
    ['name is null', { name: null }],
    ['name is undefined', { name: undefined }],
    ['array', []],
  ])('UT-CAM-008 no name or a non-string name (%s)', (_n, e) => {
    expect(() => classifyCameraError(e)).not.toThrow();
    expect(classifyCameraError(e)).toBe('CAMERA_UNKNOWN');
  });

  it.each(['notallowederror', 'NOTALLOWEDERROR', ' NotAllowedError'])(
    'UT-CAM-009 name is sensitive to case and spaces %j',
    name => {
      expect(classifyCameraError({ name })).toBe('CAMERA_UNKNOWN');
    }
  );
});

describe('isCameraSupported', () => {
  it.each<[string, unknown, boolean]>([
    ['no mediaDevices', {}, false],
    ['no getUserMedia', { mediaDevices: {} }, false],
    ['getUserMedia is not a function', { mediaDevices: { getUserMedia: 'x' } }, false],
    ['getUserMedia is a function', { mediaDevices: { getUserMedia: () => {} } }, true],
  ])('UT-CAM-010 the result depends on whether mediaDevices / getUserMedia exist (%s)', (_n, nav, expected) => {
    vi.stubGlobal('navigator', nav);
    expect(isCameraSupported()).toBe(expected);
  });
});
